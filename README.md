# dsh-magpie-tunnel

Lightweight, zero-residue, plug-and-play **Cloudflare Named Tunnel** manager for **DeepSeek Harness (DSH `0.2.2+` / Cordis 4.1)**.

Exposes your local **Magpie AI Gateway** (`http://127.0.0.1:3425`) to mobile **`dsh-go`** over cellular HTTPS with **one click**—no permanent OS background service, no VPN slot conflict, and strict preflight security guards.

---

## Key Features

- **Ultra-Lightweight & Zero Runtime Dependencies**: Pure TypeScript/ESM bundle (zero `@deepseek-ai/*` runtime dependencies, no bundled 50+ MB binary inside npm).
- **One-Click Plug & Play**:
  - Mounts a quick toggle with live status indicator directly in DSH's `sidebar.footer.action`.
  - Provides a full configuration & monitoring page under **Settings → Magpie Tunnel** and **Plugins → dsh-magpie-tunnel**.
  - Auto-terminates the managed sidecar process tree (including Windows `taskkill /T /F` fallback) on plugin disable or DSH exit—zero orphan processes.
  - All private data lives in `~/.dsh/magpie-tunnel/` with a one-click **Stop & Purge** action.
- **Security First (Anti-Naked-Exposure Preflight)**:
  - Runs 3 mandatory safety gates before starting:
    1. **Local Magpie Alive Check** (`GET <originUrl>/v1/models`).
    2. **401/403 Auth Guard Check**: sends a simulated external proxied request (`X-Forwarded-For`, `CF-Connecting-IP`, `Host`) without `Authorization`. Blocks startup if Magpie responds `HTTP 200` (catching misconfigured `MAGPIE_TRUST_PROXY`).
    3. **Credentials & Metrics Port Check**: validates credentials JSON structure without logging secrets and selects a free local metrics port (`20241–20260`).
  - All mutating HTTP `POST` routes enforce DSH's signed `connection.browserAuth` session cookie—shell scripts and AI agents cannot toggle public internet exposure.
  - Registers only a read-only agent diagnostic tool (`magpie_tunnel_status`).
  - Never stores Magpie API keys; automatically redacts `sk-magpie-key-*`, `TunnelSecret`, Bearer tokens, and JWTs from runtime logs.
- **Zero-Dependency Setup (Phase 2)**:
  - **One-Click Local Import**: scans `~/.cloudflared/config.yml` and `*.json` to auto-populate `tunnelId`, `credentialsFile`, `hostname`, `originUrl`, and `protocol`.
  - **Managed Private Binary**: detects system `cloudflared` or downloads the official GitHub Release binary directly into `~/.dsh/magpie-tunnel/bin/` with SHA-256 verification and cancelable progress.
- **Pluggable Sidecar Architecture (Phase 3 Ready)**:
  - Clean `TunnelEngine` interface decoupling lifecycle orchestration from data-plane sidecars (`CloudflaredSidecarEngine` primary + `LibcfdSidecarEngine` experimental Phase 3 adapter).

---

## Repository Layout

```text
dsh-magpie-tunnel/
├── DESIGN.md                           # Detailed architecture & phased implementation spec
├── cordis.patch.yml                    # DSH profile bundle declaration
├── scripts/
│   ├── build.mjs                       # Dual-entry esbuild bundler (lib/index.js + lib/client.js)
│   └── deploy-local.mjs                # Sync build artifacts to local ~/.dsh/profiles/desktop
├── src/
│   ├── shared/                         # Pure TS contracts, validation, redaction, state machine
│   ├── host/                           # Cordis host plugin, preflight, reaper, engines, HTTP routes
│   └── client/                         # DSH Web GUI slots (React 18, --dsw-* theme tokens, zh/en)
└── test/
    ├── unit/                           # Pure logic, preflight, YAML import, binary manager tests
    └── integration/                    # Fake sidecar lifecycle + browserAuth route guard tests
```

---

## Quick Start (Development & Local Testing)

```bash
# 1. Install dev dependencies
pnpm install

# 2. Typecheck, build lib/index.js + lib/client.js, and run all tests
pnpm run check

# 3. Sync built bundle to local DSH desktop profile for live UI testing
pnpm run deploy:local
```

### Connecting Mobile `dsh-go`

1. Click **Import `~/.cloudflared` Config** (or fill in `hostname`, `tunnelId`, `credentialsFile`, and keep `protocol: http2`).
2. Click **Run Preflight** to confirm your local Magpie gateway rejects unauthenticated proxied requests with `HTTP 401`.
3. Click **Start Tunnel** (or use the sidebar footer toggle).
4. Copy the generated **dsh-go API Base URL** (`https://<hostname>/v1`) into mobile `dsh-go` and paste your `sk-magpie-key-*` API key directly on the phone.

---

## Phase 3 Roadmap (`libcfd` Micro-Kernel Sidecar)

The `LibcfdSidecarEngine` adapter (`src/host/engines/libcfd/engine.ts`) reserves a drop-in slot for an independent Rust sidecar binary built on `apersomany/libcfd` (~2 MB). Before promoting it as a default engine, complete:

1. Cross-platform Windows x64 + macOS arm64 + Linux x64 CI builds for `libcfd-sidecar`.
2. Full SSE streaming + chunked transfer soak testing against local Magpie `/v1/chat/completions`.
3. `/ready` HTTP metrics endpoint compatibility (`--config <path> --metrics 127.0.0.1:<port>`).

---

## License

[MIT](./LICENSE)
