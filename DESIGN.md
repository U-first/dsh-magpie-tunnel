# dsh-magpie-tunnel — Architecture & Engineering Design (v1.0)

> **Positioning**: Zero-dependency, zero-binary dual-engine Cloudflare Tunnel plugin for DeepSeek Harness (`DSH 0.2.2+` / Cordis 4.1) that securely exposes local Magpie / OpenAI-compatible AI gateways over HTTPS to any device across networks.  
> **Repository**: `https://github.com/U-first/dsh-magpie-tunnel`

---

## 1. Design Principles

1. **Zero Runtime Dependencies (`dependencies: {}`)**:
   - Built solely on Node.js `>= 22` standard APIs (`http`, `crypto`, `fs/promises`, native WHATWG `WebSocket`, `fetch`) and Cloudflare Workers Web Standards.
   - Eliminates supply-chain bloat and pnpm `pendingBuilds` approval friction during DSH plugin installation.
2. **Dual-Engine Pluggable Data Plane (`TunnelEngine`)**:
   - **Default Engine (`worker-ws`, v1.0)**: Pure TypeScript/Node 22 in-process WebSocket multiplexer paired with an embedded **14.7 KB** Cloudflare Worker + SQLite Hibernatable Durable Object (`dmt.v1` 6-frame binary protocol). Zero 53 MB external binary, works on Cloudflare's Free tier with either a Custom Domain or free `*.workers.dev`.
   - **Classic Engine (`cloudflared`, optional)**: Process-isolated official `cloudflared` sidecar with on-demand SHA-256 managed binary provisioning (`~/.dsh/magpie-tunnel/bin/`), isolated OAuth (`~/.dsh/magpie-tunnel/auth/`), Named/Token tunnel support, and `~/.cloudflared/config.yml` import.
3. **Single Source of Truth Protocol Layer**:
   - `src/protocol/` is compiled into both `lib/edge-worker.js` (browser/Workers target) and `lib/index.js` (Node 22 target), guaranteeing zero wire-format drift between client and edge.
4. **Secure by Default**:
   - Mandatory 4-gate preflight guard (`origin_alive`, `origin_auth_guard` requiring `401/403` on unauthenticated proxied probes, `origin_auth_valid`, `config_and_port`).
   - DSH `connection.browserAuth` signed session Cookie guard on every mutating, deploy, and secret-reveal `POST` route.
   - Edge Worker blocks sensitive paths (`/.env`, `/.git`, `..`, `node_modules`) with `403`.
   - Constant-time `TUNNEL_SECRET` comparison; one-shot deployment API tokens are never persisted; secrets are stripped from all `GET` responses and redacted from logs/errors.
5. **Zero-Residue Plug & Play**:
   - All plugin state lives strictly under `~/.dsh/magpie-tunnel/`.
   - Disposing/uninstalling tears down active connections/process trees cleanly; one-click purge wipes the entire private directory.

---

## 2. Repository Architecture

