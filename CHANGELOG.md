# Changelog

## [0.8.0] - 2026-12-31

- Modern portfolio and network cockpit, balance visibility control and translated transaction categories.
- Mining directory with VMESH pool endpoints, official connection guides, MiningHashRent and clearly labelled Power Mining affiliate link.
- Four-language UI; no change to wallet formats, keys, Core or payout rules.

## [0.7.3] - 2026-12-28

- Bundle Core v0.3.3 for Windows and macOS and update Electron and wallet dependencies.
- Clear failed launch state promptly and test retries with an external Core node.
- Enforce Windows archive verification and check packaged Mac architectures.

## [0.7.2] - 2026-10-23

### Changed
- Upgrade bundled Windows and macOS VargaMesh Core from official v0.2.0 to v0.3.0.
- Installer/portable ZIP and native Intel/Apple Silicon DMG/ZIP packages bundle architecture-matched Core v0.3.0 binaries and runtime files.
- Fresh Desktop Core configurations include the five current Mainnet bootstrap peers; user-edited configuration remains intact.

### Reliability / release integrity
- Pin and verify SHA-256 values of official v0.3.0 archives before extracting them.
- Prevent Linux/Wine Windows packaging from silently reusing a stale Core v0.2.0 runtime.
- Verify Core daemon/CLI version during Windows/macOS build jobs and Core daemon presence/version inside Windows Portable ZIP.
- Validate release SHA256SUMS for Windows and both macOS architectures before publishing.
- Synchronize package, lockfile, Windows/macOS build instructions and release documentation to Desktop v0.7.2.

### Core v0.3.0 details / compatibility
- Adds fixed P2P seeds, read-only mining status RPC, AuxPoW diagnostic RPC, ASERT/AuxPoW test hardening.
- No VMESH consensus rule changes, chain reset, wallet address changes, RPC/P2P port changes or Desktop signing changes.
- Existing wallet and blockchain data, settings, contacts and user configuration preserved. Wallet backup before upgrade recommended.

## [0.7.1] - 2026-10-09

### Fixed
- Fixed `$('.ext').forEach` renderer initialization crash by using the collection selector `$$('.ext')`.
- Wrapped binding setup in the startup error handler to avoid silent UI initialization failures.
- Added regression assertions for incorrectly used CSS selectors.
- Retained all existing Core bootstrap addresses, blockchain data, wallet and contact file formats.

## [0.7.0] - 2026-10-09

### Added
- Local address book with VMESH address and VNS-name contacts.
- VNS name resolution at send review and revalidation before send.
- Native incoming-payment, confirmation and sync-complete notifications.
- Notification preferences and private-by-default notification bodies.
- Responsive Contacts UI and transaction CSV export.
- Strict eight-decimal payment input checks and duplicate-send guard.
- Regression checks for contact storage, VNS validation and native notifications.

### Security
- VNS resolution refuses invalid/inactive destinations and mismatched names.
- Core, P2P bootstrap IP addresses and wallet key formats remain unchanged.
- Existing send fee display is an estimate, not an exact network fee.
- No independent security audit or production wallet sign-off has been performed.

## [0.6.2] - 2026-10-05

### Fixed

- Corrected the primary NestEx VMESH/USDT ticker endpoint to `https://api.nestex.one/cg/tickers/VMESH_USDT`.
- Added the documented `trade.nestex.one/api/cg/tickers/VMESH_USDT` route as a fallback.
- Market requests now use Electron's `net.fetch` network stack from the main process.
- NestEx ticker parsing now accepts the single-object response as well as array or `data`-wrapped responses while still requiring the exact `VMESH_USDT` market identity.

### Reliability

- The existing 60-second refresh-cycle throttle, 8-second per-endpoint timeout and 15-minute stale-cache fallback remain in place.
- A failed primary NestEx host can fall through to the second NestEx endpoint during the same refresh cycle.
- Wallet, Core, VMT-1 and node functionality remain independent from market-data availability.

### Compatibility

- Bundled Core remains VargaMesh Core v0.2.0.
- No VargaMesh consensus, wallet, key, address, derivation or VMT-1 protocol rules change.

## [0.6.1] - 2026-10-05

### Added

- Live VMESH/USDT market price display using the public NestEx ticker API.
- Estimated active-wallet USDT value calculated from trusted/confirmed VMESH balance × NestEx last trade price.
- NestEx bid/ask context beside the displayed last price.
- Optional market-data toggle in Desktop settings.
- Dedicated market-data regression tests that do not depend on live NestEx availability.

