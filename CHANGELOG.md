# Changelog

All notable changes to `dsh-magpie-tunnel` are documented in this file.

## [1.0.2] - 2026-12-03

### Fixed
- **Cordis 4.1 Optional `connection` Service Lookup (`src/host/routes.ts`)**: Prefer `ctx.get("connection")` inside `try/catch` before falling back to `.connection` in `resolveConnectionService`, preventing un-injected Cordis getter exceptions from causing `HTTP 400 Bad Request` on `/dsh-magpie-tunnel/*` routes after reload.

## [1.0.1] - 2026-12-03

### Fixed
- **Full DSH Host Admission Gate (`src/host/routes.ts`)**: Guard every GET and POST HTTP route through DSH host admission (`connection.admit` → `connection.requestRejection` → `connection.browserAuth`) with fail-closed semantics, defending against cross-site browser requests and unauthenticated callers.
- **Invalid `HEAD` & Oversized `RESET` Frame Protection (`src/protocol/frames.ts`, `src/edge/tunnel-core.ts`)**: Reject `1xx` and out-of-range status codes in `HEAD` frames (`200–599` only), enforce `MAX_CONTROL_FRAME_BYTES` when decoding `RESET` frames, and catch `headers.append()` / `new Response()` errors with a `502` JSON fallback.
- **Startup Fast-Disconnect TDZ Race (`src/host/tunnel-manager.ts`)**: Eliminate temporal-dead-zone closure capture in `onUnexpectedExit` during `start()` and hot-reconnect.
- **Client API Timeouts, Locale Errors & Sidebar Error Surfacing (`src/client/api.ts`, `src/client/i18n.ts`, `src/client/components/SidebarToggle.ts`)**: Add `AbortController` timeouts (`20s` default / `90s` long / `300s` binary-download operations), distinguish external `AbortSignal` cancellation from timeout with locale-aware messages, use a valid `<div>` container, and display structured start/stop error messages in the sidebar toggle.
- **Edge Forwarding Header Spoofing & Global Buffer Budget (`src/edge/tunnel-core.ts`, `src/edge/worker.ts`)**: Strip client-supplied `x-forwarded-for`/`x-forwarded-proto` before rebuilding from `cf-connecting-ip`, enforce a `96 MiB` global pending-bytes cap (`503` + `RESET("global_buffer_exceeded")`), and emit `x-dmt-protocol: 1` on WebSocket upgrade responses.
- **Sensitive Path Filter Accuracy (`src/protocol/frames.ts`)**: Decode only the pathname (up to 8 rounds, checking every round), split segments on both `/` and `\` (blocking `%5c` backslash traversal), and stop on malformed escapes without false-positive blocking legitimate `%25` query/path data.
- **Cross-Mount Wizard Sync & Local Distribution (`src/client/wizard-draft.ts`, `scripts/deploy-local.mjs`, `docs/PROTOCOL.md`)**: Add pub-sub state sync across settings/plugin-detail mounts, include `docs/` and `README.en.md` in local deploy copies, and align Edge Worker size (`≈16 KiB`) and `RESET` frame limits in documentation.

## [1.0.0] - 2026-12-01

### Added
- **Zero-Binary `worker-ws` Engine (New Default Engine)**:
  - Implemented zero-dependency 6-frame binary multiplexing protocol `dmt.v1` (`src/protocol/frames.ts`, `src/protocol/flow-control.ts`, documented in `docs/PROTOCOL.md`) with `64 KiB` streaming chunks, `256 KiB -> 4 MiB` adaptive sliding-window backpressure, RFC 7230 hop-by-hop + `cf-*` header filtering, and edge sensitive-path blocking (`/.env`, `/.git`, `..`, `node_modules` -> `403`).
  - Implemented embedded Cloudflare Worker + SQLite Hibernatable Durable Object (`src/edge/tunnel-core.ts`, `src/edge/worker.ts`, `14.7 KB` minified ESM embedded into `lib/index.js`) with zero-wake `setWebSocketAutoResponse("dmt:ping", "dmt:pong")`, constant-time `TUNNEL_SECRET` auth, and `GET /_dmt/health`.
  - Implemented pure Node `>= 22` in-process `WorkerWsTunnelEngine` (`src/host/engines/worker-ws/engine.ts`) with native SSE chunk passthrough, instant `RESET("client_aborted")` local request destruction on client cancel, heartbeat RTT measurement, exponential-backoff auto-reconnect, and hot-reconnect on re-deploy.
- **One-Click Cloudflare REST API v4 Worker Deployer & Proxy/DNS Resilience**:
  - Added `CloudflareWorkerDeployer` (`src/host/worker-deployer.ts`) supporting account/zone discovery, existing Worker domain reuse, occupied DNS record inspection & HTTP 409 `[100117]` conflict recovery, automatic `[10063]` `workers.dev` subdomain provisioning, idempotent SQLite DO migrations on Cloudflare's Free tier, Custom Domain binding OR free `*.workers.dev` activation, and multi-transport retry (`fetch` → fresh `Connection: close` HTTPS via system proxy / direct socket).
  - Added DoH (`1.1.1.1`) resolver, system proxy auto-detector, direct-IP SNI health prober, and direct-IP WebSocket fallback (`src/host/net/`) so newly bound custom domains connect immediately even under Clash/TUN Fake-IP negative DNS caching.
  - Added cookie-guarded `POST /dsh-magpie-tunnel/worker/inspect` and `POST /dsh-magpie-tunnel/worker/deploy` routes (`src/host/routes.ts`) plus RAM-only `lastWorkerInspect` state retention.
- **Guided Onboarding UI & Zero-Dependency QR Code**:
  - Redesigned setup UI with a 4-step visual stepper, disabled **Start Tunnel** button with missing-step hover tooltip until configured, default-collapsed Advanced Settings drawer, quick-pick conflict-free domain chips, session wizard draft persistence (`src/client/wizard-draft.ts`, API token strictly RAM-only), zero-dependency SVG QR generator (`src/client/qr.ts`), and React `PluginErrorBoundary` protection.
- **Comprehensive Protocol, Unit & End-to-End Verification (21 Files / 93 Tests)**:
  - Added protocol suites (`test/protocol/frames.test.ts`, `test/protocol/flow-control.test.ts`), unit suites (`worker-deployer`, `net-helpers`, `qr`, `wizard-draft`, `i18n-guided`, `mobile-connect-card`), and full Node E2E integration tests (`test/integration/worker-ws-e2e.test.ts`).

### Changed
- **Default Engine Switched to `worker-ws`**:
  - Brand-new installations default to the zero-binary `worker-ws` engine (zero 53 MB binary download on load).
  - Existing `v0.1`–`v0.3` configs with `cloudflared` credentials/tokens are automatically preserved on `engine: "cloudflared"` via `ConfigStore` migration.
- **Modular Codebase Decomposition**:
  - Removed the unimplemented `libcfd` placeholder engine (`src/host/engines/libcfd/engine.ts`), auto-migrating any persisted `engine: "libcfd"` config to `"cloudflared"`.
  - Extracted `BinaryProvisioner` (`src/host/binary-provisioner.ts`) from `TunnelManager`, and split `ConfigPanel.ts` into focused cards (`StatusOverviewCard.ts`, `AdvancedConfigCard.ts`, `EngineBinaryCard.ts`, `WorkerDeploySteps.ts`).
- **Documentation Refresh**:
  - Updated `README.md`, `README.en.md`, `DESIGN.md`, and `docs/PROTOCOL.md` for `v1.0.0`.

## [0.3.3] - 2026-11-30

### Changed
- **Unified 3-Step Setup Wizard**:
  - Moved **Add Magpie Gateway API Key** directly into **Step 3** of the onboarding wizard (`DomainWizardCard`), forming a single clear flow: Step 1 (Authorize Cloudflare Domain) → Step 2 (Create Tunnel & Bind DNS) → Step 3 (Add / Auto-Detect Magpie Gateway API Key).
- **Cross-Device & Mainstream Client Positioning**:
  - Broadened plugin UI copy (`src/client/i18n.ts`), package metadata (`package.json`), and bilingual documentation (`README.md` + `README.en.md`) from mobile `dsh-go`-only wording to general cross-network HTTPS forwarding of local Magpie / OpenAI-compatible AI gateways to any device and client (Cherry Studio, ChatBox, Cursor, Cline, LobeChat, Open WebUI, mobile `dsh-go`, and OpenAI SDKs).

## [0.3.2] - 2026-11-30

### Added
- **Automatic Kernel Installation on Plugin Load (`bootstrapOnLoad`)**:
  - When the plugin is installed and loaded in DSH on a machine without a local `cloudflared` binary (and `autoInstallBinary` is enabled), `TunnelManager.bootstrapOnLoad()` immediately downloads the official private `cloudflared` sidecar into `~/.dsh/magpie-tunnel/bin/` in the background with SHA-256 verification.
  - Concurrent callers (`bootstrapOnLoad`, manual download button, Cloudflare Domain Wizard, and `start()`) share and deduplicate the single in-flight download promise instead of spawning duplicate transfers or failing with conflict errors.
  - Both the Sidebar quick toggle and the top Status Card display live background installation progress (`Installing binary XX%`) with an inline cancel button and download error reporting.
  - `purgeAllData()` and `dispose()` cancel and await any active download before deleting files to prevent Windows file-lock errors.

## [0.3.1] - 2026-11-30

### Changed
- **Removed `quick` (TryCloudflare) Mode**:
  - Removed anonymous `*.trycloudflare.com` Quick Tunnel mode (frequently blocked by Cloudflare HTTP 429 rate limits).
  - Brand-new installations now default directly to fixed-domain **`named`** mode (paired with the in-plugin Cloudflare Hosted-Domain Wizard) alongside **`token`** mode.
  - Persisted `v0.2.0`/`v0.3.0` configs containing `tunnelMode: "quick"` are automatically migrated to `"named"` on load.
- **Fast-Fail Unconfigured Start**:
  - Clicking **Start Tunnel** before binding a domain or token now fails immediately with full preflight details pointing to the Domain Wizard (without downloading the 50+ MB sidecar binary first).

### Fixed
- **Actionable Startup & Crash Error Diagnostics**:
  - `CloudflaredSidecarEngine` and `LibcfdSidecarEngine` now flush stdout/stderr on process `close`, classify `ERR`/`WRN` log levels accurately, and include the redacted last error line directly in startup failure, timeout, and unexpected-exit errors (instead of only showing `code=1, signal=null`).
  - `TunnelManager` now includes preflight check `detail` hints in reported start errors.

## [0.3.0] - 2026-11-30

### Added
- **In-Plugin Cloudflare Hosted-Domain Onboarding Wizard (Zero `~/.cloudflared` Files Required)**:
  - **Step 1 — Isolated Browser OAuth (`CloudflareWizard.startLogin`)**: runs `cloudflared tunnel login` with `HOME`/`USERPROFILE` isolated under `~/.dsh/magpie-tunnel/auth/`, auto-downloads the managed `cloudflared` binary if missing, captures and displays a clickable `https://dash.cloudflare.com/argotunnel?...` link in the GUI, and stores `cert.pem` privately inside the plugin data directory (with cancel & clear-auth controls; never pollutes `~/.cloudflared`).
  - **Step 2 — One-Click Tunnel Creation & Cloudflare DNS Binding (`CloudflareWizard.provisionHostedDomain`)**: accepts any Cloudflare-hosted hostname (e.g. `magpie.yourdomain.com`), creates a Named Tunnel (`--origincert ... --credentials-file ... --output json`) storing credentials securely under `~/.dsh/magpie-tunnel/credentials/<name>.json`, automatically retries with a unique suffix on duplicate auto-generated tunnel names, binds the Cloudflare DNS CNAME (`tunnel route dns --overwrite-dns`), and saves `tunnelMode: "named"` + `hostname` + `tunnelId` + `credentialsFile` into plugin config.