```text
dsh-magpie-tunnel/
├── cordis.patch.yml                      # DSH bundle mount declaration
├── package.json                          # Zero runtime deps, exports, build/check scripts
├── DESIGN.md                             # This architecture document
├── docs/
│   └── PROTOCOL.md                       # dmt.v1 6-frame binary wire protocol & flow control spec
├── scripts/
│   ├── build.mjs                         # 3-target esbuild pipeline (edge-worker, host, client)
│   └── deploy-local.mjs                  # Local DSH profile sync helper
├── src/
│   ├── protocol/                         # Shared Host & Edge wire contract (zero platform deps)
│   │   ├── frames.ts                     # dmt.v1 6-frame codec, hop-by-hop filter, sensitive-path guard
│   │   ├── flow-control.ts               # SendWindow & adaptive ReceiveWindow (256 KiB -> 4 MiB)
│   │   └── index.ts                      # Barrel exports
│   ├── edge/                             # Cloudflare Worker + Hibernatable Durable Object
│   │   ├── tunnel-core.ts                # Pure Web-Standards EdgeTunnelRelay (reused in Node E2E tests)
│   │   ├── worker.ts                     # Cloudflare Worker entry + TunnelDurableObject
│   │   └── embedded.ts                   # Build-time injected minified edge worker source
│   ├── shared/                           # Host & Client shared domain contracts
│   │   ├── types.ts                      # TunnelConfig, TunnelSnapshot, WorkerDeploy*, Preflight*
│   │   ├── defaults.ts                   # PLUGIN_VERSION, DEFAULT_CONFIG (engine: "worker-ws")
│   │   ├── validation.ts                 # Mode/engine-aware validation & secret-preserving merge
│   │   ├── redact.ts                     # Log & error redaction + masked preview helper
│   │   └── state-machine.ts              # Pure finite state machine transition guards
│   ├── host/                             # DSH Cordis 4.1 Host layer (Node >= 22 ESM)
│   │   ├── index.ts                      # Cordis apply(ctx), webServer routes, read-only status tool
│   │   ├── paths.ts                      # Isolated ~/.dsh/magpie-tunnel/ directory layout
│   │   ├── config-store.ts               # Atomic JSON persistence + v0.1-v0.3 legacy migration
│   │   ├── log-buffer.ts                 # Bounded redacted ring log buffer
│   │   ├── preflight.ts                  # 4-gate safety preflight + public E2E verifier
│   │   ├── binary-provisioner.ts         # Deduplicated sidecar binary install/cancel coordinator
│   │   ├── worker-deployer.ts            # Zero-CLI Cloudflare REST API v4 Worker + DO deployer
│   │   ├── cloudflare-wizard.ts          # Classic cloudflared isolated OAuth + DNS wizard
│   │   ├── magpie-key.ts                 # Local DSH Magpie API key auto-detector
│   │   ├── local-import.ts               # ~/.cloudflared/config.yml one-click importer
│   │   ├── process-reaper.ts             # Cross-platform graceful stop + Windows tree cleanup
│   │   ├── tunnel-manager.ts             # Exclusive-lock lifecycle orchestrator
│   │   ├── routes.ts                     # /dsh-magpie-tunnel/* HTTP routes + browserAuth cookie guard
│   │   └── engines/
│   │       ├── types.ts                  # TunnelEngine interface
│   │       ├── registry.ts               # Engine registry ("worker-ws", "cloudflared")
│   │       ├── worker-ws/
│   │       │   └── engine.ts             # Pure Node 22 WebSocket streaming tunnel engine
│   │       └── cloudflared/
│   │           ├── config-gen.ts         # Runtime private config.yml generator
│   │           ├── binary-manager.ts     # GitHub Release downloader + SHA-256 verifier
│   │           └── engine.ts             # Managed cloudflared sidecar engine
│   └── client/                           # DSH Web GUI layer (React 18, --dsw-* tokens, ZH/EN)
│       ├── index.ts                      # Slot registration (sidebar, plugins config, settings)
│       ├── api.ts                        # Typed /dsh-magpie-tunnel/* fetch client
│       ├── i18n.ts                       # Bilingual ZH/EN dictionary
│       ├── styles.ts                     # Scoped CSS using DSH theme variables
│       ├── icons.ts                      # Inline SVG icons
│       └── components/
│           ├── SidebarToggle.ts          # Sidebar footer 1-click toggle + phase badge
│           ├── ConfigPanel.ts            # Composed settings panel container
│           ├── StatusOverviewCard.ts     # Phase, engine badge, Start/Stop/Preflight/Import controls
│           ├── DomainWizardCard.ts       # Dual-tab 3-step onboarding wizard (Worker WS / cloudflared)
│           ├── WorkerDeploySteps.ts      # Step 1-2 one-shot CF Token inspect & 1-click deploy UI
│           ├── MagpieKeyCard.ts          # Step 3 Magpie API key manual/auto-detect UI
│           ├── MobileConnectCard.ts      # Cross-device /v1 URL, cookie-guarded key copy, E2E probe
│           ├── AdvancedConfigCard.ts     # Engine selector, mode, origin URL, protocol, timeouts
│           ├── EngineBinaryCard.ts       # Built-in vs managed sidecar status & download controls
│           └── LogDrawer.ts              # Redacted real-time ring log viewer
└── test/
    ├── protocol/                         # Wire codec & sliding-window flow-control unit tests
    ├── unit/                             # Validation, config migration, preflight, deployer, wizard tests
    └── integration/                      # Real Node E2E SSE/abort/backpressure, routes, manager tests
```

