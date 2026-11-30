# dsh-magpie-tunnel

Lightweight, zero-install, zero-residue, plug-and-play **Cloudflare Tunnel** manager for **DeepSeek Harness (DSH `0.2.2+` / Cordis 4.1)**.

Exposes your local **Magpie AI Gateway** (`http://127.0.0.1:3425`) to mobile **`dsh-go`** over cellular HTTPS with **one click**—even on a **brand-new PC with no local `cloudflared` installed**—with no permanent OS background service, no VPN slot conflict, and strict preflight security guards.

---

## Key Features

- **True Zero-Install One-Click Startup on Any New PC (`v0.2.0`)**:
  - **Auto-Provisioning Sidecar**: clicking **Start Tunnel** (or the sidebar footer toggle) automatically downloads the official `cloudflared` binary into `~/.dsh/magpie-tunnel/bin/` if none is present (with live progress, SHA-256 verification, and automatic fallback when GitHub API rate-limits), then runs preflight and starts the tunnel in one seamless flow.
  - **Three Tunnel Modes**:
    1. **Quick Tunnel (`quick`, default on new installs)**: zero Cloudflare account or domain required—generates an instant `https://*.trycloudflare.com` URL in one click.
    2. **Token Tunnel (`token`)**: paste a single Cloudflare Zero Trust Tunnel Token for a permanent custom domain across machines without copying JSON credential files (`TUNNEL_TOKEN` is passed only via process environment, masked in API responses, and redacted from logs).
    3. **Named Tunnel (`named`)**: local `~/.cloudflared/config.yml` & `<tunnelId>.json` mode with one-click import and automatic migration from `v0.1.0`.
- **Ultra-Lightweight & Zero Runtime Dependencies**: Pure TypeScript/ESM bundle (zero `@deepseek-ai/*` runtime dependencies, ~130 KB total built artifacts—no 50+ MB binary bloated into npm).
- **One-Click Plug & Play**:
  - Mounts a quick toggle with live status & auto-install progress directly in DSH's `sidebar.footer.action`.
  - Provides a full configuration & monitoring page under **Settings → Magpie Tunnel** and **Plugins → dsh-magpie-tunnel**.
  - Auto-terminates the managed sidecar process tree (including Windows `taskkill /T /F` fallback) on plugin disable or DSH exit—zero orphan processes.
  - All private data & managed binaries live inside `~/.dsh/magpie-tunnel/` with a one-click **Stop & Purge** action.
- **Security First (Anti-Naked-Exposure Preflight)**:
  - Runs 3 mandatory safety gates before starting in **every** mode (`quick`, `token`, and `named`):
    1. **Local Magpie Alive Check** (`GET <originUrl>/v1/models`).
    2. **401/403 Auth Guard Check**: sends a simulated external proxied request (`X-Forwarded-For`, `CF-Connecting-IP`, `Host`) without `Authorization`. Blocks startup if Magpie responds `HTTP 200` (catching misconfigured `MAGPIE_TRUST_PROXY`).
    3. **Mode Config & Metrics Port Check**: validates mode-specific inputs without logging secrets and selects a free local metrics port (`20241–20260`).
  - All mutating HTTP `POST` routes enforce DSH's signed `connection.browserAuth` session cookie—shell scripts and AI agents cannot toggle public internet exposure.
  - Registers only a read-only agent diagnostic tool (`magpie_tunnel_status`).
  - Never stores Magpie API keys; automatically redacts `sk-magpie-key-*`, `TUNNEL_TOKEN`, `TunnelSecret`, Bearer tokens, and JWTs from runtime logs.
- **Pluggable Sidecar Architecture (`TunnelEngine`)**:
  - Clean `TunnelEngine` interface decoupling lifecycle orchestration from data-plane sidecars (`CloudflaredSidecarEngine` primary + `LibcfdSidecarEngine` optional Phase 3 sidecar with managed release URL support).

---

## Repository Layout

```text
dsh-magpie-tunnel/
├── .github/workflows/ci.yml            # Cross-platform CI (Linux, Windows, macOS)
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
    ├── unit/                           # Pure logic, config migration, preflight, YAML import, binary manager tests
    └── integration/                    # Fake sidecar lifecycle (quick/token/named/auto-install) + cookie guard tests
```

---

## Quick Start

### On a Brand-New PC (Zero Local `cloudflared` Required)

1. Install and enable `dsh-magpie-tunnel` in DSH (`Plugins` → install bundle).
2. Ensure local Magpie is running with LAN sharing / auth enabled (`http://127.0.0.1:3425` returns `401` on proxied unauthenticated requests).
3. Click **Magpie Tunnel** in the sidebar footer (or **Start Tunnel** in **Settings → Magpie Tunnel**):
   - On the first click, the plugin automatically downloads `cloudflared` into `~/.dsh/magpie-tunnel/bin/` (`installing`), runs the 3-gate safety preflight (`checking`), and starts a Quick Tunnel (`running`).
4. Copy the generated **dsh-go API Base URL** (`https://<random>.trycloudflare.com/v1`) into mobile `dsh-go` and enter your `sk-magpie-key-*` key on the phone.
5. *(Optional)* Switch mode to **Token Tunnel** (paste a Cloudflare Zero Trust token) or **Named Tunnel** (click **Import `~/.cloudflared` Config**) whenever you want a fixed custom domain.

### Development & Local Testing

```bash
# 1. Install dev dependencies
pnpm install

# 2. Typecheck, build lib/index.js + lib/client.js, and run all tests
pnpm run check

# 3. Sync built bundle to local DSH desktop profile for live UI testing
pnpm run deploy:local
```

---

## License

[MIT](./LICENSE)
