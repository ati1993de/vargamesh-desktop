"use strict";
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const required = [
  "package.json","src/main.js","src/preload.js","src/rpc.js","src/core-manager.js","src/settings.js","src/market.js","src/fee-policy.js","src/vmt.js","src/i18n-native.js",
  "src/renderer/index.html","src/renderer/styles.css","src/renderer/app.js","src/renderer/vmt.js","src/renderer/qr.js","src/renderer/i18n-ru.js","src/renderer/i18n-zh.js","src/renderer/i18n-extra.js","src/wallet-import.js",
  "assets/vmesh_coin.png","assets/vmesh_mark.png","build/icon.ico","docs/MSIX-STORE.md","docs/BUILDING-MACOS.md",
  "scripts/build-windows-linux.sh","scripts/prepare-core-linux.sh","scripts/verify-core-archive.js","resources/core-release.json","scripts/prepare-macos-icon.sh","scripts/test-market.js","scripts/test-i18n.js","scripts/test-desktop-professional.js","src/address-book.js","src/vns.js","src/wallet-notifications.js","src/renderer/professional-i18n.js"
];
for (const rel of required) if (!fs.existsSync(path.join(root, rel))) throw new Error(`Missing required file: ${rel}`);
const pkg = JSON.parse(fs.readFileSync(path.join(root,"package.json"),"utf8"));
if (pkg.name !== "vargamesh-desktop" || pkg.version !== "0.7.3") throw new Error("Unexpected package identity/version");
if (pkg.build?.appId !== "net.vargatech.vargamesh.desktop") throw new Error("Stable appId missing");
if (pkg.build?.mac?.icon !== "build/icon.icns") throw new Error("macOS icon configuration missing");
if (pkg.build?.mac?.artifactName !== "VargaMesh-Desktop-v${version}-macOS-${arch}.${ext}") throw new Error("macOS artifact naming missing");
if (!pkg.scripts?.["dist:mac:x64"] || !pkg.scripts?.["dist:mac:arm64"]) throw new Error("macOS build scripts missing");
const html = fs.readFileSync(path.join(root,"src/renderer/index.html"),"utf8");
if (/(?:src|href)=["\']https?:\/\//i.test(html)) throw new Error("Renderer HTML must not load remote resources");
if (!html.includes("Content-Security-Policy")) throw new Error("Renderer CSP missing");
const main = fs.readFileSync(path.join(root,"src/main.js"),"utf8");
for (const token of ["contextIsolation: true","nodeIntegration: false","sandbox: true","webSecurity: true","setPermissionRequestHandler","requestSingleInstanceLock"]) {
  if (!main.includes(token)) throw new Error(`Security token missing: ${token}`);
}
const preload = fs.readFileSync(path.join(root,"src/preload.js"),"utf8");
if (!preload.includes("contextBridge.exposeInMainWorld")) throw new Error("Safe preload bridge missing");
if (/ipcRenderer\.send\s*\(/.test(preload)) throw new Error("Unrestricted async IPC send not allowed");
for (const secret of ["rpcpassword=","BEGIN OPENSSH PRIVATE KEY","_authToken="]) {
  const corpus=[main,preload,fs.readFileSync(path.join(root,"src/core-manager.js"),"utf8")].join("\n");
  if (corpus.includes(secret)) throw new Error(`Potential secret pattern in source: ${secret}`);
}

const appjs = fs.readFileSync(path.join(root,"src/renderer/app.js"),"utf8");
// Prevent the crash which blocked initial polling in v0.7.0.
if (/(?<!\$)\$\(\s*['"](?:\.|#|\[)[^'"]+['"]\s*\)/.test(appjs)) {
  throw new Error("Renderer uses single-element $ helper for a CSS selector; use $$ instead.");
}
if (!appjs.includes("$$('.ext').forEach")) {
  throw new Error("External-link handlers must use the $$ collection helper.");
}
if (!/async function init\(\)\s*\{\s*try\s*\{\s*bind\(\)/.test(appjs)) {
  throw new Error("Renderer startup must catch binding errors and show diagnostics.");
}
if (/(?<!\$)\$\(['"`]\[data-i18n(?:-placeholder|-title|-aria-label)?\]['"`]\)/.test(appjs)) {
  throw new Error("I18N collection selectors must use the $$ querySelectorAll helper");
}
for (const selector of ["[data-i18n]", "[data-i18n-placeholder]", "[data-i18n-title]", "[data-i18n-aria-label]"]) {
  if (!appjs.includes(`$$('${selector}')`) && !appjs.includes(`$$("${selector}")`)) {
    throw new Error(`Missing $$ collection selector for ${selector}`);
  }
}
const ids = new Set([...html.matchAll(/\sid="([A-Za-z0-9_-]+)"/g)].map(m => m[1]));
const dynamicRendererIds = new Set(["vmtBroadcastBtn", "vmtCreateBroadcastBtn"]);
for (const source of [appjs, fs.readFileSync(path.join(root,"src/renderer/vmt.js"),"utf8")]) {
  for (const m of source.matchAll(/\$\(\"([A-Za-z0-9_-]+)\"\)/g)) {
    if (!ids.has(m[1]) && !dynamicRendererIds.has(m[1])) {
      throw new Error(`Renderer references missing HTML id: ${m[1]}`);
    }
  }
}
const mainChannels = new Set([...main.matchAll(/register\(\"([^\"]+)\"/g)].map(m => m[1]));
for (const m of preload.matchAll(/call\(\"([^\"]+)\"/g)) {
  if (!mainChannels.has(m[1])) throw new Error(`Preload channel has no explicit main handler: ${m[1]}`);
}


const coreManager = fs.readFileSync(path.join(root,"src/core-manager.js"),"utf8");
for (const token of ["STATUS_DLL_NOT_FOUND","path.join(win, \"System32\")","process.platform === \"win32\" ? \"vargameshd.exe\" : \"vargameshd\"","cwd: this.coreDir","env }"]) {
  if (!coreManager.includes(token)) throw new Error(`Core runtime hardening token missing: ${token}`);
}

if (!coreManager.includes('"-fallbackfee=0.00001000"')) throw new Error("Bundled Core fallbackfee launch arg missing");
if (main.includes('walletRpc("settxfee"')) throw new Error("Unsupported settxfee RPC must not be used by Desktop");

const prep = fs.readFileSync(path.join(root,"scripts/prepare-core-linux.sh"),"utf8");
if (!prep.includes('cp -a "$daemon_dir"/. "$DEST"/')) throw new Error("Full Core runtime copy is missing");
if (!appjs.includes('unwrap(await api.startCore())')) throw new Error("Renderer does not surface Core startup errors");
for (const token of ["importPrivateKey","importWatchAddress","expectedAddress","migrate_descriptor_hint","closeToTray","launchAtLogin"]) {
  if (!appjs.includes(token) && !preload.includes(token) && !main.includes(token)) throw new Error(`v0.4.0 feature token missing: ${token}`);
}
for (const token of ["new Tray","setLoginItemSettings","hideToTray","nt(\"tray_quit\")","wallet:importPrivateKey","wallet:importWatchAddress","importdescriptors","getdescriptorinfo","deriveaddresses","redacted-private-key"]) {
  if (!main.includes(token)) throw new Error(`Main-process v0.4.0 token missing: ${token}`);
}

const feePolicy = fs.readFileSync(path.join(root,"src/fee-policy.js"),"utf8");
for (const token of ["DEFAULT_FALLBACK_FEE_RATE","MAX_AUTOMATIC_FALLBACK_FEE_RATE","resolveFeePolicy","mempoolminfee"]) {
  const corpus = `${feePolicy}\n${main}`;
  if (!corpus.includes(token)) throw new Error(`Fee fallback hardening token missing: ${token}`);
}

const vmt = fs.readFileSync(path.join(root,"src/vmt.js"),"utf8");
const vmtRenderer = fs.readFileSync(path.join(root,"src/renderer/vmt.js"),"utf8");
for (const token of ["buildCreatePayload","buildTokenPayload","strictOperation","prepareTransaction","broadcastPrepared","/vmt/preflight","sendrawtransaction"]) {
  if (!vmt.includes(token)) throw new Error(`VMT engine token missing: ${token}`);
}
for (const token of ["vmt:portfolio","vmt:prepare","vmt:broadcast"]) {
  if (!main.includes(token)) throw new Error(`VMT IPC handler missing: ${token}`);
}
for (const token of ["vmtPortfolio","vmtPrepare","vmtBroadcast"]) {
  if (!preload.includes(token)) throw new Error(`VMT preload bridge missing: ${token}`);
}
for (const token of ["view-vmt","vmtCreateBtn","vmtActionPrepare","vmtDirectorySearchBtn"]) {
  if (!html.includes(token)) throw new Error(`VMT renderer HTML token missing: ${token}`);
}
for (const token of ["vmtPrepare","vmtBroadcast","prepareCreate","prepareAction","transfer","burn","mint"]) {
  if (!vmtRenderer.includes(token)) throw new Error(`VMT renderer feature missing: ${token}`);
}
if (vmtRenderer.includes("1000.00000000")) throw new Error("CREATE fee must not be hard-coded in VMT renderer");
if (vmt.includes("rpcpassword=") || vmtRenderer.includes("rpcpassword=")) throw new Error("VMT source must not contain RPC passwords");

const market = fs.readFileSync(path.join(root,"src/market.js"),"utf8");
for (const token of ["api.nestex.one/cg/tickers/VMESH_USDT","trade.nestex.one/api/cg/tickers/VMESH_USDT","NESTEX_TICKER_URLS","selectTicker","CACHE_MS","STALE_MS","normalizeTicker","getNestExQuote"]) if (!market.includes(token)) throw new Error(`Market data token missing: ${token}`);
if (!main.includes("market:quote") || !main.includes("net.fetch(url, options)")) throw new Error("Market IPC / Electron net.fetch integration missing");
if (!preload.includes("marketQuote")) throw new Error("Market preload bridge missing");
for (const token of ["dashMarketPrice","dashWalletValue","walletBalanceValue","marketDataEnabled"]) if (!html.includes(token)) throw new Error(`Market renderer HTML token missing: ${token}`);
const settings = fs.readFileSync(path.join(root,"src/settings.js"),"utf8");
for (const token of ["closeToTray","minimizeToTray","startMinimized","launchAtLogin","marketDataEnabled"]) if (!settings.includes(token)) throw new Error(`Settings token missing: ${token}`);
const importer = fs.readFileSync(path.join(root,"src/wallet-import.js"),"utf8");
for (const token of ["wpkh(","pkh(","sh(wpkh(","requireWif","addDescriptorChecksum"]) if (!importer.includes(token)) throw new Error(`Wallet importer token missing: ${token}`);
const buildScript = fs.readFileSync(path.join(root,"scripts/build-windows-linux.sh"),"utf8");
if (!buildScript.includes("xvfb-run") || !buildScript.includes("wine32:i386")) throw new Error("Headless Wine build preflight missing");

for (const token of ["contact:list", "contact:save", "contact:remove", "recipient:resolve", "wallet:exportCsv"]) {
  if (!main.includes(token) || !preload.includes(token)) throw new Error("Professional API channel missing: " + token);
}
for (const token of ["notificationsEnabled", "notifyReceived", "notifyConfirmed", "notifySync", "notificationShowAmounts"]) {
  if (!settings.includes(token) || !html.includes('id="' + token + '"')) throw new Error("Notification setting missing: " + token);
}
const coreManifest = JSON.parse(fs.readFileSync(path.join(root, "resources/core-release.json"), "utf8"));
if (coreManifest.coreTag !== "v0.3.3" || coreManifest.coreVersion !== "0.3.3") throw new Error("Wrong Core release");
for (const [name, digest] of Object.entries(coreManifest.assets)) {
  if (!name.includes("0.3.3") || !/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid SHA256 for " + name);
}
for (const platform of ["windows-x86_64.zip","macos-x86_64.tar.gz","macos-arm64.tar.gz"]) {
  if (!Object.keys(coreManifest.assets).some(name => name.endsWith(platform))) throw new Error("Core release asset missing " + platform);
}
const workflow = fs.readFileSync(path.join(root, ".github/workflows/desktop-ci-release.yml"), "utf8");
const downloads = [...workflow.matchAll(/gh release download (v[0-9.]+)/g)];
if (downloads.length !== 2 || downloads.some(m => m[1] !== coreManifest.coreTag)) throw new Error("Stale Core version in CI workflow");
if (!workflow.includes("node scripts/verify-core-archive.js")) throw new Error("Missing pinned Core checksum verification");
const nodes = require("../src/core-manager").KNOWN_NODES;
if (nodes.length !== 5 || new Set(nodes).size !== 5) throw new Error("Bootstrap peers must contain five v0.3.3 nodes");
console.log("VargaMesh Desktop source verification: PASS");