---

## 3. Build Pipeline (`scripts/build.mjs`)

1. **`lib/edge-worker.js`** (~14.7 KB minified ESM): Bundles `src/edge/worker.ts` + `src/protocol/*` for Cloudflare Workers.
2. **`lib/index.js`** (Node 22 ESM): Bundles `src/host/index.ts` and injects `__DMT_EMBEDDED_EDGE_WORKER__` verbatim so `CloudflareWorkerDeployer` deploys the exact built Worker with zero filesystem reads or external CLIs.
3. **`lib/client.js`** (DSH `window.__ModuleLoader__.load` wrapper, external `react`): Bundles `src/client/index.ts` for the DSH Web GUI.

---

## 4. Backward-Compatible Migration (`v0.x -> v1.0`)

`ConfigStore.load()` automatically preserves existing user setups:
- Legacy configs containing `tunnelMode: "quick"` or missing `tunnelMode` migrate to `"named"`.
- Legacy configs with `engine: "libcfd"` migrate to `"cloudflared"`.
- Legacy `v0.1`–`v0.3` configs without an explicit `engine` key that contain `tunnelId`, `credentialsFile`, or `tunnelToken` (and no `workerUrl`/`workerSecret`) migrate to `"cloudflared"`.
- Brand-new installations default cleanly to `engine: "worker-ws"` with zero sidecar binary download.

---

## 5. HTTP API Contract (`/dsh-magpie-tunnel/*`)

All mutating, deploy, and secret-reveal `POST` routes require a valid DSH `connection.browserAuth` session cookie:

| Endpoint | Method | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `/state` | `GET` | Read | Snapshot + masked config + `cookieGateEnforced` |
| `/logs` | `GET` | Read | Bounded redacted ring logs |
| `/config` | `GET` / `POST` | Read / Cookie | Read masked config or validate & atomically save patch |
| `/start` / `/stop` | `POST` | Cookie | Exclusive-lock tunnel start (with 4-gate preflight) / stop |
| `/preflight` | `POST` | Cookie | Run standalone 4-gate safety check |
| `/verify-public` | `POST` | Cookie | Live public E2E probe (`401` unauth + `200` auth) |
| `/worker/inspect` | `POST` | Cookie | One-shot CF API Token verification & account/zone discovery |
| `/worker/deploy` | `POST` | Cookie | One-click Worker + Hibernatable DO + route deployment |
| `/magpie-key/detect` | `POST` | Cookie | Auto-detect local DSH Magpie API key |
| `/magpie-key/reveal` | `POST` | Cookie | On-demand key reveal for clipboard copy |
| `/cloudflare/login/start` / `cancel` / `clear` | `POST` | Cookie | Classic `cloudflared` isolated browser OAuth |
| `/cloudflare/provision` | `POST` | Cookie | Classic `cloudflared` tunnel create + DNS CNAME bind |
| `/import-local` | `POST` | Cookie | Import existing `~/.cloudflared/config.yml` |
| `/binary/install` / `cancel` | `POST` | Cookie | Classic `cloudflared` managed binary download/cancel |
| `/purge` | `POST` | Cookie | Stop tunnel and wipe `~/.dsh/magpie-tunnel/` |
