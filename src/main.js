"use strict";

const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, session, powerMonitor, Tray, Menu, nativeImage, net, Notification } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { CoreManager } = require("./core-manager");
const { SettingsStore } = require("./settings");
const { nativeTr } = require("./i18n-native");
const { requireWif, requireAddressType, privateDescriptorForWif, addDescriptorChecksum } = require("./wallet-import");
const {
  createMnemonic,
  requireMnemonic,
  deriveWalletDescriptors
} = require("./hd-wallet");
const { resolveFeePolicy } = require("./fee-policy");
const { getNestExQuote } = require("./market");
const { AddressBook, normalizeTarget } = require("./address-book");
const { resolveVns } = require("./vns");
const { WalletNotifier } = require("./wallet-notifications");
const {
  portfolio: vmtPortfolio,
  tokenDirectory: vmtTokenDirectory,
  tokenDetail: vmtTokenDetail,
  tokenLogoData: vmtTokenLogoData,
  prepareTransaction: vmtPrepareTransaction,
  broadcastPrepared: vmtBroadcastPrepared
} = require("./vmt");

app.setAppUserModelId("net.vargatech.vargamesh.desktop");

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let mainWindow = null;
let core = null;
let settings = null;
let closing = false;
let tray = null;
let isQuitting = false;
let trayHintShown = false;
let trayStatusTimer = null;
let addressBook = null;
let notifier = null;
let sendInFlight = false;

const EXTERNAL_ALLOWLIST = new Set([
  "https://vargamesh.com/",
  "https://mempool.vargamesh.com/",
  "https://mininghashpool.com/connect/",
  "https://mergedsolo.vargamesh.com/",
  "https://vargamesh.com/mining.html",
  "https://mininghashrent.de/",
  "https://hashrate.powermining.io/?ref=X1DYTE4J",
  "https://github.com/ati1993de/vargamesh-core",
  "https://github.com/ati1993de/vargamesh-core/releases",
  "https://github.com/ati1993de/vargamesh-desktop",
  "https://github.com/ati1993de/vargamesh-desktop/releases",
  "https://github.com/ati1993de/vargamesh-wallet-sdk",
  "https://www.npmjs.com/package/@vargamesh/wallet-sdk"
]);

function coreDataDir() {
  if (process.platform === "win32") {
    return path.join(process.env.LOCALAPPDATA || app.getPath("userData"), "VargaMesh");
  }
  if (process.platform === "darwin") {
    return path.join(app.getPath("home"), "Library", "Application Support", "VargaMesh");
  }
  return path.join(app.getPath("home"), ".vargamesh");
}

function uiLanguage() {
  return settings?.get?.().language || "de";
}

function nt(key, vars = {}) {
  return nativeTr(uiLanguage(), key, vars);
}

function paths() {
  const dataDir = coreDataDir();
  const configFile = path.join(dataDir, "vargamesh.conf");
  const coreDir = process.env.VARGAMESH_CORE_DIR || (app.isPackaged
    ? path.join(process.resourcesPath, "core")
    : path.join(__dirname, "..", "resources", "core"));
  return { dataDir, configFile, coreDir };
}

function requireWalletName(name) {
  if (typeof name !== "string") throw new Error("Invalid wallet name.");
  const value = name.trim();
  if (!value || value.length > 96 || !/^[A-Za-z0-9._ -]+$/.test(value) || value.includes("..")) {
    throw new Error("Wallet name may contain letters, numbers, spaces, dot, dash and underscore only.");
  }
  return value;
}

function requireTxid(txid) {
  if (typeof txid !== "string" || !/^[0-9a-fA-F]{64}$/.test(txid)) throw new Error("Invalid transaction ID.");
  return txid.toLowerCase();
}

function requireAmount(value) {
  const raw = String(value);
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,8})?$/.test(raw)) throw new Error("VMESH amount must have at most 8 decimal places.");
  const [whole, fractional = ""] = raw.split(".");
  const satoshis = BigInt(whole) * 100000000n + BigInt(fractional.padEnd(8, "0") || "0");
  if (satoshis <= 0n || satoshis > 21000000n * 100000000n) throw new Error("Invalid VMESH amount.");
  return Number(whole + "." + fractional.padEnd(8, "0"));
}

function requireAddress(value) {
  if (typeof value !== "string") throw new Error("Invalid address.");
  const address = value.trim();
  if (address.length < 14 || address.length > 128) throw new Error("Invalid address.");
  return address;
}