- **Magpie Gateway API Key Entry, Auto-Detection & End-to-End Verification**:
  - **Dedicated `MagpieKeyCard` UI**: enter `sk-magpie-key-*` manually or click **Auto-Detect from Local DSH** (reads `magpie.apiKeyEnv` from `~/.dsh/settings.yaml`, `process.env`, `~/.dsh/.env`, and `~/.dsh/openai-gateway/api-key`).
  - **Strict Secret Protection**: `magpieApiKey` is stripped from all `GET /state` & `GET /config` responses (`cloneConfigForDisplay`), redacted from all runtime logs, and shown only as a masked preview (`sk-mag••••xxxx`). Clicking **Copy Key** in `MobileConnectCard` uses a signed GUI session cookie `POST /dsh-magpie-tunnel/magpie-key/reveal` on demand.
  - **4-Gate Security Preflight (`origin_auth_valid`)**: verifies the saved Magpie API key against local Magpie (`GET /v1/models` with `Authorization: Bearer` + external proxy headers) and reports available model count.
  - **Live Public Endpoint E2E Verification (`POST /dsh-magpie-tunnel/verify-public`)**: probes the active public URL without auth (asserts `401/403`) and with the saved Magpie key (asserts `200 OK` + model count + latency).
- **Testing**:
  - Expanded test suite to 12 files / 50 passing tests covering `CloudflareWizard`, `detectLocalMagpieApiKey`, `verifyPublicEndpoint`, 4-gate preflight, and cookie guards on all new routes.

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
