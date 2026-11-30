# dsh-magpie-tunnel — 插件架构设计与分阶段实施方案

> **定位**：面向 DeepSeek Harness（DSH `0.2.2+` / Cordis 4.1）的轻量化、一键插拔、结构化 **Magpie 本地网关 Cloudflare Tunnel 启停插件**。  
> **目标仓库**：`https://github.com/U-first/dsh-magpie-tunnel.git`  
> **本地工作目录**：`D:\dsh-magpie-tunnel`

---

## 1. 背景与核心目标

### 1.1 解决的问题
在日常移动端使用 `dsh-go` 时，若希望手机走蜂窝流量（不占用 VPN 槽位、与代理/梯子零冲突）安全访问电脑本地运行的 Magpie AI 网关（默认 `http://127.0.0.1:3425`），最佳实践是借助 **Cloudflare Named Tunnel（强制 `http2` 协议）** 将本地网关映射至自定义 HTTPS 域名（例如 `https://magpie.ohmyai.de5.net`）。

但直接通过系统级 `cloudflared` 服务常驻存在以下痛点：
- 开机常驻难以按需开关，忘记关闭时增加公网暴露窗口；
- 系统全局安装 `cloudflared` 与手动编写 `config.yml` 对新机器不够友好；
- 启动前若忘记开启 Magpie 局域网共享或误配 `MAGPIE_TRUST_PROXY`，存在网关鉴权绕过风险；
- 缺少直接在 DSH 界面内一目了然的状态灯、实时脱敏日志与手机接入配置复制入口。

### 1.2 核心设计原则
1. **极致轻量化（Lightweight）**：零重型运行时依赖、不打包 50+ MB 二进制进 npm 包、不启动多余中间代理服务器，插件本体体积控制在百 KB 级。
2. **一键插拔（Zero-Residue Plug & Play）**：
   - 安装/启用插件即在 DSH 侧栏与插件设置页挂载开关与面板；
   - 停用/卸载插件或 DSH 退出时自动优雅终止托管子进程（含 Windows 进程树兜底清理），绝不留孤儿进程；
   - 插件私有数据集中存放于 `~/.dsh/magpie-tunnel/`，提供一键清理接口，卸载即归零。
3. **结构化与高可读性（Structured & Maintainable）**：参考 `unjs/untun`、`ai-eks/dsh-auth-tunnel`、`dsh-windows-mcp` 等成熟仓库分层，严格区分 `shared/`（契约与纯逻辑）、`host/`（Cordis 宿主与引擎）、`client/`（Web UI 组件）、`test/`（单测与假进程集成测试）。
4. **安全优先（Secure by Default）**：
   - 每次启动前执行三项安全防裸奔预检（Magpie 存活 + 鉴权 401 强制检查 + 本地/端口冲突探测）；
   - 写操作 HTTP API 严格校验 DSH `browserAuth` 签名会话 Cookie，防止脚本或 Agent 越权启停公网隧道；
   - 插件配置绝不明文存储 Magpie API Key，日志流对 `sk-magpie-key-*`、`TunnelSecret`、Bearer Token 实时脱敏。

---

## 2. 关键技术选型与架构决策

### 2.1 为什么采用「Sidecar 子进程隔离 + 可插拔引擎」而非「进程内 `napi-rs`」
- **故障隔离（Blast Radius）**：隧道是长连接网络 IO 服务。若采用 `napi-rs` 跑在 DSH Node 主进程内，Rust FFI panic、Tokio 运行时异常或 TLS 句柄卡死会直接拖垮整个 DSH 宿主进程及所有运行中的 Agent 会话；而 Sidecar 子进程崩溃仅触发可控重启与状态告警，零波及宿主。
- **跨平台一键插拔**：DSH `plugin_manager` 对带原生编译脚本的包会触发 `approvedBuilds` 拦截，且预编译 `.node` 需维护多平台 ABI（如 Node 24）。纯 JS/TS 分发 + 按需私有目录托管二进制完全绕开原生构建门槛。
- **双引擎平滑演进**：通过统一 `TunnelEngine` 接口解耦控制面与数据面：
  - **主引擎（Phase 1 & 2）**：`CloudflaredSidecarEngine` — 复用本机已装 `cloudflared` 或自动下载官方二进制至 `~/.dsh/magpie-tunnel/bin/`（SHA-256 校验），零协议漂移风险，100% 兼容 SSE 流式响应与 `http2` 协议。
  - **可选微内核引擎（Phase 3 预留）**：`LibcfdSidecarEngine` — 独立编译的轻量 Rust Sidecar（基于 `apersomany/libcfd`），仍保持进程隔离，可在设置页一键热切。

