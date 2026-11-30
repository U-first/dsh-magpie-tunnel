import type { TunnelMode, TunnelPhase } from "../shared/types.js";

export type LocaleKey = "zh" | "en";

export interface CopyDict {
  pluginTitle: string;
  pluginSubtitle: string;
  settingsNav: string;
  sidebarLabel: string;
  phaseLabels: Record<TunnelPhase, string>;
  modeLabels: Record<TunnelMode, string>;
  modeHints: Record<TunnelMode, string>;
  startBtn: string;
  stopBtn: string;
  preflightBtn: string;
  saveBtn: string;
  savingBtn: string;
  savedMsg: string;
  importLocalBtn: string;
  importingBtn: string;
  downloadBinaryBtn: string;
  cancelDownloadBtn: string;
  refreshLogsBtn: string;
  purgeBtn: string;
  purgeConfirm: string;
  sectionStatus: string;
  sectionDomainWizard: string;
  sectionMagpieKey: string;
  sectionConfig: string;
  sectionBinary: string;
  sectionMobile: string;
  sectionPreflight: string;
  sectionLogs: string;
  sectionDanger: string;
  wizardBadgeNewUser: string;
  wizardIntro: string;
  wizardStep1Title: string;
  wizardStep2Title: string;
  wizardStep3Title: string;
  wizardAuthIdle: string;
  wizardAuthAuthorizing: string;
  wizardAuthPlugin: string;
  wizardAuthSystem: string;
  wizardAuthError: string;
  wizardLoginBtn: string;
  wizardReloginBtn: string;
  wizardCancelLoginBtn: string;
  wizardClearAuthBtn: string;
  wizardOpenLoginLink: string;
  wizardLoginUrlHint: string;
  wizardHostnameLabel: string;
  wizardHostnamePlaceholder: string;
  wizardTunnelNameLabel: string;
  wizardTunnelNamePlaceholder: string;
  wizardOverwriteDnsLabel: string;
  wizardProvisionBtn: string;
  wizardProvisioningBtn: string;
  wizardProvisionSuccess: string;
  magpieKeyIntro: string;
  magpieKeyLabel: string;
  magpieKeyPlaceholder: string;
  magpieKeySavedHint: string;
  magpieKeySavedBadge: string;
  magpieKeyUnsetBadge: string;
  magpieKeySaveBtn: string;
  magpieKeyDetectBtn: string;
  magpieKeyDetectingBtn: string;
  magpieKeyClearBtn: string;
  magpieKeySavedOk: string;
  magpieKeyClearedOk: string;
  magpieKeyDetectedOk: string;
  fieldTunnelMode: string;
  fieldTunnelToken: string;
  tokenSavedHint: string;
  tokenPlaceholder: string;
  clearTokenBtn: string;
  fieldHostnameOptional: string;
  fieldAutoInstallBinary: string;
  fieldEngine: string;
  fieldBinaryStrategy: string;
  fieldCustomBinary: string;
  fieldLibcfdBinary: string;
  fieldLibcfdReleaseUrl: string;
  fieldTunnelId: string;
  fieldCredentialsFile: string;
  fieldHostname: string;
  fieldOriginUrl: string;
  fieldProtocol: string;
  fieldMetricsPort: string;
  fieldAutoStart: string;
  fieldAllowInsecure: string;
  mobileBaseUrl: string;
  mobileModelsUrl: string;
  mobileApiKeyLabel: string;
  mobileApiKeyCopyBtn: string;
  mobileApiKeyUnsetHint: string;
  mobileVerifyBtn: string;
  mobileVerifyingBtn: string;
  mobileSecurityHint: string;
  copyBtn: string;
  copiedBtn: string;
  noLogsYet: string;
  binaryFound: string;
  binaryMissing: string;
  binaryAutoProvisionHint: string;
  uptimeLabel: string;
  pidLabel: string;
  latencyLabel: string;
  cookieProtected: string;
}