function requireLabel(value) {
  if (value == null) return "";
  if (typeof value !== "string") throw new Error("Invalid label.");
  return value.trim().slice(0, 96);
}

function requireOptionalPassphrase(value) {
  if (value == null) return "";
  if (typeof value !== "string" || value.length > 1024) throw new Error("Invalid wallet passphrase.");
  return value;
}

function requireWalletCreationPassphrase(value) {
  const passphrase = requireOptionalPassphrase(value);

  if (passphrase && passphrase.length < 8) {
    throw new Error("Wallet passphrase must contain at least 8 characters.");
  }

  return passphrase;
}

async function withTemporaryWalletUnlock(wallet, passphrase, operation) {
  const secret = requireOptionalPassphrase(passphrase);
  const info = await walletRpc("getwalletinfo", [], wallet, 30_000);
  const encrypted = info?.unlocked_until !== undefined;
  let unlockedHere = false;
  if (secret && encrypted) {
    await walletRpc("walletpassphrase", [secret, 180], wallet, 30_000);
    unlockedHere = true;
  }
  try {
    return await operation();
  } finally {
    if (unlockedHere) {
      try { await walletRpc("walletlock", [], wallet, 10_000); } catch (_) {}
    }
  }
}

async function lockAllWallets() {
  try {
    const wallets = await core.rpc.call("listwallets");
    await Promise.allSettled(wallets.map(name => core.rpc.call("walletlock", [], name, 10_000)));
    return { locked: wallets.length };
  } catch (_) {
    return { locked: 0 };
  }
}

function errorText(err) {
  if (!err) return "Unknown error";
  const text = String(err.message || err);
  return text
    .replace(/Basic\s+[A-Za-z0-9+/=]+/gi, "[redacted-auth]")
    .replace(/\b[123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz]{50,55}\b/g, "[redacted-private-key]")
    .slice(0, 1200);
}

function register(channel, handler) {
  ipcMain.handle(channel, async (_event, payload) => {
    try {
      return { ok: true, data: await handler(payload || {}) };
    } catch (err) {
      return { ok: false, error: errorText(err), code: Number.isFinite(err?.code) ? err.code : null };
    }
  });
}

async function walletRpc(method, params, wallet, timeout) {
  const name = requireWalletName(wallet);
  return core.rpc.call(method, params, name, timeout);
}

async function walletSummary(name) {
  const wallet = requireWalletName(name);
  const [info, balances] = await Promise.all([
    walletRpc("getwalletinfo", [], wallet),
    walletRpc("getbalances", [], wallet).catch(() => null)
  ]);
  return { name: wallet, info, balances };
}

