<h1 align="center">dsh-magpie-tunnel</h1>

<p align="center">
  <strong>将本地 Magpie / OpenAI 兼容模型接口，通过 Cloudflare Tunnel 安全转发到跨网络的任意设备。</strong>
</p>

<p align="center">
  <a href="https://github.com/U-first/dsh-magpie-tunnel/actions/workflows/ci.yml"><img src="https://github.com/U-first/dsh-magpie-tunnel/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/U-first/dsh-magpie-tunnel/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-0F172A" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-339933" alt="Node >= 22">
  <img src="https://img.shields.io/badge/DSH-Plugin-2563EB" alt="DeepSeek Harness Plugin">
</p>

<p align="center">
  简体中文 · <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="#它能做什么">它能做什么</a> ·
  <a href="#支持哪些设备与客户端">支持客户端</a> ·
  <a href="#3-分钟快速开始">快速开始</a> ·
  <a href="#工作原理">工作原理</a> ·
  <a href="#安全与零残留设计">安全与清理</a> ·
  <a href="#常见问题">常见问题</a> ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

---

> **一句话说明**：在 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 中安装本插件后，只需在界面里完成 **3 步配置**，即可把本机运行的 Magpie 网关（或任意本地 OpenAI 兼容服务）加密发布为固定 HTTPS 公网地址，供你在**任何网络下的电脑、平板、手机或主流 AI 客户端**直接调用——无需公网 IP、无需端口映射、无需手写命令行配置。

---

## 它能做什么

- **开箱自动安装内核**：插件安装加载后，自动将官方 `cloudflared` 私有二进制下载到 `~/.dsh/magpie-tunnel/bin/` 并做 SHA-256 校验，不污染系统 `PATH` 或 `~/.cloudflared/`。
- **界面内 3 步零文件向导**：新电脑无需手动配置 `~/.cloudflared`，在插件面板中即可完成：
  1. 浏览器授权 Cloudflare 域名（独立证书目录隔离）
  2. 填写域名，一键自动创建 Named Tunnel 并绑定 Cloudflare DNS CNAME
  3. 写入或一键从本机 DSH 自动读取 Magpie 网关 API 密钥
- **跨设备一键接入与公网验证**：隧道启动后直接提供 `https://你的域名/v1` 复制卡片、按需鉴权复制 API Key 以及端到端公网连通验证。
- **默认四道防裸奔安全预检**：启动前强制检测配置完整性、本机网关可达性、**无鉴权请求是否返回 `401/403`**（防止接口裸奔），以及已保存密钥是否有效。
- **真正的一键插拔与零残留**：侧边栏一键启停；卸载或禁用插件自动回收子进程树；危险区一键彻底清除 `~/.dsh/magpie-tunnel/` 全部私有数据。

---

## 支持哪些设备与客户端

只要你的目标设备能访问互联网，且软件支持标准的 **OpenAI 兼容接口（Base URL + API Key）**，都可以直接接入：

| 设备 / 场景 | 主流客户端示例 | 填入方式 |
| --- | --- | --- |
| **桌面端 AI 聊天软件** | **Cherry Studio**、**ChatBox**、**AnythingLLM** | Base URL 填 `https://你的域名/v1`，API Key 填 Magpie 密钥 |
| **AI 编程 IDE / 插件** | **Cursor**、**Cline**、**Continue**、**Roo Code** | 在 Custom OpenAI Base URL 中填入 `https://你的域名/v1` |
| **Web / 自部署前端** | **Open WebUI**、**LobeChat**、**NextChat** | 添加 OpenAI Compatible Provider，填公网地址与密钥 |
| **手机 / 平板移动端** | **dsh-go**、**ChatBox Mobile** 等移动端客户端 | 在手机上直接复制插件面板生成的 Base URL 与 API Key |
| **自动化脚本与 SDK** | `openai` Python / Node.js SDK、`curl` | 设置 `base_url="https://你的域名/v1"` 与 `api_key` |

> **提示**：插件默认转发至本机 DSH Magpie 网关（`http://127.0.0.1:3425`）。你也可以在「高级配置」中将「本地 Magpie 地址」改为任意带鉴权的本地 OpenAI 兼容服务（如本地代理、中转网关、LiteLLM、New API 等），即可跨网转发该服务下的所有模型。

