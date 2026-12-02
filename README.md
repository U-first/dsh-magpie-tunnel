<h1 align="center">dsh-magpie-tunnel</h1>

<p align="center">
  <strong>零二进制双引擎 Cloudflare Tunnel 插件：将本地 Magpie / OpenAI 兼容模型接口安全转发到跨网络的任意设备。</strong>
</p>

<p align="center">
  <a href="https://github.com/U-first/dsh-magpie-tunnel/actions/workflows/ci.yml"><img src="https://github.com/U-first/dsh-magpie-tunnel/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/U-first/dsh-magpie-tunnel/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-0F172A" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-339933" alt="Node >= 22">
  <img src="https://img.shields.io/badge/runtime%20deps-0-16A34A" alt="Zero Runtime Dependencies">
  <img src="https://img.shields.io/badge/DSH-Plugin%20v1.0-2563EB" alt="DeepSeek Harness Plugin v1.0">
</p>

<p align="center">
  简体中文 · <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="#双引擎架构与核心亮点">核心亮点</a> ·
  <a href="#支持哪些设备与客户端">支持客户端</a> ·
  <a href="#3-分钟快速开始">快速开始</a> ·
  <a href="#工作原理">工作原理</a> ·
  <a href="#安全与零残留设计">安全与清理</a> ·
  <a href="#常见问题">常见问题</a> ·
  <a href="docs/PROTOCOL.md">协议规范</a> ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

---

> **一句话说明**：在 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 中安装本插件后，**无需下载 53 MB 外部二进制、无需装 `wrangler`、无需自有域名也可开箱使用**——插件内置纯 Node 22 的 **零二进制 Cloudflare Worker WS 引擎**（仅内嵌 **≈16 KiB** 边缘脚本，适配 Cloudflare Free 套餐）与经典的 **官方 `cloudflared` 引擎**，只需在界面完成 **4 步引导配置**，即可把本机 Magpie 网关（或任意带鉴权的本地 OpenAI 兼容服务）发布为固定 HTTPS 公网地址，供**任何网络下的电脑、平板、手机与主流 AI 客户端**直接调用。

---

## 双引擎架构与核心亮点

| 维度 | 零二进制 Worker WS 引擎（v1.0 默认推荐） | 经典 `cloudflared` Sidecar 引擎（可选切换） |
| --- | --- | --- |
| **外部二进制体积** | **0 MB**（内置于 DSH Host，边缘脚本仅 `≈16 KiB`） | ~53 MB（按需自动下载至插件私有目录，SHA-256 校验） |
| **本地进程 / 内存** | 进程内运行（无额外子进程，内存增量极低） | 独立托管子进程（约 35–65 MB RAM，支持故障隔离） |
| **域名要求** | 支持**免费 `*.workers.dev`** 或 **自有 Cloudflare 域名** | 需自有 Cloudflare 托管域名或 Zero Trust Token |
| **配置方式** | 粘贴一次 Cloudflare API Token → **一键 REST API 自动部署** | 浏览器 OAuth 授权 → 一键建隧道 + 绑定 DNS / 导入本地配置 |
| **流式 SSE & 取消生成** | 原生 6 帧二进制复用（`dmt.v1`）+ 滑动窗口背压 + 取消即时熔断 | 官方 `cloudflared` HTTP/2 通道 |
| **费用** | **Cloudflare Free 套餐免费额度**（SQLite Durable Objects + 休眠零唤醒心跳） | Cloudflare Tunnel 免费 |

### 为什么选它？