function installHandlers() {
  register("app:info", async () => {
    const p = paths();
    return {
      name: app.getName(),
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      electron: process.versions.electron,
      dataDir: p.dataDir,
      coreDir: p.coreDir,
      packaged: app.isPackaged
    };
  });

  register("contact:list", async () => addressBook.list());
  register("contact:save", async payload => {
    const saved = addressBook.save(payload);
    return saved;
  });
  register("contact:remove", async payload => addressBook.remove(payload.id));
  register("recipient:resolve", async payload => {
    const target = normalizeTarget(payload.target);
    const result = target.endsWith(".vmesh") ? await resolveVns(target) : { name: null, address: target, source: "Address" };
    const valid = await core.rpc.call("validateaddress", [result.address]);
    if (!valid?.isvalid) throw new Error("Resolved destination is not valid on VargaMesh Mainnet.");
    return result;
  });
  register("settings:get", async () => settings.get());
  register("settings:update", async payload => {
    const updated = settings.update(payload);
    applyNativeSettings();
    updateTrayMenu();
    return updated;
  });

  register("core:start", async () => core.start());
  register("core:stop", async () => core.stop());
  register("core:status", async () => {
    if (!(await core.isRpcReady())) return { running: false, lastExit: core.lastExit };
    return core.nodeStatus();
  });
  register("core:mempool", async () => core.rpc.call("getmempoolinfo"));
  register("core:mining", async () => core.rpc.call("getmininginfo"));
  register("market:quote", async () => getNestExQuote({ fetchImpl: (url, options) => net.fetch(url, options) }));

  register("core:peers", async () => {
    const peers = await core.rpc.call("getpeerinfo");
    return peers.map(peer => ({
      id: peer.id,
      addr: peer.addr,
      addrbind: peer.addrbind,
      inbound: !!peer.inbound,
      subver: peer.subver,
      version: peer.version,
      startingheight: peer.startingheight,
      synced_headers: peer.synced_headers,
      synced_blocks: peer.synced_blocks,
      pingtime: peer.pingtime,
      bytessent: peer.bytessent,
      bytesrecv: peer.bytesrecv,
      connection_type: peer.connection_type || ""
    }));
  });

  register("wallet:list", async () => {
    const [loaded, directory] = await Promise.all([
      core.rpc.call("listwallets"),
      core.rpc.call("listwalletdir").catch(() => ({ wallets: [] }))
    ]);
    const entries = (directory.wallets || []).map(item => ({
      name: typeof item === "string" ? item : item.name,
      loaded: loaded.includes(typeof item === "string" ? item : item.name)
    }));
    for (const name of loaded) if (!entries.some(x => x.name === name)) entries.push({ name, loaded: true });
    return { loaded, wallets: entries.sort((a, b) => a.name.localeCompare(b.name)) };
  });


  async function prepareHdDescriptors(mnemonic) {
    const bundle = deriveWalletDescriptors(requireMnemonic(mnemonic));
    const descriptors = {};

    for (const [key, raw] of Object.entries(bundle.descriptors)) {
      let info;

      try {
        info = await core.rpc.call(
          "getdescriptorinfo",
          [raw],
          "",
          30_000
        );
      } catch (_) {
        throw new Error(
          `VargaMesh Core rejected the ${key} HD descriptor.`
        );
      }

      if (!info?.hasprivatekeys) {
        throw new Error(`Core rejected private HD descriptor: ${key}`);
      }

      if (!info?.isrange) {
        throw new Error(`Core rejected ranged HD descriptor: ${key}`);
      }

      if (typeof info?.checksum !== "string" || !info.checksum) {
        throw new Error(`VargaMesh Core did not return a checksum for ${key}.`);
      }

      /*
       * IMPORTANT:
       * getdescriptorinfo().descriptor intentionally contains PUBLIC keys only.
       * Import the original private descriptor plus Core's checksum instead.
       */
      descriptors[key] = addDescriptorChecksum(raw, info.checksum);
    }

    return { bundle, descriptors };
  }

  async function createHdCoreWallet(payload, restoring = false) {
    const name = requireWalletName(payload.name);
    const passphrase = requireWalletCreationPassphrase(payload.passphrase);
    const mnemonic = requireMnemonic(payload.mnemonic);

    const prepared = await prepareHdDescriptors(mnemonic);

    const directory = await core.rpc.call(
      "listwalletdir",
      [],
      "",
      30_000
    ).catch(() => ({ wallets: [] }));

    const exists = (directory.wallets || []).some(item => {
      const current = typeof item === "string" ? item : item?.name;
      return current === name;
    });

    if (exists) throw new Error(`Wallet already exists: ${name}`);

    await core.rpc.call(
      "createwallet",
      [name, false, true, passphrase, false, true, true],
      "",
      30_000
    );

    const timestamp = restoring ? 0 : "now";

    try {
      await withTemporaryWalletUnlock(name, passphrase, async () => {
        const requests = [
          {
            desc: prepared.descriptors.segwitExternal,
            timestamp,
            active: true,
            internal: false,
            range: [0, 999],
            next_index: 0
          },
          {
            desc: prepared.descriptors.segwitInternal,
            timestamp,
            active: true,
            internal: true,
            range: [0, 999],
            next_index: 0
          },
          {
            desc: prepared.descriptors.legacyExternal,
            timestamp,
            active: false,
            internal: false,
            range: [0, 999]
          },
          {
            desc: prepared.descriptors.legacyInternal,
            timestamp,
            active: false,
            internal: true,
            range: [0, 999]
          }
        ];

        const result = await walletRpc(
          "importdescriptors",
          [requests],
          name,
          0
        );

        if (!Array.isArray(result) || result.length != requests.length) {
          throw new Error("Unexpected importdescriptors response.");
        }

        const failed = result.find(item => item?.success !== true);
        if (failed) {
          throw new Error(
            "VargaMesh Core rejected one or more HD wallet descriptors."
          );
        }
      });

      const address = await walletRpc(
        "getnewaddress",
        ["", "bech32"],
        name,
        30_000
      );

      return {
        name,
        address,
        restored: restoring,
        coinType: prepared.bundle.coinType,
        bip44: prepared.bundle.paths.bip44Receive,
        bip84: prepared.bundle.paths.bip84Receive
      };
    } catch (error) {
      try {
        await core.rpc.call("unloadwallet", [name, true], "", 30_000);
      } catch (_) {}
      throw error;
    }
  }

  register("wallet:hdGenerate", async payload => {
    const words = Number(payload?.words) === 12 ? 12 : 24;
    const mnemonic = createMnemonic(words);
    const prepared = await prepareHdDescriptors(mnemonic);

    const preview = await core.rpc.call(
      "deriveaddresses",
      [prepared.descriptors.segwitExternal, [0, 0]],
      "",
      30_000
    );

    return {
      mnemonic,
      words,
      address: Array.isArray(preview) ? preview[0] : "",
      coinType: prepared.bundle.coinType,
      path: prepared.bundle.paths.bip84Receive
    };
  });

  register("wallet:saveRecoveryPhrase", async payload => {
    const name = requireWalletName(payload.name);
    const mnemonic = requireMnemonic(payload.mnemonic);

    const result = await dialog.showSaveDialog(mainWindow, {
      title: nt("save_recovery_title"),
      defaultPath: path.join(
        app.getPath("documents"),
        `${name}-VargaMesh-Recovery.txt`
      ),
      filters: [
        { name: nt("text_file"), extensions: ["txt"] }
      ]
    });

    if (result.canceled || !result.filePath) {
      return { canceled: true };
    }

    const contents = [
      "VARGAMESH WALLET RECOVERY",
      "==========================",
      "",
      `Wallet: ${name}`,
      "Network: VargaMesh Mainnet",
      "Coin type: 22093",
      "",
      "Recovery phrase:",
      mnemonic,
      "",
      "Default receive path:",
      "m/84'/22093'/0'/0/*",
      "",
      "Legacy compatibility path:",
      "m/44'/22093'/0'/0/*",
      "",
      "IMPORTANT:",
      "- Anyone with these recovery words can control this wallet.",
      "- Store this file offline and securely.",
      "- Do NOT store the wallet encryption passphrase in this file.",
      "- Never send these recovery words to support or other people.",
      ""
    ].join("\r\n");

    fs.writeFileSync(result.filePath, contents, {
      encoding: "utf8"
    });

    return {
      canceled: false,
      fileName: path.basename(result.filePath)
    };
  });

  register("wallet:hdCreate", async payload => {
    return createHdCoreWallet(payload, false);
  });

  register("wallet:hdRestore", async payload => {
    return createHdCoreWallet(payload, true);
  });

  register("wallet:create", async payload => {
    const name = requireWalletName(payload.name);
    const passphrase = requireWalletCreationPassphrase(payload.passphrase);
    const result = await core.rpc.call("createwallet", [name, false, false, passphrase, false, true, true], "", 30_000);
    settings.update({ activeWallet: name });
    return result;
  });

  register("wallet:load", async payload => {
    const name = requireWalletName(payload.name);
    const result = await core.rpc.call("loadwallet", [name, true], "", 30_000);
    settings.update({ activeWallet: name });
    return result;
  });

  register("wallet:unload", async payload => {
    const name = requireWalletName(payload.name);
    const result = await core.rpc.call("unloadwallet", [name, true], "", 30_000);
    if (settings.get().activeWallet === name) settings.update({ activeWallet: "" });
    return result;
  });

  register("wallet:summary", async payload => walletSummary(payload.wallet));
  register("wallet:exportCsv", async payload => {
    const wallet = requireWalletName(payload.wallet);
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Export VMESH transactions",
      defaultPath: path.join(app.getPath("documents"), wallet + "-transactions.csv"),
      filters: [{ name: "CSV", extensions: ["csv"] }]
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    const rows = await walletRpc("listtransactions", ["*", 1000, 0, true], wallet, 30000);
    const cells = value => {
      const v = String(value ?? "");
      const protectedValue = /^[=+@]/.test(v) ? "'" + v : v;
      return '"' + protectedValue.replace(/"/g, '""') + '"';
    };
    const fields = ["time", "category", "txid", "address", "amount", "confirmations", "label", "comment"];
    const csv = [fields.map(cells).join(","),
      ...rows.map(row => fields.map(field => cells(row[field])).join(","))].join("\r\n") + "\r\n";
    fs.writeFileSync(result.filePath, "\ufeff" + csv, { encoding: "utf8", flag: "w", mode: 0o600 });
    return { canceled: false, count: rows.length };
  });
  register("wallet:transactions", async payload => {
    const count = Math.min(200, Math.max(10, Number(payload.count) || settings.get().txPageSize));
    const skip = Math.max(0, Number(payload.skip) || 0);
    return walletRpc("listtransactions", ["*", count, skip, true], payload.wallet, 30_000);
  });
  register("wallet:unspent", async payload => walletRpc("listunspent", [0, 9999999, [], true], payload.wallet, 30_000));
  register("wallet:newaddress", async payload => {
    const label = typeof payload.label === "string" ? payload.label.slice(0, 96) : "";
    return walletRpc("getnewaddress", [label, "bech32"], payload.wallet);
  });
  register("wallet:validate", async payload => core.rpc.call("validateaddress", [requireAddress(payload.address)]));
  register("wallet:fee", async payload => {
    const target = Math.min(1008, Math.max(1, Number(payload.target) || 6));
    return resolveFeePolicy(core.rpc, target);
  });
  register("wallet:unlock", async payload => {
    const passphrase = typeof payload.passphrase === "string" ? payload.passphrase : "";
    if (!passphrase) throw new Error("Passphrase is required.");
    const seconds = Math.min(3600, Math.max(15, Number(payload.seconds) || settings.get().autoLockSeconds));
    await walletRpc("walletpassphrase", [passphrase, seconds], payload.wallet, 30_000);
    return { unlockedFor: seconds };
  });
  register("wallet:lock", async payload => walletRpc("walletlock", [], payload.wallet));
  register("wallet:send", async payload => {
    if (sendInFlight) throw new Error("A wallet send is already in progress.");
    sendInFlight = true;
    try {
    const wallet = requireWalletName(payload.wallet);
    const address = requireAddress(payload.address);
    const amount = requireAmount(payload.amount);
    const check = await core.rpc.call("validateaddress", [address]);
    if (!check?.isvalid) throw new Error("Destination address is not valid for VargaMesh.");
    if (payload.vnsName) {
      const resolved = await resolveVns(payload.vnsName);
      if (resolved.address !== address) {
        throw new Error("VNS destination changed after review. Re-resolve and review the payment.");
      }
    }
    const comment = typeof payload.comment === "string" ? payload.comment.slice(0, 120) : "";
    const subtract = !!payload.subtractFee;
    const target = Math.min(1008, Math.max(1, Number(payload.feeTarget) || 6));
    const feePolicy = await resolveFeePolicy(core.rpc, target);

    try {
      // VargaMesh Core in the Desktop bundle is launched with a conservative
      // -fallbackfee so the wallet can still create a transaction while
      // estimatesmartfee has insufficient history. Do not use settxfee here:
      // Some VargaMesh Core versions do not expose that RPC.
      return await walletRpc("sendtoaddress", [address, amount, comment, "", subtract], wallet, 60_000);
    } catch (err) {
      const message = String(err?.message || err || "");
      if (feePolicy.fallback && /fallbackfee is disabled/i.test(message)) {
        throw new Error(
          "VargaMesh Core is running without the Desktop fallback fee. " +
          "Quit VargaMesh Desktop completely (including the tray/Core process) and start Desktop again."
        );
      }
      throw err;
    }
    } finally { sendInFlight = false; }
  });
  register("vmt:portfolio", async payload => {
    return vmtPortfolio(core.rpc, requireWalletName(payload.wallet));
  });
  register("vmt:directory", async payload => {
    return vmtTokenDirectory(typeof payload.query === "string" ? payload.query : "");
  });
  register("vmt:tokenDetail", async payload => {
    return vmtTokenDetail(requireTxid(payload.tokenId));
  });
  register("vmt:tokenLogo", async payload => {
    return vmtTokenLogoData(requireTxid(payload.tokenId));
  });
  register("vmt:prepare", async payload => {
    const wallet = requireWalletName(payload.wallet);
    return vmtPrepareTransaction(core.rpc, wallet, payload.request || {});
  });
  register("vmt:broadcast", async payload => {
    return vmtBroadcastPrepared(core.rpc, payload.candidateId, requireWalletName(payload.wallet));
  });

  register("wallet:backup", async payload => {
    const wallet = requireWalletName(payload.wallet);
    const result = await dialog.showSaveDialog(mainWindow, {
      title: nt("wallet_backup_title"),
      defaultPath: path.join(app.getPath("documents"), `${wallet}-${new Date().toISOString().slice(0, 10)}-wallet.dat`),
      filters: [{ name: nt("wallet_backup_filter"), extensions: ["dat"] }]
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    await walletRpc("backupwallet", [result.filePath], wallet, 60_000);
    return { canceled: false, file: result.filePath };
  });
  register("wallet:restore", async payload => {
    const wallet = requireWalletName(payload.wallet);
    const selected = await dialog.showOpenDialog(mainWindow, {
      title: nt("restore_backup_title"),
      properties: ["openFile"],
      filters: [{ name: nt("wallet_backup_filter"), extensions: ["dat", "bak"] }, { name: nt("all_files"), extensions: ["*"] }]
    });
    if (selected.canceled || !selected.filePaths[0]) return { canceled: true };
    const result = await core.rpc.call("restorewallet", [wallet, selected.filePaths[0], true], "", 120_000);
    settings.update({ activeWallet: wallet });
    return { canceled: false, result };
  });
  register("wallet:migrate", async payload => {
    const name = requireWalletName(payload.wallet);
    const info = await walletRpc("getwalletinfo", [], name, 30_000);
    if (info?.descriptors === true) {
      throw new Error("This wallet already uses descriptor format. No migration is required.");
    }
    const passphrase = requireOptionalPassphrase(payload.passphrase);
    return core.rpc.call("migratewallet", passphrase ? [name, passphrase] : [name], "", 120_000);
  });

  register("wallet:previewPrivateKey", async payload => {
    const wif = requireWif(payload.wif);
    const type = requireAddressType(payload.addressType);
    const rawDescriptor = privateDescriptorForWif(wif, type);
    const descriptorInfo = await core.rpc.call("getdescriptorinfo", [rawDescriptor], "", 30_000);
    if (!descriptorInfo?.hasprivatekeys) throw new Error("Core did not recognize the supplied WIF as a private key.");
    const derived = await core.rpc.call("deriveaddresses", [descriptorInfo.descriptor], "", 30_000);
    const address = Array.isArray(derived) ? derived[0] : "";
    if (!address) throw new Error("Could not derive an address from the supplied private key.");
    return { address, addressType: type };
  });

  register("wallet:importPrivateKey", async payload => {
    const wallet = requireWalletName(payload.wallet);
    const wif = requireWif(payload.wif);
    const type = requireAddressType(payload.addressType);
    const label = requireLabel(payload.label);
    const expectedAddress = payload.expectedAddress ? requireAddress(payload.expectedAddress) : "";
    const rescan = payload.rescan !== false;
    const passphrase = requireOptionalPassphrase(payload.passphrase);
    const walletInfo = await walletRpc("getwalletinfo", [], wallet, 30_000);
    if (walletInfo?.private_keys_enabled === false) throw new Error("This wallet has private keys disabled and cannot import a WIF key.");

    const rawDescriptor = privateDescriptorForWif(wif, type);
    const descriptorInfo = await core.rpc.call("getdescriptorinfo", [rawDescriptor], "", 30_000);
    if (!descriptorInfo?.hasprivatekeys) throw new Error("Core did not recognize the supplied WIF as a private key.");
    const derived = await core.rpc.call("deriveaddresses", [descriptorInfo.descriptor], "", 30_000);
    const derivedAddress = Array.isArray(derived) ? derived[0] : "";
    if (!derivedAddress) throw new Error("Could not derive an address from the supplied private key.");
    if (expectedAddress) {
      const check = await core.rpc.call("validateaddress", [expectedAddress], "", 30_000);
      if (!check?.isvalid) throw new Error("The expected address is not a valid VargaMesh address.");
      const matches = type === "bech32"
        ? derivedAddress.toLowerCase() === expectedAddress.toLowerCase()
        : derivedAddress === expectedAddress;
      if (!matches) {
        throw new Error(`Private key mismatch: this key derives ${derivedAddress}, not the expected address.`);
      }
    }
    const existing = await walletRpc("getaddressinfo", [derivedAddress], wallet, 30_000).catch(() => null);
    if (existing?.ismine) {
      return { address: derivedAddress, addressType: type, descriptorWallet: walletInfo?.descriptors === true, rescanned: false, alreadyPresent: true, warnings: [] };
    }

    return withTemporaryWalletUnlock(wallet, passphrase, async () => {
      if (walletInfo?.descriptors === true) {
        const privateDescriptor = addDescriptorChecksum(rawDescriptor, descriptorInfo.checksum);
        const request = { desc: privateDescriptor, timestamp: rescan ? 0 : "now", active: false, internal: false };
        if (label) request.label = label;
        const result = await walletRpc("importdescriptors", [[request]], wallet, 0);
        const first = Array.isArray(result) ? result[0] : null;
        if (!first?.success) throw new Error(first?.error?.message || "Descriptor private-key import failed.");
        return { address: derivedAddress, addressType: type, descriptorWallet: true, rescanned: rescan, warnings: first.warnings || [] };
      }

      await walletRpc("importprivkey", [wif, label, rescan], wallet, 0);
      return { address: derivedAddress, addressType: type, descriptorWallet: false, rescanned: rescan, warnings: [] };
    });
  });

  register("wallet:importWatchAddress", async payload => {
    const wallet = requireWalletName(payload.wallet);
    const address = requireAddress(payload.address);
    const label = requireLabel(payload.label);
    const rescan = payload.rescan !== false;
    const check = await core.rpc.call("validateaddress", [address], "", 30_000);
    if (!check?.isvalid) throw new Error("Invalid VargaMesh address.");
    const walletInfo = await walletRpc("getwalletinfo", [], wallet, 30_000);
    const existing = await walletRpc("getaddressinfo", [address], wallet, 30_000).catch(() => null);
    if (existing?.ismine || existing?.iswatchonly) {
      return { address, descriptorWallet: walletInfo?.descriptors === true, watchOnly: !existing?.ismine, rescanned: false, alreadyPresent: true, warnings: [] };
    }
    if (walletInfo?.descriptors === true) {
      const descriptorInfo = await core.rpc.call("getdescriptorinfo", [`addr(${address})`], "", 30_000);
      const request = { desc: descriptorInfo.descriptor, timestamp: rescan ? 0 : "now", active: false, internal: false };
      if (label) request.label = label;
      const result = await walletRpc("importdescriptors", [[request]], wallet, 0);
      const first = Array.isArray(result) ? result[0] : null;
      if (!first?.success) throw new Error(first?.error?.message || "Watch-only address import failed.");
      return { address, descriptorWallet: true, watchOnly: true, rescanned: rescan, warnings: first.warnings || [] };
    }
    await walletRpc("importaddress", [address, label, rescan, false], wallet, 0);
    return { address, descriptorWallet: false, watchOnly: true, rescanned: rescan, warnings: [] };
  });

  register("wallet:lockAll", async () => lockAllWallets());
  register("wallet:rescan", async payload => walletRpc("rescanblockchain", [], payload.wallet, 0));
  register("wallet:abandon", async payload => walletRpc("abandontransaction", [requireTxid(payload.txid)], payload.wallet, 30_000));

  register("clipboard:write", async payload => {
    const text = typeof payload.text === "string" ? payload.text : "";
    if (text.length > 8192) throw new Error("Clipboard content too large.");
    clipboard.writeText(text);
    return true;
  });
  register("clipboard:clearIfMatches", async payload => {
    const expected =
      typeof payload?.text === "string"
        ? payload.text
        : "";

    if (!expected) {
      return { cleared: false };
    }

    if (clipboard.readText() === expected) {
      clipboard.clear();
      return { cleared: true };
    }

    return { cleared: false };
  });

  register("external:open", async payload => {
    const url = typeof payload.url === "string" ? payload.url : "";
    if (!EXTERNAL_ALLOWLIST.has(url)) throw new Error("External URL is not allow-listed.");
    await shell.openExternal(url);
    return true;
  });
  register("system:showDataDir", async () => {
    fs.mkdirSync(paths().dataDir, { recursive: true });
    await shell.openPath(paths().dataDir);
    return true;
  });
  register("system:showDebugLog", async () => {
    const file = path.join(paths().dataDir, "debug.log");
    if (!fs.existsSync(file)) throw new Error("debug.log does not exist yet.");
    shell.showItemInFolder(file);
    return true;
  });
}

function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function applyNativeSettings() {
  if (!settings) return;
  const current = settings.get();
  if ((process.platform === "win32" || process.platform === "darwin") && app.isPackaged) {
    try {
      const loginSettings = {
        openAtLogin: !!current.launchAtLogin,
        args: ["--background"]
      };
      if (process.platform === "win32") loginSettings.path = process.execPath;
      app.setLoginItemSettings(loginSettings);
    } catch (_) {}
  }
}

function updateTrayMenu(status = null) {
  if (!tray || !settings) return;
  const online = status?.running === true;
  const statusLabel = online
    ? nt("tray_online", { block: status.blocks ?? "—" })
    : nt("tray_checking");
  tray.setToolTip(online ? `VargaMesh Desktop · ${statusLabel}` : "VargaMesh Desktop");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: nt("tray_open"), click: showMainWindow },
    { label: statusLabel, enabled: false },
    { type: "separator" },
    { label: nt("tray_lock_all"), click: () => { void lockAllWallets(); } },
    { type: "separator" },
    { label: nt("tray_quit"), click: () => { void requestQuit(); } }
  ]));
}