### 2.2 为什么采用「零 `@deepseek-ai/*` 运行时强依赖」的 Cordis 4.1 接入模式
经实测本机 DSH `0.2.2-rc.5` 运行时与已装插件（如 `dsh-windows-mcp`）：
- Host 侧只需导出标准 ESM `export const name`、`export function apply(ctx)` 与 `export default { name, apply }`，通过 `ctx.inject(['webServer'], ...)` 动态获取 DSH 内置服务，使用 `scoped.effect(...)` 注册路由并在插件卸载时自动回收。
- Client 侧打包为 `window.__ModuleLoader__.load({ id: 'dsh-magpie-tunnel', factory: (require) => ... })` 格式，仅外部引用 DSH 提供的 `react`，使用 `ctx.slots.inject` / `ctx.slots.register` 挂载到真实存在的 Slot：
  - `sidebar.footer.action`（侧栏底部「设置」旁一键开关 + 状态圆点）
  - `plugins.bundle.config`（`key: 'dsh-magpie-tunnel'`，Plugins 详情页完整控制与配置面板）
  - `settings.section` + `settings.section.icon`（Settings 独立分组入口，便于快速访问）
- UI 全部使用 DSH 主题变量（`--dsw-*`），自动适配浅色/深色主题，内置中英双语（自动跟随 `ctx.get('locale')`）。

---

## 3. 仓库目录结构