---

## 3 分钟快速开始

### 第 1 步：安装插件

#### 方式 A：DSH Desktop 图形界面安装（推荐）

1. 打开 DeepSeek Harness，进入 **插件（Plugins） → 添加插件（Add plugin）**。
2. 输入 `github:U-first/dsh-magpie-tunnel`（若已上架插件市场或 npm，可直接搜索/输入 `dsh-magpie-tunnel`）。
3. 点击 **安装** 并 **启用**。插件加载后会自动在后台下载官方私有 `cloudflared` 内核。

#### 方式 B：命令行安装（DSH Web / CLI）

```bash
dsh plugin --profile web add github:U-first/dsh-magpie-tunnel
```

<details>
<summary>开发者本地源码链接安装</summary>

```bash
git clone https://github.com/U-first/dsh-magpie-tunnel.git
cd dsh-magpie-tunnel
npm install
npm run check
# 在 DSH 中以本地路径方式安装（例如 link:D:/dsh-magpie-tunnel）
```

</details>

---

### 第 2 步：在插件面板中完成 3 步向导配置

打开 **设置 → Magpie 隧道**（或 **插件 → dsh-magpie-tunnel**），按卡片顺序操作：

1. **步骤 1：浏览器授权 Cloudflare 域名**
   点击 **「浏览器授权 Cloudflare 域名」**，在弹出的 Cloudflare 页面选择你托管在 Cloudflare 的域名并点击 **Authorize**。授权证书会隔离保存在插件私有目录中。
2. **步骤 2：填写域名并自动创建隧道 + DNS**
   输入你想使用的二级域名（例如 `magpie.yourdomain.com`），点击 **「一键创建隧道并绑定域名 DNS」**。插件会自动创建隧道、保存凭证并添加 DNS CNAME 记录。
3. **步骤 3：添加 Magpie 网关 API 密钥（可选，推荐）**
   点击 **「从本机 DSH 自动读取」**（或手动粘贴 `sk-magpie-key-...` 并保存）。配置后即可开启第 4 项鉴权校验、端到端公网验证，并在接入卡片里一键复制密钥。

> **已有 `~/.cloudflared` 配置，或使用 Cloudflare Zero Trust Token？**
> - 旧电脑已有本地 `~/.cloudflared/config.yml`：直接点击顶部 **「一键导入 ~/.cloudflared」** 即可。
> - 使用 Cloudflare Dashboard 托管隧道：在「隧道连接模式与高级配置」切换到 **Token 模式**，粘贴 `eyJ...` Token 并保存。

---

### 第 3 步：一键启动并在其他设备接入

1. 点击顶部 **「开启公网隧道」**（或点击左侧边栏底部的 **「Magpie 隧道」** 快捷开关）。
2. 状态变为 **运行中** 后，在 **「跨设备接入地址与端到端公网验证」** 卡片中：
   - 点击 **「端到端公网连通验证」**，确认无鉴权拦截（401）与带密钥访问（200 OK）全部通过。
   - 复制 **OpenAI 兼容 API Base URL**（`https://你的域名/v1`）与 **Magpie 网关密钥**。
3. 将地址和密钥粘贴到你的 **Cherry Studio / ChatBox / Cursor / LobeChat / Open WebUI / 移动端 dsh-go** 中即可跨网使用！

---

## 工作原理

```mermaid
flowchart LR
  Clients["跨网设备与客户端<br/>Cherry Studio / ChatBox / Cursor /<br/>Open WebUI / LobeChat / dsh-go"]
  CF["Cloudflare Edge<br/>HTTPS + 固定域名"]
  Sidecar["插件私有 cloudflared<br/>~/.dsh/magpie-tunnel/bin/"]
  Origin["本地 Magpie / OpenAI 网关<br/>http://127.0.0.1:3425"]

  Clients -->|"HTTPS (Bearer API Key)"| CF
  CF -->|"加密出站隧道 (HTTP/2)"| Sidecar
  Sidecar -->|"本机回环转发"| Origin
```