const ZH: CopyDict = {
  pluginTitle: "Magpie 公网隧道",
  pluginSubtitle:
    "零依赖一键启停 Cloudflare Tunnel：内置三步向导（授权域名、建隧道写 DNS、配置网关密钥），将本机 Magpie / OpenAI 兼容模型接口通过 HTTPS 安全转发至跨网络的任意设备，支持 Cherry Studio、ChatBox、Cursor、LobeChat、Open WebUI 及移动端 dsh-go 等客户端直连。",
  settingsNav: "Magpie 隧道",
  sidebarLabel: "Magpie 隧道",
  phaseLabels: {
    stopped: "已停止",
    installing: "正在安装内核",
    checking: "安全体检中",
    starting: "正在启动",
    running: "运行中",
    stopping: "正在停止",
    error: "异常",
  },
  modeLabels: {
    named: "固定域名 Named 隧道（推荐：插件向导一键绑定 / 本地凭证）",
    token: "Token 托管隧道（Cloudflare Zero Trust Dashboard 远程配置）",
  },
  modeHints: {
    named:
      "固定自有域名推荐：使用上方「三步快速配置向导」即可零命令行完成登录、建隧道与自动 DNS 解析；若本机已有 ~/.cloudflared 也可点击「一键导入」。",
    token:
      "多设备固定域名：在 Cloudflare Zero Trust Dashboard 创建隧道后粘贴 Token 即可在任意新电脑使用固定域名。Token 仅经环境变量传递，绝不出现在命令行或日志中。",
  },
  startBtn: "开启公网隧道",
  stopBtn: "停止隧道",
  preflightBtn: "安全体检",
  saveBtn: "保存配置",
  savingBtn: "保存中…",
  savedMsg: "配置已保存",
  importLocalBtn: "一键导入 ~/.cloudflared",
  importingBtn: "扫描导入中…",
  downloadBinaryBtn: "手动下载官方私有内核",
  cancelDownloadBtn: "取消下载",
  refreshLogsBtn: "刷新日志",
  purgeBtn: "停止并清理所有私有数据",
  purgeConfirm:
    "确认停止隧道并删除 ~/.dsh/magpie-tunnel/ 下的配置、授权证书、隧道凭证与私有内核？此操作不可撤销。",
  sectionStatus: "运行状态与一键控制",
  sectionDomainWizard: "三步快速配置向导（域名绑定 + 网关密钥）",
  sectionMagpieKey: "Magpie 网关 API 密钥",
  sectionConfig: "隧道连接模式与高级配置",
  sectionBinary: "Sidecar 内核管理",
  sectionMobile: "跨设备接入地址与端到端公网验证",
  sectionPreflight: "四项防裸奔安全预检",
  sectionLogs: "实时脱敏日志",
  sectionDanger: "零残留清理（危险区）",
  wizardBadgeNewUser: "无需手动配置 ~/.cloudflared",
  wizardIntro:
    "如果你已经在 Cloudflare 托管了自己的域名但本机没有任何 cloudflared 配置文件，按以下三步即可完成浏览器授权、自动创建专属隧道与 DNS 解析，并配置网关 API 密钥，让跨网络任意设备安全调用本机模型。",
  wizardStep1Title: "步骤 1：浏览器授权 Cloudflare 域名",
  wizardStep2Title: "步骤 2：填写 Cloudflare 托管域名并自动创建隧道 + DNS",
  wizardStep3Title: "步骤 3：添加 Magpie 网关 API 密钥（可选，推荐）",
  wizardAuthIdle: "未授权 Cloudflare 账号",
  wizardAuthAuthorizing: "等待浏览器完成 Cloudflare 授权…",
  wizardAuthPlugin: "已授权（插件独立证书）",
  wizardAuthSystem: "已检测到系统证书 (~/.cloudflared/cert.pem)",
  wizardAuthError: "授权未完成",
  wizardLoginBtn: "浏览器授权 Cloudflare 域名",
  wizardReloginBtn: "重新授权其他域名",
  wizardCancelLoginBtn: "取消授权",
  wizardClearAuthBtn: "清除插件授权",
  wizardOpenLoginLink: "在浏览器打开授权链接",
  wizardLoginUrlHint:
    "若浏览器未自动弹出，请点击或复制下方授权链接，在 Cloudflare 页面选择你的域名并点击 Authorize：",
  wizardHostnameLabel: "Cloudflare 托管的公网域名",
  wizardHostnamePlaceholder: "例如：magpie.yourdomain.com",
  wizardTunnelNameLabel: "隧道名称（可选，留空自动按域名生成）",
  wizardTunnelNamePlaceholder: "留空自动生成 dsh-magpie-...",
  wizardOverwriteDnsLabel:
    "若 Cloudflare DNS 中该域名记录已存在，自动覆盖为新隧道 CNAME（--overwrite-dns）",
  wizardProvisionBtn: "一键创建隧道并绑定域名 DNS",
  wizardProvisioningBtn: "正在创建隧道并写入 DNS…",
  wizardProvisionSuccess:
    "域名与隧道已绑定并写入插件配置！现在直接点击上方「开启公网隧道」即可上线。",
  magpieKeyIntro:
    "配置后可用于第 4 项安全预检、端到端公网连通测试，以及向 Cherry Studio、ChatBox、Cursor、LobeChat、Open WebUI、移动端 dsh-go 等客户端一键复制密钥。密钥仅保存在 ~/.dsh/magpie-tunnel/config.json，GET 接口与日志永不回显明文。",
  magpieKeyLabel: "Magpie 网关 API Key",
  magpieKeyPlaceholder: "粘贴 sk-magpie-key-... 或点击下方「从本机 DSH 自动读取」",
  magpieKeySavedHint: "已安全保存（留空保存将保留原密钥，不会明文回显）",
  magpieKeySavedBadge: "已配置",
  magpieKeyUnsetBadge: "未配置（可选）",
  magpieKeySaveBtn: "保存密钥",
  magpieKeyDetectBtn: "从本机 DSH 自动读取",
  magpieKeyDetectingBtn: "正在检测本机密钥…",
  magpieKeyClearBtn: "清除已存密钥",
  magpieKeySavedOk: "Magpie 网关密钥已保存（已在本地脱敏保护）",
  magpieKeyClearedOk: "已清除保存的 Magpie 网关密钥",
  magpieKeyDetectedOk: "已从本机 DSH 自动读取并保存 Magpie 网关密钥",
  fieldTunnelMode: "隧道运行模式",
  fieldTunnelToken: "Cloudflare Tunnel Token",
  tokenSavedHint: "已安全保存 Token（留空保存将保留原 Token，不会明文回显）",
  tokenPlaceholder: "粘贴 eyJ... 开头的 Cloudflare Tunnel Token",
  clearTokenBtn: "清除已存 Token",
  fieldHostnameOptional: "固定域名显示提示（可选，仅用于生成复制地址）",
  fieldAutoInstallBinary:
    "插件加载或启动时若本机无 cloudflared，后台自动下载官方私有内核（新电脑开箱即用推荐）",
  fieldEngine: "隧道引擎",
  fieldBinaryStrategy: "二进制策略",
  fieldCustomBinary: "自定义 cloudflared 路径（可选）",
  fieldLibcfdBinary: "Phase 3 libcfd-sidecar 路径（可选）",
  fieldLibcfdReleaseUrl: "Phase 3 libcfd GitHub Releases API 地址（可选）",
  fieldTunnelId: "Tunnel UUID / 名称",
  fieldCredentialsFile: "凭证 JSON 文件路径",
  fieldHostname: "公网域名（Hostname）",
  fieldOriginUrl: "本地 Magpie 地址",
  fieldProtocol: "传输协议（推荐 http2）",
  fieldMetricsPort: "本地探活端口",
  fieldAutoStart: "DSH 启动时自动开启隧道（默认关闭以减少公网暴露）",
  fieldAllowInsecure: "危险：允许跳过本地 401 鉴权阻断（仅调试用）",
  mobileBaseUrl: "OpenAI 兼容 API Base URL（Cherry Studio / ChatBox / Cursor / dsh-go 等通用）",
  mobileModelsUrl: "模型列表校验地址",
  mobileApiKeyLabel: "Magpie 网关密钥（按需鉴权复制，页面不展示明文）",
  mobileApiKeyCopyBtn: "复制密钥",
  mobileApiKeyUnsetHint:
    "尚未配置 Magpie 密钥：请在下方快速配置向导的「步骤 3」输入或一键从本机 DSH 自动读取。",
  mobileVerifyBtn: "端到端公网连通验证",
  mobileVerifyingBtn: "正在探测公网地址…",
  mobileSecurityHint:
    "安全保护：页面与 GET 状态接口永不暴露明文密钥；点击「复制密钥」仅通过带签名的 GUI 会话 Cookie 按需写入剪贴板。",
  copyBtn: "复制",
  copiedBtn: "已复制",
  noLogsYet: "暂无运行日志",
  binaryFound: "就绪",
  binaryMissing: "尚未下载本地内核",
  binaryAutoProvisionHint:
    "已开启自动下载：插件安装加载后会自动拉取官方私有内核；若上次下载失败或被取消，点击下方按钮即可重试。",
  uptimeLabel: "已运行",
  pidLabel: "进程 PID",
  latencyLabel: "探活延迟",
  cookieProtected: "GUI 会话 Cookie 写保护已启用",
};

