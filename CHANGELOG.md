# Changelog

All notable changes to `dsh-magpie-tunnel` are documented in this file.

## [0.2.0] - 2026-11-30

### Added
- **Zero-Install New-PC One-Click Startup (Phase 3)**:
  - **Auto-Provisioning on Start (`installing` phase)**: clicking **Start Tunnel** (or the sidebar toggle) on a fresh PC with no local `cloudflared` automatically downloads the official binary into `~/.dsh/magpie-tunnel/bin/` with live progress (`installing 42%`), SHA-256 verification, cancel support, and seamless handoff to preflight & startup.
  - **Direct GitHub Download Fallback**: `CloudflaredBinaryManager` falls back to `https://github.com/cloudflare/cloudflared/releases/latest/download/<asset>` when unauthenticated `api.github.com` requests hit rate limits.
  - **Three Tunnel Modes (`quick` / `token` / `named`)**:
    - `quick` (default on brand-new installs): zero-config Cloudflare Quick Tunnel (`cloudflared tunnel --url <originUrl>`) that mints an instant `https://*.trycloudflare.com` HTTPS URL while still enforcing the 401/403 Magpie auth preflight guard.
    - `token`: remote-managed Cloudflare Zero Trust Tunnel via a single pasted token (`TUNNEL_TOKEN` env var only—never passed on the CLI, masked in API responses, and redacted from all logs) plus optional display hostname.
    - `named`: local `credentials-file` JSON + custom domain mode with one-click `~/.cloudflared/config.yml` import.
  - **Automatic Backward-Compatible Migration**: `ConfigStore.load()` automatically migrates existing `v0.1.0` named-tunnel configs (`tunnelId` / `credentialsFile` / `hostname`) to `tunnelMode: "named"` without disrupting current setups.
  - **Phase 3 `LibcfdSidecarEngine` Upgrade**: added `token` mode (`TUNNEL_TOKEN`) and optional managed release downloader via `libcfdReleaseUrl` with SHA-256 verification.
  - **Cross-Platform CI**: added `.github/workflows/ci.yml` verifying typecheck, bundle build, and full unit/integration tests on Linux, Windows, and macOS.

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