### Reliability & privacy

- Market requests run only in the Electron main process through one allow-listed IPC method; the sandboxed renderer receives normalized quote data only.
- Requests are rate-limited to at most one live fetch per minute, use an 8-second timeout and retain a short-lived in-memory stale quote for up to 15 minutes.
- NestEx/API failure never blocks local Core, wallet, send/receive, VMT-1 or node functionality.
- Wallet valuation is explicitly presented as an estimate based on the last NestEx VMESH/USDT trade, not as a guaranteed execution or liquidation value.
- External market data can be disabled; when enabled, Desktop connects to `trade.nestex.one`.

### Compatibility

- Bundled Core remains VargaMesh Core v0.2.0.
- No VargaMesh consensus, wallet format, address, derivation or VMT-1 protocol rules are changed.

## [0.6.0] - 2026-10-04

### Added

- Native macOS Desktop packaging for Intel x86_64 and Apple Silicon arm64.
- Public DMG and ZIP artifacts for both macOS architectures.
- Native macOS CI builds using matching official VargaMesh Core v0.2.0 binaries.
- macOS application icon generation from the existing VargaMesh artwork.
- macOS build documentation and architecture/runtime verification.

### Changed

- Core executable selection is platform-aware: `vargameshd.exe` on Windows and `vargameshd` on macOS/Unix.
- VargaMesh Core data paths now use the native macOS location `~/Library/Application Support/VargaMesh`.
- Desktop package metadata now describes the application as cross-platform.
- Launch-at-login handling supports packaged Windows and macOS builds.

### Compatibility

- Bundled Core remains VargaMesh Core v0.2.0.
- No VargaMesh consensus, network, address or wallet-derivation rules are changed.
- Existing Windows Desktop functionality remains part of the v0.6.0 source line.
- macOS v0.6.0 is published as pre-1.0 public-testing software; the initial Mac packages are unsigned and not Apple-notarized.

## [0.5.2] - 2026-10-02

### Added

- Complete Russian (`ru`) and Simplified Chinese (`zh`) Desktop interface translations alongside German and English.
- Four-language localization for wallet management, recovery, sending/receiving, transactions, node status, settings and VMT-1 token workflows.
- Russian and Simplified Chinese translations for Windows tray actions, background notification text and native backup/recovery file dialogs.
- Locale-aware number and date formatting for `de-DE`, `en-US`, `ru-RU` and `zh-CN`.
- Dedicated localization regression tests that verify dictionary completeness, UI keys, dynamic strings, language persistence and native translations.
- Windows font fallbacks for high-quality Cyrillic and Simplified Chinese rendering.

### Changed

- Removed German/English-only branching from dynamic renderer and VMT-1 UI strings in favor of shared translation keys.
- Language changes now refresh dynamic wallet, node, transaction and VMT-1 content immediately without restarting Desktop.
- The Windows release workflow can publish an explicitly marked, fully verified release directly from the final `main` commit.

### Fixed

- Extended the v0.5.1 startup regression guard to all localization collection selectors, including localized placeholders, titles and ARIA labels.

## [0.5.1] - 2026-10-02

### Fixed

- Fixed the renderer startup crash `Cannot read properties of null (reading 'forEach')` that could be shown as a Core startup failure on first launch.
- `applyI18n()` now uses the `$$()` querySelectorAll helper for `[data-i18n]` and `[data-i18n-placeholder]` collections instead of the single-element `$()` helper.
- The normal startup sequence can now continue directly into Core startup and wallet refresh without requiring a manual reload/refresh.

### Tests

- Added a source-verification regression guard so collection-style i18n selectors cannot accidentally be switched back to `$()`.

## [0.5.0] - 2026-10-01

### Added

- Native VMT-1 portfolio across owned `vm1...` addresses in the active Core wallet.
- VMT-1 token directory and token detail view.
- VMT-1 CREATE, TRANSFER, BURN and issuer-only MINT transaction flows.
- Dynamic CREATE fee policy from the public VMT API; no hard-coded 1000 VMESH fee in Desktop.
- Exact signed-transaction VMT preflight before broadcast and a second preflight immediately before `sendrawtransaction`.
- VMT authorizer hardening: input 0 is explicitly selected from the token owner address and verified before and after signing.
- VMT token logo retrieval with size/type limits.
- YALCUS CREATE and 500 YALC TRANSFER regression vectors.

