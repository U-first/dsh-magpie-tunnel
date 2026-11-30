# dsh-magpie-tunnel

Lightweight, zero-install, zero-residue, plug-and-play **Cloudflare Tunnel** manager for **DeepSeek Harness (DSH `0.2.2+` / Cordis 4.1)**.

Exposes your local **Magpie AI Gateway** (`http://127.0.0.1:3425`) to mobile **`dsh-go`** over cellular HTTPS with **one click**—even on a **brand-new PC with no local `cloudflared` installed and no `~/.cloudflared` files**—with built-in Cloudflare hosted-domain setup, Magpie gateway API key management, and strict 4-gate preflight security guards.

---

## Key Features

- **In-Plugin Cloudflare Hosted-Domain Wizard (`v0.3.0`, Zero `~/.cloudflared` Files Needed)**:
  - **Step 1 — Isolated Browser OAuth**: click **Authorize Cloudflare Domain** inside the plugin (auto-downloads `cloudflared` if missing). Opens Cloudflare authorization and saves `cert.pem` privately under `~/.dsh/magpie-tunnel/auth/` without polluting your home directory.
  - **Step 2 — One-Click Tunnel + Automatic DNS Binding**: enter your Cloudflare-hosted domain (e.g. `magpie.yourdomain.com`) and click **Create Tunnel & Bind Domain DNS**. The plugin creates the Named Tunnel, stores credentials under `~/.dsh/magpie-tunnel/credentials/`, creates/updates the Cloudflare CNAME DNS record (`--overwrite-dns`), and saves the configuration automatically.
- **Magpie Gateway API Key Management & Live Public Verification (`v0.3.0`)**:
  - Dedicated **Magpie Gateway API Key** card supporting both manual entry and one-click **Auto-Detect from Local DSH** (reads `magpie.apiKeyEnv` from `~/.dsh/settings.yaml`, env vars, `~/.dsh/.env`, and `~/.dsh/openai-gateway/api-key`).
  - **Zero Passive Exposure**: keys are stripped from all `GET` APIs and redacted from logs; only a masked preview (`sk-mag••••xxxx`) is shown in the UI. Clicking **Copy Key** in the mobile card uses a signed GUI session cookie `POST /magpie-key/reveal` on demand.
  - **End-to-End Public Endpoint Verification**: one click tests that your public URL blocks unauthenticated callers (`401/403`) AND accepts your saved Magpie key (`200 OK` + live model count + latency).
- **True Zero-Install One-Click Startup on Any New PC**:
  - **Auto-Provisioning Sidecar**: clicking **Start Tunnel** (or **Authorize Cloudflare Domain**) automatically downloads the official `cloudflared` binary into `~/.dsh/magpie-tunnel/bin/` if none is present (with live progress, SHA-256 verification, and automatic fallback when GitHub API rate-limits).
  - **Three Tunnel Modes**:
    1. **Quick Tunnel (`quick`, default on new installs)**: zero Cloudflare account or domain required—generates an instant `https://*.trycloudflare.com` URL in one click.
    2. **Token Tunnel (`token`)**: paste a single Cloudflare Zero Trust Tunnel Token (`TUNNEL_TOKEN` passed only via process environment, masked in API responses, redacted from logs).
    3. **Named Tunnel (`named`)**: fixed custom domain via the **in-plugin Domain Wizard** OR one-click import from existing `~/.cloudflared/config.yml`.
- **Ultra-Lightweight & Zero Runtime Dependencies**: Pure TypeScript/ESM bundle (zero `@deepseek-ai/*` runtime dependencies, ~209 KB total built artifacts—no 50+ MB binary bloated into npm).
- **One-Click Plug & Play**:
  - Mounts a quick toggle with live status & auto-install progress directly in DSH's `sidebar.footer.action`.
  - Auto-terminates the managed sidecar process tree (including Windows `taskkill /T /F` fallback) on plugin disable or DSH exit—zero orphan processes.
  - All private data (config, isolated auth cert, tunnel credentials, managed binary) lives inside `~/.dsh/magpie-tunnel/` with a one-click **Stop & Purge** action.
- **Security First (4-Gate Anti-Naked-Exposure Preflight)**:
  1. **Local Magpie Alive Check** (`GET <originUrl>/v1/models`).
  2. **401/403 Auth Guard Check**: sends a simulated external proxied request (`X-Forwarded-For`, `CF-Connecting-IP`, `Host`) without `Authorization`. Blocks startup if Magpie responds `HTTP 200`.
  3. **Authenticated Magpie Key Check (`origin_auth_valid`)**: when a Magpie key is saved, verifies Bearer authentication returns `HTTP 200` and reports available models.
  4. **Mode Config & Metrics Port Check**: validates mode-specific inputs and selects a free local metrics port (`20241–20260`).
  - All mutating and secret-revealing `POST` routes enforce DSH's signed `connection.browserAuth` session cookie.
  - Registers only a read-only agent diagnostic tool (`magpie_tunnel_status`).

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
│   ├── host/                           # Cordis host plugin, CloudflareWizard, Magpie key service,
│   │                                   # 4-gate preflight, reaper, engines, cookie-guarded HTTP routes
│   └── client/                         # DSH Web GUI slots (React 18, DomainWizardCard, MagpieKeyCard,
│                                       # MobileConnectCard, --dsw-* theme tokens, zh/en)
└── test/
    ├── unit/                           # Wizard, Magpie key, 4-gate preflight, validation, redaction, binary manager
    └── integration/                    # Fake sidecar lifecycle + full HTTP route & cookie guard tests
```

---

## Quick Start

### Path A: Fixed Cloudflare-Hosted Domain on a Brand-New PC (Recommended)

1. Install and enable `dsh-magpie-tunnel` in DSH (**Settings → Magpie Tunnel**).
2. In **One-Click Cloudflare Hosted Domain Setup**:
   - Click **Authorize Cloudflare Domain** and approve your domain zone in the browser (the plugin auto-downloads `cloudflared` if absent).
   - Enter your hostname (e.g. `magpie.yourdomain.com`) and click **Create Tunnel & Bind Domain DNS**.
3. In **Magpie Gateway API Key**, click **Auto-Detect from Local DSH** (or paste your `sk-magpie-key-*`).
4. Click **Start Tunnel** → use **Verify Public Endpoint E2E** → copy Base URL & API Key into mobile `dsh-go`.

### Path B: Instant Temporary URL (Zero Domain / Zero Account)

1. Click **Magpie Tunnel** in the sidebar footer (default `quick` mode).
2. On first click, the plugin downloads `cloudflared`, runs preflight, and gives you an instant `https://*.trycloudflare.com/v1` endpoint.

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
