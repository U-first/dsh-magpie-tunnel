# Changelog

All notable changes to `dsh-magpie-tunnel` are documented in this file.

## [0.1.0] - 2026-11-30

### Added
- **Phase 1 (MVP Core & UI)**:
  - Strict shared contract layer (`src/shared/*`): finite state machine, config validation & normalization, credential/token log redaction.
  - Host engine & orchestration (`src/host/*`): atomic `ConfigStore`, ring `LogBuffer`, 3-gate anti-naked-exposure `PreflightGuard`, cross-platform `ProcessReaper` (with Windows `taskkill /T /F` tree cleanup), `CloudflaredSidecarEngine`, `TunnelManager`, DSH `browserAuth` cookie-guarded `/dsh-magpie-tunnel/*` routes, and read-only `magpie_tunnel_status` diagnostic tool.
  - DSH Web GUI (`src/client/*`): `sidebar.footer.action` quick toggle, `plugins.bundle.config` + `settings.section` full control panel, mobile `dsh-go` copy card, redacted live log drawer, `--dsw-*` theme tokens, and automatic `zh`/`en` locale switching.
- **Phase 2 (Zero-Dependency UX)**:
  - `CloudflaredBinaryManager`: auto-detects managed/system/custom binaries and downloads official GitHub Release binaries into `~/.dsh/magpie-tunnel/bin/` with SHA-256 verification and cancelable progress.
  - `importLocalCloudflaredConfig`: one-click scanner/parser for `~/.cloudflared/config.yml` and `<tunnelId>.json`.
- **Phase 3 (Micro-Kernel Extensibility)**:
  - `LibcfdSidecarEngine` process-isolated adapter ready for future Rust `libcfd-sidecar` drop-in binaries.
- **Verification**:
  - Comprehensive Vitest unit & integration test suite (including fake sidecar process lifecycle and HTTP cookie guard tests).