- 插件仅在需要时启动受管的本地 `cloudflared` 子进程，与 Cloudflare Edge 建立加密出站连接，**无需路由器开放任何入站端口**。
- 所有配置、授权证书、隧道凭证与内核二进制均收敛在 `~/.dsh/magpie-tunnel/` 单一目录中。

---

## 安全与零残留设计

### 为什么安全？

- **四道防裸奔安全预检（Preflight Guard）**：
  1. `config_valid`：校验域名、凭证/Token、本地回环地址格式。
  2. `origin_reachable`：确认本地服务已就绪响应。
  3. `origin_auth_enforced`：模拟外网代理请求（不带密钥），**强制要求本机返回 `401`/`403`**，否则拒绝开启公网隧道。
  4. `origin_auth_valid`：若在步骤 3 配置了密钥，自动验证带密钥调用 `/v1/models` 返回 `200 OK`。
- **GUI Cookie 写保护**：所有会改变状态或读取密钥的 `POST` 路由（`/start`、`/stop`、`/config`、`/magpie-key/reveal`、`/purge` 等）均强制校验 DSH `connection.browserAuth` 会话 Cookie，阻止浏览器中其他网页跨站调用。
- **密钥与日志全链路脱敏**：`magpieApiKey` 与 `tunnelToken` 绝不出现在 `GET` 接口、前端 DOM 明文、CLI 命令行参数或运行日志中；`TUNNEL_TOKEN` 仅通过环境变量传递。
- **Agent 只读边界**：向 DSH Agent 暴露的工具 `magpie_tunnel_status` 严格只读，无法擅自开启/关闭公网隧道或读取明文密钥。

### 零残留卸载与清理

1. 在插件设置页底部的 **「零残留清理（危险区）」** 点击 **「停止并清理所有私有数据」**，一键停止进程并删除 `~/.dsh/magpie-tunnel/` 下的全部配置、证书、凭证与私有内核。
2. 在 DSH 的 **插件** 页面中停用或卸载 `dsh-magpie-tunnel` 即可。

---

## 常见问题

<details>
<summary><b>为什么步骤 3 的「Magpie 网关密钥」标注为可选？</b></summary>

隧道本身只负责安全转发网络流量，不依赖密钥也能启动。但配置密钥后你可以获得三大便利：① 启动前自动验证密钥真有效；② 一键端到端公网连通测试；③ 在接入卡片里按需鉴权一键复制密钥给其他客户端。

</details>

<details>
<summary><b>为什么不提供免域名的 Quick Tunnel（trycloudflare.com）？</b></summary>

Cloudflare 官方将 Quick Tunnel 仅定位为临时测试用途，不仅每次重启都会变地址，而且经常触发 `HTTP 429` 匿名限流导致连接失败。固定自有域名（Named / Token 模式）稳定、不限流且无需在各客户端反复修改地址。

</details>

<details>
<summary><b>除了 Magpie，还能转发其他本地模型服务吗？</b></summary>

可以。只要你的本地服务提供 OpenAI 兼容 HTTP 接口并且**开启了 API Key 鉴权**（无密钥访问返回 `401` 或 `403`），在「高级配置 → 本地 Magpie 地址」中填入对应本地地址（例如 `http://127.0.0.1:8080`）即可安全转发。

</details>

<details>
<summary><b>插件目录结构与开发命令</b></summary>

```text
dsh-magpie-tunnel/
├── cordis.patch.yml          # DSH bundle 挂载清单
├── package.json              # 插件元数据与构建脚本
├── src/
│   ├── shared/               # 纯 TS 契约层（状态机、校验、脱敏）
│   ├── host/                 # Cordis 宿主层（向导、预检、进程管理、Cookie 鉴权路由）
│   └── client/               # DSH Web GUI（侧边栏开关、三步向导、接入卡片、日志）
├── test/                     # Vitest 单元测试与集成测试
└── scripts/                  # esbuild 打包脚本
```

常用开发命令：

```bash
npm run typecheck   # TypeScript 类型检查
npm run build       # 构建 lib/index.js 与 lib/client.js
npm run test        # 运行全部单元测试与集成测试
npm run check       # 一次性执行 typecheck + build + test
```

更多架构细节见 [DESIGN.md](DESIGN.md)。

</details>

---

## 许可证

[MIT](LICENSE)