- **真正零外部运行时依赖**：`package.json` 的 `dependencies` 为空，全仓纯 TypeScript 编写，Host / Client / Edge 三端共享同一份零依赖协议契约（[docs/PROTOCOL.md](docs/PROTOCOL.md)）。
- **新手友好的引导式配置体验**：
  - 顶部 4 步进度条清晰指引；未完成必要配置前「开启隧道」按钮自动禁用，悬停提示具体缺失步骤；低频技术参数默认折叠在「高级设置」抽屉中。
  - **步骤 1**：粘贴一次 Cloudflare API Token 检测账号、可用域名与已绑定域名（Token 仅驻留内存，关闭再重开设置页进度不丢，部署后自动清空，**绝不落盘**）。
  - **步骤 2**：自动避开旧 DNS 冲突、推荐可直接复用的域名；点击 **「一键部署边缘 Worker 并自动配置」** 自动上传 ≈16 KiB 脚本、创建 Hibernatable Durable Object、注入随机 256-bit `TUNNEL_SECRET`、绑定自有域名或免费 `*.workers.dev`（首次缺子域自动注册）并通过 DoH 直连验证 `/_dmt/health`。
  - **步骤 3**：一键从本机 DSH 自动读取或粘贴 **Magpie 网关 API 密钥**（可选；不填时隧道仍会原样透传手机端携带的 `Authorization: Bearer`，且启动预检依然强制防裸奔）。
- **代理 / Clash TUN 环境零坑直连**：内置 DoH（`1.1.1.1`）+ 直连 IP SNI 探测与 WebSocket 回退，彻底避免刚绑定新自定义域名时被本地 TUN/Fake-IP 负缓存导致握手失败；Cloudflare API 请求支持系统代理 + 短连接自动重试。
- **跨设备扫码即连 & 四道防裸奔预检**：内置零依赖 SVG 二维码与一键复制 Base URL / 密钥；每次启动强制校验本地服务存活与**无密钥代理请求必须返回 `401/403`**。
- **真正的一键插拔与零残留**：侧边栏一键启停；卸载或停用自动断开连接并回收所有资源；危险区一键清空 `~/.dsh/magpie-tunnel/` 全部私有数据。

---

## 支持哪些设备与客户端

只要目标设备能联网，且软件支持标准 **OpenAI 兼容接口（Base URL + API Key）**，都可以直接接入：

| 设备 / 场景 | 主流客户端示例 | 填入方式 |
| --- | --- | --- |
| **桌面端 AI 聊天软件** | **Cherry Studio**、**ChatBox**、**AnythingLLM** | Base URL 填 `https://你的地址/v1`，API Key 填 Magpie 密钥 |
| **AI 编程 IDE / 插件** | **Cursor**、**Cline**、**Continue**、**Roo Code** | 在 Custom OpenAI Base URL 中填入 `https://你的地址/v1` |
| **Web / 自部署前端** | **Open WebUI**、**LobeChat**、**NextChat** | 添加 OpenAI Compatible Provider，填公网地址与密钥 |
| **手机 / 平板移动端** | **dsh-go**、**ChatBox Mobile** 等移动端客户端 | 直接复制插件面板的 Base URL 与按需鉴权复制的 API Key |
| **自动化脚本与 SDK** | `openai` Python / Node.js SDK、`curl` | 设置 `base_url="https://你的地址/v1"` 与 `api_key` |

> **提示**：默认转发至本机 DSH Magpie 网关（`http://127.0.0.1:3425`）。你也可以在「高级配置」中修改「本地 Magpie 地址」为任意**带鉴权的本地 OpenAI 兼容服务**（如 LiteLLM、New API、本地代理网关等）。

---

## 3 分钟快速开始

### 第 1 步：安装插件

#### 方式 A：DSH Desktop 图形界面（推荐）

1. 打开 DeepSeek Harness，进入 **插件（Plugins） → 添加插件（Add plugin）**。
2. 输入 `github:U-first/dsh-magpie-tunnel`（或从插件市场搜索 `dsh-magpie-tunnel`）。
3. 点击 **安装** 并 **启用**。v1.0 默认启用 **零二进制 `worker-ws` 引擎**，安装即就绪，**不会下载任何 50+ MB 外部可执行文件**。

#### 方式 B：命令行安装（DSH Web / CLI）

```bash
dsh plugin --profile web add github:U-first/dsh-magpie-tunnel
```

---

### 第 2 步：在插件面板中完成 4 步向导