const EN: CopyDict = {
  pluginTitle: "Magpie Public Tunnel",
  pluginSubtitle:
    "Zero-install Cloudflare Tunnel manager with a 3-step setup wizard: securely forward your local Magpie / OpenAI-compatible AI gateway over HTTPS to any device across networks (Cherry Studio, ChatBox, Cursor, LobeChat, Open WebUI, mobile dsh-go, and more).",
  settingsNav: "Magpie Tunnel",
  sidebarLabel: "Magpie Tunnel",
  phaseLabels: {
    stopped: "Stopped",
    installing: "Installing binary",
    checking: "Checking",
    starting: "Starting",
    running: "Running",
    stopping: "Stopping",
    error: "Error",
  },
  modeLabels: {
    named: "Fixed-Domain Named Tunnel (Recommended: In-plugin Wizard / Local JSON)",
    token: "Token Tunnel (Cloudflare Zero Trust Dashboard remote-managed)",
  },
  modeHints: {
    named:
      "Recommended for your own Cloudflare-hosted domain: use the 3-Step Quick Setup Wizard above to authorize, create the tunnel, bind DNS, and save your API key without manual ~/.cloudflared files.",
    token:
      "Best for Dashboard-managed tunnels across PCs: paste your Cloudflare Zero Trust Tunnel Token. Passed solely via TUNNEL_TOKEN env var, never CLI args or logs.",
  },
  startBtn: "Start Tunnel",
  stopBtn: "Stop Tunnel",
  preflightBtn: "Run Preflight",
  saveBtn: "Save Config",
  savingBtn: "Saving…",
  savedMsg: "Configuration saved",
  importLocalBtn: "Import ~/.cloudflared",
  importingBtn: "Importing…",
  downloadBinaryBtn: "Download Managed Binary Now",
  cancelDownloadBtn: "Cancel Download",
  refreshLogsBtn: "Refresh Logs",
  purgeBtn: "Stop & Purge Private Data",
  purgeConfirm:
    "Stop the tunnel and delete all configuration, auth certs, tunnel credentials, and managed binaries under ~/.dsh/magpie-tunnel/?",
  sectionStatus: "Status & One-Click Control",
  sectionDomainWizard: "3-Step Quick Setup Wizard (Domain + DNS + API Key)",
  sectionMagpieKey: "Magpie Gateway API Key",
  sectionConfig: "Tunnel Mode & Advanced Configuration",
  sectionBinary: "Sidecar Engine Binary",
  sectionMobile: "Cross-Device API Endpoint & Live Verification",
  sectionPreflight: "4-Gate Security Preflight",
  sectionLogs: "Redacted Runtime Logs",
  sectionDanger: "Zero-Residue Cleanup",
  wizardBadgeNewUser: "Zero manual files",
  wizardIntro:
    "Already have a domain on Cloudflare DNS without any local cloudflared files? Complete these 3 steps to authorize in your browser, auto-create the Named Tunnel + DNS record, and store your Magpie Gateway API Key for any remote client.",
  wizardStep1Title: "Step 1: Authorize Your Cloudflare Domain in Browser",
  wizardStep2Title: "Step 2: Enter Cloudflare-Hosted Hostname & Provision Tunnel + DNS",
  wizardStep3Title: "Step 3: Add Magpie Gateway API Key (Optional, Recommended)",
  wizardAuthIdle: "Not authorized yet",
  wizardAuthAuthorizing: "Waiting for browser authorization…",
  wizardAuthPlugin: "Authorized (plugin-isolated cert)",
  wizardAuthSystem: "Detected system cert (~/.cloudflared/cert.pem)",
  wizardAuthError: "Authorization incomplete",
  wizardLoginBtn: "Authorize Cloudflare Domain",
  wizardReloginBtn: "Re-authorize Domain",
  wizardCancelLoginBtn: "Cancel Login",
  wizardClearAuthBtn: "Clear Plugin Auth",
  wizardOpenLoginLink: "Open Authorization Link",
  wizardLoginUrlHint:
    "If your browser did not open automatically, click or copy this link and select your domain on Cloudflare:",
  wizardHostnameLabel: "Cloudflare-Hosted Hostname",
  wizardHostnamePlaceholder: "e.g. magpie.yourdomain.com",
  wizardTunnelNameLabel: "Tunnel Name (optional, auto-generated if blank)",
  wizardTunnelNamePlaceholder: "Auto: dsh-magpie-...",
  wizardOverwriteDnsLabel:
    "Overwrite existing Cloudflare DNS record for this hostname (--overwrite-dns)",
  wizardProvisionBtn: "Create Tunnel & Bind Domain DNS",
  wizardProvisioningBtn: "Creating Tunnel & Routing DNS…",
  wizardProvisionSuccess:
    "Domain bound and saved to plugin config! Click Start Tunnel above to go live.",
  magpieKeyIntro:
    "Used for Gate 4 authenticated preflight checks, live public E2E verification, and one-click clipboard copy into Cherry Studio, ChatBox, Cursor, LobeChat, Open WebUI, mobile dsh-go, or any OpenAI-compatible client. Stored locally in ~/.dsh/magpie-tunnel/config.json and never returned in GET APIs or logs.",
  magpieKeyLabel: "Magpie Gateway API Key",
  magpieKeyPlaceholder: "Paste sk-magpie-key-... or click Auto-Detect from DSH",
  magpieKeySavedHint: "Key stored securely (leave blank when saving to keep current key)",
  magpieKeySavedBadge: "Configured",
  magpieKeyUnsetBadge: "Not Set (Optional)",
  magpieKeySaveBtn: "Save Key",
  magpieKeyDetectBtn: "Auto-Detect from Local DSH",
  magpieKeyDetectingBtn: "Detecting local key…",
  magpieKeyClearBtn: "Clear Stored Key",
  magpieKeySavedOk: "Magpie gateway API key saved securely",
  magpieKeyClearedOk: "Stored Magpie gateway API key cleared",
  magpieKeyDetectedOk: "Auto-detected and saved Magpie gateway API key from local DSH",
  fieldTunnelMode: "Tunnel Mode",
  fieldTunnelToken: "Cloudflare Tunnel Token",
  tokenSavedHint: "Token stored securely (leave blank when saving to keep current token)",
  tokenPlaceholder: "Paste Cloudflare Tunnel Token (eyJ...)",
  clearTokenBtn: "Clear Stored Token",
  fieldHostnameOptional: "Fixed Hostname Display Hint (optional, for copy card)",
  fieldAutoInstallBinary:
    "Auto-download private cloudflared binary in background on plugin load when missing (recommended)",
  fieldEngine: "Tunnel Engine",
  fieldBinaryStrategy: "Binary Strategy",
  fieldCustomBinary: "Custom cloudflared Path (optional)",
  fieldLibcfdBinary: "Phase 3 libcfd-sidecar Path (optional)",
  fieldLibcfdReleaseUrl: "Phase 3 libcfd GitHub Releases API URL (optional)",
  fieldTunnelId: "Tunnel UUID / Name",
  fieldCredentialsFile: "Credentials JSON Path",
  fieldHostname: "Public Hostname",
  fieldOriginUrl: "Local Magpie Origin URL",
  fieldProtocol: "Transport Protocol (http2 recommended)",
  fieldMetricsPort: "Local Metrics Port",
  fieldAutoStart: "Auto-start tunnel on DSH boot (off by default for safety)",
  fieldAllowInsecure: "Danger: bypass local 401 auth guard (debug only)",
  mobileBaseUrl: "OpenAI-Compatible API Base URL (Cherry Studio, ChatBox, Cursor, dsh-go, etc.)",
  mobileModelsUrl: "Models Probe URL",
  mobileApiKeyLabel: "Magpie Gateway API Key (cookie-authenticated on-demand copy)",
  mobileApiKeyCopyBtn: "Copy Key",
  mobileApiKeyUnsetHint:
    "No Magpie API key configured yet — enter or auto-detect it in Step 3 of the Setup Wizard below.",
  mobileVerifyBtn: "Verify Public Endpoint E2E",
  mobileVerifyingBtn: "Probing public endpoint…",
  mobileSecurityHint:
    "Security note: plaintext keys are never shown in DOM or GET /state; Copy Key uses a signed GUI session POST to copy directly to your clipboard.",
  copyBtn: "Copy",
  copiedBtn: "Copied",
  noLogsYet: "No runtime logs yet",
  binaryFound: "Ready",
  binaryMissing: "Local binary not installed yet",
  binaryAutoProvisionHint:
    "Auto-install is enabled: the plugin fetches the official private binary automatically on load; click below to retry if cancelled or offline.",
  uptimeLabel: "Uptime",
  pidLabel: "PID",
  latencyLabel: "Probe",
  cookieProtected: "GUI Cookie write guard active",
};

interface LocaleServiceLike {
  getLocale?: () => string;
  current?: string;
}

export function detectLocale(ctx?: { get?: (name: string) => unknown }): LocaleKey {
  try {
    const svc = ctx?.get?.("locale") as LocaleServiceLike | undefined;
    const raw =
      (typeof svc?.getLocale === "function" ? svc.getLocale() : svc?.current) ??
      (typeof navigator !== "undefined" ? navigator.language : "zh");
    return /^en/i.test(String(raw || "")) ? "en" : "zh";
  } catch {
    return "zh";
  }
}

export function getCopy(locale: LocaleKey): CopyDict {
  return locale === "en" ? EN : ZH;
}

export function formatUptime(ms: number): string {
  if (!ms || ms <= 0) return "0s";
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}
