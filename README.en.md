<h1 align="center">dsh-magpie-tunnel</h1>

<p align="center">
  <strong>Securely expose your local Magpie / OpenAI-compatible AI gateway over HTTPS via Cloudflare Tunnel to any device across networks.</strong>
</p>

<p align="center">
  <a href="https://github.com/U-first/dsh-magpie-tunnel/actions/workflows/ci.yml"><img src="https://github.com/U-first/dsh-magpie-tunnel/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/U-first/dsh-magpie-tunnel/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-0F172A" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-339933" alt="Node >= 22">
  <img src="https://img.shields.io/badge/DSH-Plugin-2563EB" alt="DeepSeek Harness Plugin">
</p>

<p align="center">
  <a href="README.md">简体中文</a> · English
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#supported-devices--clients">Supported Clients</a> ·
  <a href="#3-minute-quick-start">Quick Start</a> ·
  <a href="#how-it-works">How It Works</a> ·
  <a href="#security--zero-residue-cleanup">Security & Cleanup</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

> **TL;DR**: Install `dsh-magpie-tunnel` in [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) and follow the **3-step GUI wizard** to publish your local Magpie gateway (or any authenticated local OpenAI-compatible server) on a fixed HTTPS domain. Connect from **any laptop, tablet, phone, or AI client on any network**—no public IP, no port forwarding, and no manual CLI config required.

---

## Features