### Security

- Private keys remain in VargaMesh Core for VMT transaction signing.
- Renderer receives only allow-listed VMT IPC methods; no arbitrary Core RPC or RPC cookie access.
- Prepared signed VMT transactions are short-lived in the Electron main process and bound to the wallet that created them.
- Mint capacity uses lifetime minted supply; burns do not reopen mint capacity.

### Notes

- Off-chain issuer metadata submission remains read-only in Desktop v0.5.0 until a Core-native issuer-proof method is added. Existing approved metadata is displayed.

## 0.4.0

- Added BIP39 12/24-word recovery phrase wallets.
- Added BIP32 HD derivation.
- Added BIP44 VMESH derivation at coin type 22093.
- Added BIP84 Native SegWit VMESH derivation at coin type 22093.
- Added recovery-phrase wallet creation and restore UI.
- Existing Core wallets, wallet.dat backups and WIF imports remain supported.
- No VargaMesh consensus or network changes.


All notable VargaMesh Desktop changes are documented here.

## [0.3.3] - 2026-09-27

### Changed

- upgraded the bundled VargaMesh Core from v0.1.0 to v0.2.0
- Windows builds now use the official VargaMesh Core v0.2.0 Windows x64 release
- synchronized Desktop package metadata for v0.3.3
- retained the existing sparse-network fallback-fee compatibility behavior

### Core

- bundled Core: VargaMesh Core v0.2.0
- Mainnet remains the default network
- the bundled Core also contains VargaMesh Public Testnet v1 support

## [0.3.2] - 2026-09-25

### Fixed

- removed the `settxfee` RPC call used by v0.3.1 because VargaMesh Core v0.1.0 does not expose that RPC
- bundled Core now starts with `-fallbackfee=0.00001000` (1 sat/vB equivalent), which is the Core-supported path when fee-estimator history is insufficient
- sending again uses the normal `sendtoaddress` flow; smart estimates are used when available and Core falls back only when necessary
- if an already-running Core still has fallback fees disabled, Desktop now tells the user to fully stop the old Core and restart v0.3.2 instead of showing only a generic RPC error

## [0.3.1] - 2026-09-25

### Fixed

- sending no longer fails on a new or low-traffic VargaMesh network when `estimatesmartfee` has insufficient history
- Desktop now derives a temporary fallback fee from the local node's relay/mempool policy, with a 1 sat/vB minimum and a defensive automatic ceiling
- the temporary wallet fee override is cleared immediately after the send attempt so normal automatic fee selection resumes
- the Send page now shows when the displayed rate is a fallback instead of presenting fee-estimator insufficiency as a fatal error
- the selected confirmation target is carried into the send request for consistent fee-policy resolution

## [0.3.0] - 2026-09-24

### Added

- Windows system-tray/background mode.
- Close-to-tray, minimize-to-tray, start-minimized and start-with-Windows settings.
- Tray command to lock all loaded wallets.
- WIF private-key import for descriptor wallets through Core `importdescriptors`.
- WIF private-key import for legacy wallets through Core `importprivkey`.
- Bech32/P2WPKH, P2SH-SegWit and P2PKH import choices.
- Expected-address verification before private-key import.
- Watch-only address import.
- Optional full-chain history scan for imported keys/addresses.
- Optional temporary wallet unlock for protected imports, followed by relock.
- Wallet format/encryption state display.
- Professional release, build, support and wallet-import documentation.

### Changed

- Descriptor wallets no longer expose an actionable legacy-migration flow.
- Headless Linux/Wine build preflight now uses Xvfb when required.
- Tagged GitHub builds are published as the primary/Latest release rather than a pre-release.

### Security

- Private-key-like Base58 strings are redacted from surfaced main-process errors.
- WIF keys and wallet passphrases are not persisted in Desktop settings or runtime diagnostics.
- The tray screen-lock action can lock loaded wallets without opening the main window.

## [0.2.1]

- Fixed bundled Core Windows runtime handling and startup diagnostics.
- Preserved the complete Core runtime directory required by `vargameshd.exe`.

## [0.2.0]

- Redesigned VargaMesh-native UI.
- Expanded wallet, transaction, node, peer, mempool and diagnostic functionality.
