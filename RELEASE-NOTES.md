# VargaMesh Desktop v0.7.3

This maintenance release upgrades the bundled node from Core v0.3.0 to [Core v0.3.3](https://github.com/ati1993de/vargamesh-core/releases/tag/v0.3.3). The P2P fix reduces the risk of temporary stalls in transaction and block processing. No hard fork is required.

- Desktop now reports a failed Core process launch promptly and clears the failed process state before retrying.
- Updates Electron to 44.13.3 and tiny-secp256k1 to 2.2.5. Wallet derivation paths and existing configuration files are unchanged.
- Windows builds stop before extraction if Core verification fails. Packaging also checks the portable CLI and the architecture of the Mac app and Core executables.

## Upgrading
Back up your wallet, close Desktop and stop any separate node using the same data directory before installing. If you run a separate Core daemon, update it separately. The Desktop upgrade only replaces the bundled runtime.

## Downloads
- Windows x64 – Setup EXE or portable ZIP. Extract the full ZIP before starting Desktop.
- Intel Mac – macOS x64 DMG or ZIP.
- Apple Silicon – macOS arm64 DMG or ZIP.

Compare your download’s SHA-256 with SHA256SUMS on Windows, SHA256SUMS-macOS-x64 on Intel Mac or SHA256SUMS-macOS-arm64 on Apple Silicon. Windows packages are unsigned and macOS packages are not Apple-notarized.