```text
dsh-magpie-tunnel/
├── DESIGN.md                           # 本架构设计与分阶段实施方案
├── README.md                           # 中文/英文快速上手、安全说明与开发指南
├── CHANGELOG.md                        # 版本变更记录
├── LICENSE                             # MIT 许可证
├── package.json                        # DSH bundle 元数据（dsh.bundle.patch / dsh.client）
├── cordis.patch.yml                    # DSH Profile 一键挂载声明
├── tsconfig.json                       # TypeScript 严格类型配置
├── vitest.config.ts                    # Vitest 测试配置
├── .gitignore
├── scripts/
│   ├── build.mjs                       # 构建 Host (lib/index.js) 与 Client (lib/client.js)
│   └── deploy-local.mjs                # 一键部署到本机 ~/.dsh/profiles/desktop 进行联调
├── src/
│   ├── shared/                         # Host 与 Client 共享契约（纯 TS，无 Node 专属依赖）
│   │   ├── types.ts                    # TunnelPhase / TunnelConfig / TunnelSnapshot / PreflightReport
│   │   ├── defaults.ts                 # 默认配置、常量路径、协议枚举
│   │   ├── validation.ts               # 配置校验与标准化（域名、端口、协议、路径）
│   │   ├── redact.ts                   # 敏感信息脱敏（sk-magpie-key-* / TunnelSecret / Bearer）
│   │   └── state-machine.ts            # 纯函数有限状态机（状态迁移守卫与合法性校验）
│   ├── host/                           # DSH Cordis Host 插件层（Node >= 22 ESM）
│   │   ├── index.ts                    # Cordis 入口：apply(ctx)、生命周期清理、可选只读 Agent 工具
│   │   ├── config-store.ts             # 配置读写（~/.dsh/magpie-tunnel/config.json）与原子保存
│   │   ├── log-buffer.ts               # 环形脱敏日志缓冲（内存上限可控）
│   │   ├── preflight.ts                # 三项安全防裸奔预检（Magpie 存活、401 鉴权、端口/进程冲突）
│   │   ├── local-import.ts             # Phase 2：扫描 ~/.cloudflared/config.yml 一键回填配置
│   │   ├── process-reaper.ts           # 跨平台优雅退出 + Windows taskkill /T /F 进程树兜底
│   │   ├── tunnel-manager.ts           # 编排状态机、并发互斥锁、周期健康探活、引擎调度
│   │   ├── routes.ts                   # DSH webServer 路由注册与 browserAuth Cookie 写保护
│   │   └── engines/
│   │       ├── types.ts                # 统一 TunnelEngine 抽象接口
│   │       ├── registry.ts             # 引擎注册表（按 ID 选择主/备引擎）
│   │       ├── cloudflared/
│   │       │   ├── config-gen.ts       # 动态生成私有目录运行态 config.yml（不污染用户配置）
│   │       │   ├── binary-manager.ts   # Phase 2：系统探测 + 私有目录按需下载 + SHA-256 校验
│   │       │   └── engine.ts           # CloudflaredSidecarEngine 实现（metrics 探活、启停）
│   │       └── libcfd/
│   │           └── engine.ts           # Phase 3：LibcfdSidecarEngine 预留骨架与接口实现
│   └── client/                         # DSH Web GUI Client 插件层（React 18）
│       ├── index.ts                    # Client 入口：inject=['slots']、样式注入、Slot 注册
│       ├── api.ts                      # 封装 /dsh-magpie-tunnel/* HTTP 调用
│       ├── i18n.ts                     # 中英双语词典与 DSH locale 联动
│       ├── styles.ts                   # 基于 --dsw-* token 的轻量化 scoped CSS
│       ├── icons.ts                    # 内联 SVG 图标（零外部图标库依赖）
│       └── components/
│           ├── SidebarToggle.ts        # sidebar.footer.action 一键开关 + 状态指示灯
│           ├── ConfigPanel.ts          # plugins.bundle.config / settings.section 完整管理页
│           ├── MobileConnectCard.ts    # 手机 dsh-go 接入地址与一键复制卡片（不存明文 Key）
│           └── LogDrawer.ts            # 实时脱敏日志查看器
└── test/
    ├── unit/
    │   ├── state-machine.test.ts       # 状态机合法/非法迁移测试
    │   ├── validation.test.ts          # 配置校验与标准化测试
    │   ├── redact.test.ts              # 敏感凭证脱敏正则测试
    │   ├── config-gen.test.ts          # 动态 config.yml 生成测试
    │   ├── preflight.test.ts           # 模拟本地 HTTP 服务验证 401/200/断连预检
    │   ├── local-import.test.ts        # Phase 2：~/.cloudflared/config.yml 解析测试
    │   └── binary-manager.test.ts      # Phase 2：二进制探测与 SHA-256 校验测试
    └── integration/
        ├── fixtures/
        │   └── fake-cloudflared.mjs    # 模拟 cloudflared（支持 ready / metrics / crash / stubborn 模式）
        ├── tunnel-manager.test.ts      # 假进程全生命周期启停、并发锁、异常崩溃、探活、清理测试
        └── routes.test.ts              # webServer 路由鉴权（Cookie 拦截 vs 放行）与端到端 API 测试
```

---

## 4. 核心模块详细设计

### 4.1 有限状态机（`src/shared/state-machine.ts`）

```text
stopped ──(start)──▶ checking (执行3项安全预检)
                        │
          ┌─────────────┴─────────────┐
          ▼ (预检失败)                 ▼ (预检通过)
        error                     starting (拉起 Sidecar + 等待 /ready)
                                      │
                        ┌─────────────┴─────────────┐
                        ▼ (超时/启动失败)            ▼ (/ready == 200)
                      error                      running (周期健康探活)
                                                    │
                                      ┌─────────────┴─────────────┐
                                      ▼ (子进程意外退出)            ▼ (用户点击停止/卸载)
                                    error                     stopping (优雅关闭 + 树清理)
                                                                  │
                                                                  ▼
                                                               stopped
```

- 所有启停动作通过单通道串行互斥锁（`opLock`）执行，UI 快速连点不会拉起重复进程。
- 状态快照 `TunnelSnapshot` 包含：`phase`, `engineId`, `pid`, `startedAt`, `uptimeMs`, `publicUrl`, `metricsPort`, `lastLatencyMs`, `lastError`, `preflight`, `binaryInfo`, `downloadProgress`。