async function refreshTrayStatus() {
  if (!tray || !core) return;
  try {
    if (await core.isRpcReady()) updateTrayMenu(await core.nodeStatus());
    else updateTrayMenu(null);
  } catch (_) { updateTrayMenu(null); }
}

function createTray() {
  if (tray) return tray;
  const iconFile = path.join(__dirname, "..", "assets", "vmesh_mark.png");
  let image = nativeImage.createFromPath(iconFile);
  if (!image.isEmpty()) image = image.resize({ width: 20, height: 20 });
  tray = new Tray(image);
  tray.on("double-click", showMainWindow);
  tray.on("click", showMainWindow);
  updateTrayMenu();
  return tray;
}

function hideToTray() {
  if (!mainWindow) return;
  mainWindow.hide();
  if (!trayHintShown && tray && process.platform === "win32") {
    trayHintShown = true;
    try {
      tray.displayBalloon({
        title: "VargaMesh Desktop",
        content: nt("tray_background"),
        iconType: "info"
      });
    } catch (_) {}
  }
}

async function requestQuit() {
  if (isQuitting) return;
  isQuitting = true;
  closing = true;
  if (trayStatusTimer) { clearInterval(trayStatusTimer); trayStatusTimer = null; }
  try {
    await Promise.race([core?.stop?.(), new Promise(resolve => setTimeout(resolve, 6000))]);
  } catch (_) {}
  notifier?.stop();
  try { tray?.destroy(); } catch (_) {}
  tray = null;
  app.quit();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 760,
    minHeight: 580,
    show: false,
    backgroundColor: "#07131c",
    icon: path.join(__dirname, "..", "assets", "vmesh_mark.png"),
    title: "VargaMesh Desktop",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged
    }
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  mainWindow.once("ready-to-show", () => {
    const startHidden = process.argv.includes("--background") || settings?.get().startMinimized;
    if (!startHidden) mainWindow.show();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", event => event.preventDefault());
  mainWindow.on("minimize", event => {
    if (!isQuitting && settings?.get().minimizeToTray) {
      event.preventDefault();
      hideToTray();
    }
  });
  mainWindow.on("close", event => {
    if (isQuitting || closing) return;
    if (settings?.get().closeToTray) {
      event.preventDefault();
      hideToTray();
      return;
    }
    event.preventDefault();
    void requestQuit();
  });
  mainWindow.on("closed", () => { mainWindow = null; });
}

app.on("second-instance", () => {
  if (mainWindow) showMainWindow();
});

app.whenReady().then(async () => {
  const p = paths();
  settings = new SettingsStore(path.join(app.getPath("userData"), "settings.json"));
  addressBook = new AddressBook(path.join(app.getPath("userData"), "contacts.json"));
  core = new CoreManager(p);
  notifier = new WalletNotifier({
    rpc: core.rpc,
    getSettings: () => settings.get(),
    notify: (title, body) => {
      if (Notification.isSupported()) new Notification({ title, body }).show();
    }
  });
  core.ensureConfig();

  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  register("noop", async () => true);
  installHandlers();
  applyNativeSettings();
  createTray();
  createWindow();

  powerMonitor.on("lock-screen", () => { void lockAllWallets(); });

  notifier.start();
  core.start()
    .then(() => refreshTrayStatus())
    .catch(err => core.writeDiagnostic("core-autostart-error", { message: errorText(err) }));
  trayStatusTimer = setInterval(() => { void refreshTrayStatus(); }, 10_000);
  trayStatusTimer.unref?.();
});

app.on("activate", () => {
  if (mainWindow) showMainWindow();
  else if (app.isReady()) createWindow();
});

app.on("before-quit", event => {
  if (!isQuitting) {
    event.preventDefault();
    void requestQuit();
  }
});

app.on("window-all-closed", () => {
  if (process.platform === "darwin") return;
  if (isQuitting) app.quit();
});