- **Automatic Private Kernel Install on Load**: Downloads the official `cloudflared` binary into `~/.dsh/magpie-tunnel/bin/` with SHA-256 verification automatically when loaded—never touches system `PATH` or `~/.cloudflared/`.
- **Built-In 3-Step GUI Setup Wizard**: Zero manual `~/.cloudflared` setup on a fresh PC:
  1. Authorize your Cloudflare domain in the browser (isolated inside the plugin's private auth directory)
  2. Enter your hostname to automatically create a Named Tunnel and route its Cloudflare DNS CNAME
  3. Paste or one-click auto-detect your local Magpie Gateway API Key from DSH
- **Cross-Device Endpoint Card & Live E2E Verification**: Copy `https://your-domain/v1`, copy your API key on demand via cookie-authenticated clipboard action, and run a live public E2E probe.
- **4-Gate Anti-Naked-Exposure Preflight**: Verifies config completeness, local origin reachability, **mandatory `401`/`403` rejection on unauthenticated proxied requests**, and optional API key validity before exposing traffic.
- **True Plug-and-Play & Zero Residue**: One-click sidebar toggle, automatic child process-tree reaping on unload, and a one-click purge button that removes `~/.dsh/magpie-tunnel/` completely.

---

## Supported Devices & Clients

Any device on any network running a standard **OpenAI-compatible client (Base URL + API Key)** works out of the box:

| Category | Popular Clients | How to Configure |
| --- | --- | --- |
| **Desktop AI Clients** | **Cherry Studio**, **ChatBox**, **AnythingLLM** | Base URL: `https://your-domain/v1` + Magpie API Key |
| **AI Coding IDEs & Extensions** | **Cursor**, **Cline**, **Continue**, **Roo Code** | Set Custom OpenAI Base URL to `https://your-domain/v1` |
| **Web / Self-Hosted UIs** | **Open WebUI**, **LobeChat**, **NextChat** | Add OpenAI-compatible provider with your HTTPS URL & key |
| **Mobile & Tablet Apps** | **dsh-go**, **ChatBox Mobile**, and other mobile clients | Paste the Base URL & API Key from the plugin endpoint card |
| **Scripts & SDKs** | OpenAI Python / Node.js SDK, `curl` | Set `base_url="https://your-domain/v1"` and `api_key` |

> **Tip**: By default the tunnel forwards to DSH's local Magpie gateway (`http://127.0.0.1:3425`). You can point **Local Magpie Origin URL** in Advanced Configuration to any authenticated local OpenAI-compatible gateway (e.g., LiteLLM, New API, or a local proxy) to forward all models behind it.

---

## 3-Minute Quick Start

### 1. Install the Plugin

#### Option A: DSH Desktop GUI (Recommended)

1. Open DeepSeek Harness and go to **Plugins → Add plugin**.
2. Enter `github:U-first/dsh-magpie-tunnel` (or `dsh-magpie-tunnel` once published on npm / plugin market).
3. Click **Install** and **Enable**. The plugin automatically fetches the official private `cloudflared` binary in the background.

#### Option B: DSH CLI

```bash
dsh plugin --profile web add github:U-first/dsh-magpie-tunnel
```

### 2. Complete the 3-Step Setup Wizard

Open **Settings → Magpie Tunnel** (or **Plugins → dsh-magpie-tunnel**):

1. **Step 1: Authorize Your Cloudflare Domain in Browser**
   Click **Authorize Cloudflare Domain** and approve your Cloudflare-hosted zone in the browser.
2. **Step 2: Enter Cloudflare-Hosted Hostname & Provision Tunnel + DNS**
   Enter a hostname such as `magpie.yourdomain.com` and click **Create Tunnel & Bind Domain DNS**.
3. **Step 3: Add Magpie Gateway API Key (Optional, Recommended)**
   Click **Auto-Detect from Local DSH** (or paste `sk-magpie-key-...` and click **Save Key**).

> Already have `~/.cloudflared/config.yml`? Click **Import ~/.cloudflared** at the top. Prefer Cloudflare Zero Trust Dashboard tokens? Switch Tunnel Mode to **Token Tunnel** and paste your `eyJ...` token.

### 3. Start & Connect From Any Device

1. Click **Start Tunnel** (or toggle **Magpie Tunnel** in the sidebar footer).
2. Click **Verify Public Endpoint E2E** in the **Cross-Device API Endpoint** card to confirm unauthenticated `401/403` blocking and authenticated `200 OK` model listing.
3. Paste `https://your-domain/v1` and your API key into **Cherry Studio, ChatBox, Cursor, LobeChat, Open WebUI, mobile dsh-go**, or any OpenAI-compatible tool.

---

## How It Works

```mermaid
flowchart LR
  Clients["Remote Devices & Clients<br/>Cherry Studio / ChatBox / Cursor /<br/>Open WebUI / LobeChat / dsh-go"]
  CF["Cloudflare Edge<br/>HTTPS + Fixed Domain"]
  Sidecar["Plugin Private cloudflared<br/>~/.dsh/magpie-tunnel/bin/"]
  Origin["Local Magpie / OpenAI Gateway<br/>http://127.0.0.1:3425"]

  Clients -->|"HTTPS (Bearer API Key)"| CF
  CF -->|"Encrypted outbound tunnel (HTTP/2)"| Sidecar
  Sidecar -->|"Local loopback proxy"| Origin
```

- Establishes an outbound encrypted Cloudflare Tunnel—**no open inbound router ports required**.
- All plugin data (config, isolated auth cert, tunnel credentials, managed binary) lives strictly under `~/.dsh/magpie-tunnel/`.

---

## Security & Zero-Residue Cleanup

- **4-Gate Preflight Guard**:
  1. `config_valid` — validates tunnel settings and loopback origin URL.
  2. `origin_reachable` — verifies the local gateway responds.
  3. `origin_auth_enforced` — probes `/v1/models` with external proxy headers and no credentials; **blocks startup unless the origin returns `401` or `403`**.
  4. `origin_auth_valid` — when Step 3 API key is set, verifies authenticated `200 OK` access.
- **DSH Session Cookie Write Guard**: All mutating and secret-access `POST` routes under `/dsh-magpie-tunnel/*` require a valid DSH `connection.browserAuth` session cookie.
- **Secret Redaction**: `magpieApiKey` and `tunnelToken` are omitted from all `GET` responses, DOM text, CLI arguments, and runtime logs (`TUNNEL_TOKEN` is passed strictly via environment variable).
- **Read-Only Agent Tool**: `magpie_tunnel_status` reports status/preflight only and never starts/stops the tunnel or leaks secrets.
- **Zero-Residue Cleanup**: Click **Stop & Purge Private Data** under **Zero-Residue Cleanup** to terminate the tunnel and delete `~/.dsh/magpie-tunnel/` before uninstalling the plugin.

---

## FAQ

<details>
<summary><b>Why is Step 3 (Magpie Gateway API Key) optional?</b></summary>

Cloudflare Tunnel forwards HTTP traffic regardless of whether the plugin stores your API key. Saving it unlocks Gate 4 key validation, one-click public E2E verification, and cookie-protected clipboard copy for remote clients.

</details>

<details>
<summary><b>Why was Quick Tunnel (trycloudflare.com) removed?</b></summary>

Anonymous `*.trycloudflare.com` tunnels are intended by Cloudflare only for temporary testing, frequently hit HTTP `429` rate limits, and rotate URLs on every restart. Fixed-domain Named and Token tunnels stay reliable without forcing you to re-enter URLs on every client.

</details>

<details>
<summary><b>Development & Tests</b></summary>

```bash
npm install
npm run check   # Runs tsc --noEmit, esbuild bundle, and Vitest suite
```

See [DESIGN.md](DESIGN.md) for architecture details and [CHANGELOG.md](CHANGELOG.md) for release history.

</details>

---

## License

[MIT](LICENSE)