### 4.2 三项安全防裸奔预检（`src/host/preflight.ts`）

每次 `start()` 强制执行（同时支持前端独立点击「立即体检」）：
1. **Magpie 本地存活检查**：请求 `GET <originUrl>/v1/models`（默认 `http://127.0.0.1:3425/v1/models`，超时 3s）。若连接被拒，提示先启动本地 Magpie。
2. **Magpie 鉴权防裸奔检查（核心安全门禁）**：向 `GET <originUrl>/v1/models` 发送带代理伪造头（`X-Forwarded-For: 203.0.113.1`, `CF-Connecting-IP: 203.0.113.1`, `Host: <hostname>`）且**不带 Authorization** 的请求：
   - 返回 `HTTP 401` / `403`：✅ 通过（Magpie 已正确识别外部代理流量并强制校验网关密钥）。
   - 返回 `HTTP 200`：❌ **强制阻断启动**（说明可能误设了 `MAGPIE_TRUST_PROXY=1` 或未开启鉴权保护，防止公网裸奔）。
   - 注：支持高级选项 `allowInsecureOrigin: false`（默认关闭，强安全）。
3. **配置与端口冲突检测**：校验 `tunnelId`、`credentialsFile` 文件可读性、`hostname` 格式，并自动寻找可用的本地 metrics 端口（默认 `20241`，冲突时在 `20241–20260` 顺延）。

### 4.3 Host ↔ Client HTTP API 契约（`src/host/routes.ts`）

所有路由挂载于 `/dsh-magpie-tunnel/*`，且所有 `POST` 变更路由均受 DSH `connection.browserAuth.isAuthenticated()` 签名 Cookie 守卫保护：

| 路由 | 方法 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| `/dsh-magpie-tunnel/state` | `GET` | Read | 获取完整运行态快照 `TunnelSnapshot` + 当前脱敏配置 |
| `/dsh-magpie-tunnel/start` | `POST` | GUI Cookie | 执行预检并启动隧道（带并发锁） |
| `/dsh-magpie-tunnel/stop` | `POST` | GUI Cookie | 优雅停止隧道并回收进程树 |
| `/dsh-magpie-tunnel/preflight` | `POST` | GUI Cookie | 独立运行三项安全与环境体检 |
| `/dsh-magpie-tunnel/config` | `GET`/`POST` | Read / GUI Cookie | 读取或校验并原子持久化插件配置 |
| `/dsh-magpie-tunnel/import-local` | `POST` | GUI Cookie | Phase 2：扫描 `~/.cloudflared/config.yml` 自动导入 |
| `/dsh-magpie-tunnel/binary/install` | `POST` | GUI Cookie | Phase 2：触发官方 `cloudflared` 私有目录下载与 SHA-256 校验 |
| `/dsh-magpie-tunnel/binary/cancel` | `POST` | GUI Cookie | Phase 2：取消进行中的二进制下载 |
| `/dsh-magpie-tunnel/logs` | `GET` | Read | 获取脱敏后的环形日志缓冲 |
| `/dsh-magpie-tunnel/purge` | `POST` | GUI Cookie | 停止隧道并清空 `~/.dsh/magpie-tunnel/` 私有数据 |

### 4.4 Agent 只读诊断工具（可选扩展）
注册只读工具 `magpie_tunnel_status`（通过 `ctx.tools.register`），仅允许 Agent 查询隧道当前状态与安全体检结果，**绝不暴露启停写操作给模型**，确保公网暴露权 100% 归属用户本人点击控制。

---

## 5. 分阶段实施计划与验收标准