打开 **设置 → Magpie 隧道**（或 **插件 → dsh-magpie-tunnel**），默认位于 **「零二进制 Worker（推荐）」** 页签：

1. **步骤 1：验证 Cloudflare API Token**
   点击界面中的快捷链接前往 Cloudflare 创建自定义 API Token（权限：`Account → Workers Scripts: Edit`、`Account → Account Settings: Read`；若需绑自有域名额外勾选 `Zone → Zone: Read`、`Zone → Workers Routes: Edit`），粘贴后点击 **「检测账号与域名」**。
   > Token 仅用于本次 REST API 部署，**绝不写入磁盘或日志**，部署成功后前端立即清空。
2. **步骤 2：一键部署边缘 Worker**
   - 有 Cloudflare 托管域名：填入二级域名（如 `magpie.yourdomain.com`），插件自动绑定 Custom Domain + HTTPS 证书。
   - **没有域名**：留空即可，自动分配免费的 `https://dsh-magpie-tunnel.<你的子域>.workers.dev`。
   - 点击 **「一键部署边缘 Worker 并自动配置」**，等待几秒自动完成上传、密钥注入、路由绑定与健康检查。
3. **步骤 3：添加 Magpie 网关 API 密钥（可选，推荐）**
   点击 **「从本机 DSH 自动读取」**（或手动粘贴 `sk-magpie-key-...` 并保存）。

> **偏好经典 `cloudflared` 引擎？**
> 在同一张向导卡片中切换到 **「经典 cloudflared」** 页签即可使用浏览器 OAuth 建隧道 + DNS 绑定，或点击顶部 **「一键导入 ~/.cloudflared」** 复用旧机器配置；已有 v0.1–v0.3 旧配置的用户升级到 v1.0 会自动保留 `cloudflared` 配置，零破坏性变更。

---

### 第 3 步：一键启动并在其他设备接入

1. 点击顶部 **「开启公网隧道」**（或左侧边栏底部 **「Magpie 隧道」** 快捷开关）。
2. 状态变为 **运行中** 后，在 **「跨设备接入地址与端到端公网验证」** 卡片中点击 **「端到端公网连通验证」**，确认无鉴权拦截（`401`）与带密钥访问（`200 OK`）全部通过。
3. 复制 `https://你的地址/v1` 与密钥，粘贴到任意客户端即可跨网使用！

---

## 工作原理

```mermaid
flowchart LR
  Clients["跨网设备与客户端<br/>Cherry Studio / ChatBox / Cursor /<br/>Open WebUI / LobeChat / dsh-go"]
  Edge["Cloudflare Worker +<br/>Hibernatable Durable Object<br/>(≈16 KiB ESM, dmt.v1 协议)"]
  Host["DSH Host 内置 worker-ws 引擎<br/>(零外部二进制, 滑动窗口背压)"]
  Origin["本地 Magpie / OpenAI 网关<br/>http://127.0.0.1:3425"]

  Clients -->|"HTTPS (Bearer API Key)"| Edge
  Edge <-->|"WSS + 6 帧二进制流复用<br/>(dmt:ping/pong 休眠零唤醒)"| Host
  Host -->|"本机回环流式转发"| Origin
```

- **单条加密出站 WSS 长连接**：无需路由器开放入站端口，内置指数退避自动重连。
- **为 AI 场景深度优化**：
  - 默认 `300s` 首包响应超时，完整兼容深度推理/长思考模型；
  - 逐块 `64 KiB` 分片 + 滑动窗口背压（`256 KiB → 4 MiB` 自适应），长对话与大图附件不爆内存；
  - 客户端点击「停止生成」瞬间触发 `RESET("client_aborted")`，本地立即 `req.destroy()` 释放本机算力与 Token。
- 详细帧格式与状态机见 [docs/PROTOCOL.md](docs/PROTOCOL.md)，整体架构见 [DESIGN.md](DESIGN.md)。

---

## 安全与零残留设计

- **四道防裸奔安全预检（Preflight Guard）**：
  1. `origin_alive`：确认本地回环服务在线。
  2. `origin_auth_guard`：模拟外网代理请求（不带密钥），**强制要求返回 `401/403`**，否则拒绝开启隧道。
  3. `origin_auth_valid`：若步骤 3 配置了密钥，验证带密钥访问 `/v1/models` 返回 `200 OK`。
  4. `config_and_port`：校验当前引擎配置完整性（`worker-ws` 零端口占用；`cloudflared` 自动规避端口冲突）。
- **边缘敏感路径阻断**：Edge Worker 层直接拦截 `/.env`、`/.git`、`..`、`node_modules` 返回 `403`（放行 `/.well-known`）。
- **GUI Cookie 写保护**：所有变更状态、部署 Worker 或读取密钥的 `POST` 路由均强制校验 DSH `connection.browserAuth` 会话 Cookie。
- **密钥全链路隔离与脱敏**：部署 API Token 绝不落盘；`workerSecret`、`tunnelToken`、`magpieApiKey` 绝不出现在 `GET` 响应、前端明文 DOM 或日志中；控制面鉴权采用常量时间字符串比较。
- **Agent 只读边界**：向 DSH Agent 暴露的 `magpie_tunnel_status` 工具严格只读，无法擅自启停公网隧道或读取密钥。
- **零残留清理**：在插件设置页底部的 **「零残留清理（危险区）」** 点击 **「停止并清理所有私有数据」** 即可一键抹除 `~/.dsh/magpie-tunnel/` 全部本地数据。

---

## 常见问题

<details>
<summary><b>为什么 v1.0 默认换成零二进制 <code>worker-ws</code>，同时保留 <code>cloudflared</code>？</b></summary>

`worker-ws` 彻底消除了 53 MB 二进制下载和常驻子进程内存，且无自有域名也能直接用免费 `*.workers.dev`；而 `cloudflared` 适合已经习惯 Cloudflare Zero Trust / 已有 `~/.cloudflared/config.yml` 或需要超大文件高吞吐的用户。双引擎共用统一 `TunnelEngine` 接口，可在设置页一键切换。

</details>

<details>
<summary><b>Cloudflare 免费套餐够个人日常用吗？</b></summary>

足够。Cloudflare Workers 免费版每天提供 `100,000` 次请求，且本插件的 Durable Object 使用 Cloudflare **SQLite-backed Hibernatable WebSocket** 与运行时级 `setWebSocketAutoResponse("dmt:ping", "dmt:pong")`——空闲保活完全不唤醒 DO，不消耗计算时长配额。

</details>

<details>
<summary><b>仓库结构与开发测试命令</b></summary>

```text
dsh-magpie-tunnel/
├── cordis.patch.yml                # DSH bundle 挂载清单
├── package.json                    # 零运行时依赖插件元数据
├── docs/
│   └── PROTOCOL.md                 # dmt.v1 二进制协议与流控规范
├── src/
│   ├── protocol/                   # Host & Edge 共享：6 帧编解码 + 滑动窗口流控
│   ├── edge/                       # Cloudflare Worker + Hibernatable DO 源码与内嵌导出
│   ├── shared/                     # 纯 TS 契约层（类型、校验、状态机、脱敏）
│   ├── host/                       # Cordis 宿主层（双引擎、一键部署器、预检、Cookie 路由）
│   └── client/                     # DSH Web GUI（侧边栏开关、双模式向导、接入卡片、日志）
├── test/
│   ├── protocol/                   # 帧编解码 & 滑动窗口背压单测
│   ├── unit/                       # 配置/校验/脱敏/预检/部署器/向导单测
│   └── integration/                # 真实端到端 SSE/中止/1.5MiB 回环、路由鉴权、生命周期测试
└── scripts/
    └── build.mjs                   # esbuild 三产物构建（edge-worker / host / client）
```

```bash
npm install
npm run check   # 依次执行 tsc --noEmit + esbuild 构建 + 全部 Vitest 单元测试与集成测试
```

</details>

---

## 许可证

[MIT](LICENSE)