### Phase 1：MVP 核心架构 + 主引擎 + 完整 UI + 测试体系
- **目标**：搭建符合高星开源项目规范的仓库骨架，跑通从 Host 引擎到 DSH Web GUI 一键启停的全链路，并通过完整的单元测试与假进程集成测试。
- **核心交付物**：
  1. 仓库脚手架（`package.json`、`cordis.patch.yml`、`tsconfig.json`、`scripts/build.mjs`、`scripts/deploy-local.mjs`、`vitest.config.ts`、`LICENSE`、`.gitignore`）
  2. `src/shared/*`：完整类型契约、配置校验、敏感信息脱敏、纯函数状态机
  3. `src/host/*`：`ConfigStore`、`LogBuffer`、`PreflightGuard`、`ProcessReaper`、`CloudflaredSidecarEngine`（含动态 `config.yml` 生成与 `/ready` 探活）、`TunnelManager`、带 `browserAuth` 守卫的 `routes.ts`、Cordis `index.ts`
  4. `src/client/*`：`sidebar.footer.action` 一键开关、`plugins.bundle.config` + `settings.section` 完整面板、手机 `dsh-go` 配置复制卡片、脱敏日志抽屉、中英双语 i18n
  5. `test/*`：全模块单元测试 + `fake-cloudflared.mjs` 集成测试 + 路由安全鉴权测试
- **验收标准**：
  - `npm run typecheck`（`tsc --noEmit`）0 报错
  - `npm run build` 成功产出 `lib/index.js`（ESM）与 `lib/client.js`（DSH ModuleLoader 格式）
  - `npm run test` 所有单元测试与集成测试 100% 通过

### Phase 2：零依赖强化（私有二进制自动托管 + 一键导入向导）
- **目标**：消除对系统预装 `cloudflared` 和手工填写路径的依赖，实现新机器装完插件即用、卸载零残留。
- **核心交付物**：
  1. `src/host/engines/cloudflared/binary-manager.ts`：
     - 支持 3 种二进制策略：`auto`（优先插件私有目录，次选系统已装）、`managed`（仅用私有目录）、`system`（仅用系统 PATH / 自定义路径）；
     - 自动识别平台/架构（`win32-x64` / `darwin-arm64` / `darwin-x64` / `linux-x64` / `linux-arm64`），从 GitHub Releases 官方源流式下载至 `~/.dsh/magpie-tunnel/bin/`；
     - 下载完成后校验文件完整性（支持官方 Release SHA-256 校验与原子重命名，支持取消下载与进度汇报）。
  2. `src/host/local-import.ts`：
     - 一键扫描 `~/.cloudflared/config.yml` 与 `*.json` 凭证文件，自动解析 `tunnel`、`credentials-file`、`protocol`、`ingress[0].hostname`、`ingress[0].service` 并回填到插件配置。
  3. 前端面板接入「一键导入本机配置」按钮、二进制版本状态与「下载/更新私有内核」进度条、「一键清理私有数据」危险区操作。
  4. 补充 Phase 2 专项单测与模拟下载/校验集成测试。
- **验收标准**：
  - 所有 Phase 1 + Phase 2 测试全部通过；
  - 实测本机 `importLocalCloudflared()` 能准确解析 `C:\Users\28051\.cloudflared\config.yml` 并回填 `magpie.ohmyai.de5.net` 与 `87aabbd3-b2bb-4978-a966-a7f91ecd8e64`。

### Phase 3：可选轻量微内核引擎（`LibcfdSidecarEngine` 架构预留与演进路线）
- **目标**：在不破坏现有接口的前提下，为未来切换至 Rust `apersomany/libcfd` ~2 MB 微内核 Sidecar 保留清晰扩展位。
- **本轮交付物**：
  1. `src/host/engines/libcfd/engine.ts`：实现 `TunnelEngine` 接口的清晰预留适配器（当检测到用户指定或放置 `libcfd-sidecar` 可执行文件时即可按统一规范启动；缺失时给出明确提示并可一键回退 `cloudflared` 引擎）。
  2. 在 `DESIGN.md` 与 `README.md` 记录 Phase 3 Rust Sidecar 独立编译与 Windows CI / Magpie SSE 压测验收清单。

---

## 6. 本机联调与发布规范

1. **本地联调脚本**：`node scripts/deploy-local.mjs` 将构建产物同步至 `~/.dsh/profiles/desktop/node_modules/dsh-magpie-tunnel`（不破坏已有其他插件），方便重启/刷新 DSH Web GUI 验证真实界面与启停链路。
2. **Git 规范**：按阶段清晰 commit（`docs:` / `feat(phase1):` / `feat(phase2):` / `test:`），并配置 `origin` 为 `https://github.com/U-first/dsh-magpie-tunnel.git`。
