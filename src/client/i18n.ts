import type { TunnelMode, TunnelPhase, TunnelSnapshot } from "../shared/types.js";

export type LocaleKey = "zh" | "en";

export interface CopyDict {
  pluginTitle: string;
  pluginSubtitle: string;
  settingsNav: string;
  sidebarLabel: string;
  sidebarStartFailed: string;
  sidebarStopFailed: string;
  sidebarActionFailed: string;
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
  sectionWizardDoneSummary: string;
  sectionAdvancedDrawer: string;
  sectionAdvancedSubhint: string;
  sectionMagpieKey: string;
  sectionConfig: string;
  sectionBinary: string;
  sectionMobile: string;
  sectionPreflight: string;
  sectionLogs: string;
  sectionDanger: string;
  stepperStep1: string;
  stepperStep2: string;
  stepperStep3: string;
  stepperStep4: string;
  stepDoneBadge: string;
  stepOptionalBadge: string;
  startBlockedPrefix: string;
  startBlockedNeedDeploy: string;
  startBlockedNeedOrigin: string;
  startBlockedNeedCloudflaredNamed: string;
  startBlockedNeedCloudflaredToken: string;
  startReadyHint: string;
  wizardBadgeNewUser: string;
  wizardIntro: string;
  wizardStep1Title: string;
  wizardStep2Title: string;
  wizardStep3Title: string;
  wizardTabWorker: string;
  wizardTabCloudflared: string;
  workerWizardIntro: string;
  workerStep1Title: string;
  workerStep1Guide: string;
  workerStep2Title: string;
  workerStep2Guide: string;
  workerApiTokenLabel: string;
  workerApiTokenPlaceholder: string;
  workerTokenCreateLink: string;
  workerTokenPermissionsHint: string;
  workerInspectBtn: string;
  workerInspectingBtn: string;
  workerAccountLabel: string;
  workerSubdomainDetected: string;
  workerSubdomainAutoActivate: string;
  workerAvailableZonesLabel: string;
  workerQuickPickLabel: string;
  workerQuickPickReuseHint: string;
  workerQuickPickCustomHint: string;
  workerQuickPickFreeChip: string;
  workerSubdomainSetupBtn: string;
  workerDnsConflictUseSuggestedBtn: string;
  workerDnsManageBtn: string;
  workerTokenRepasteHint: string;
  workerScriptNameLabel: string;
  workerHostnameLabel: string;
  workerHostnamePlaceholder: string;
  workerAdvancedOptionsLabel: string;
  workerRotateSecretLabel: string;
  workerDeployBtn: string;
  workerDeployingBtn: string;
  workerDeploySuccess: string;
  workerConfiguredBadge: string;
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
  fieldWorkerUrl: string;
  fieldWorkerSecret: string;
  workerSecretSavedHint: string;
  workerSecretPlaceholder: string;
  clearWorkerSecretBtn: string;
  workerZeroBinaryNotice: string;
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
  mobileQrCaption: string;
  mobileClientTip: string;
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
  pluginTitle: "远程访问本机 AI（Magpie 隧道）",
  pluginSubtitle:
    "按步骤完成配置后，即可把这台电脑上的 AI 模型安全映射到手机、Cherry Studio、ChatBox、Cursor 等跨网络设备使用。",
  settingsNav: "Magpie 隧道",
  sidebarLabel: "Magpie 隧道",
  sidebarStartFailed: "启动失败",
  sidebarStopFailed: "停止失败",
  sidebarActionFailed: "操作失败",
  phaseLabels: {
    stopped: "未开启",
    installing: "准备组件中",
    checking: "安全检查中",
    starting: "正在连接",
    running: "运行中",
    stopping: "正在关闭",
    error: "连接异常",
  },
  modeLabels: {
    named: "固定域名模式（向导绑定或本地凭证）",
    token: "Token 托管模式（Cloudflare 后台远程配置）",
  },
  modeHints: {
    named: "适合已有 Cloudflare 域名的传统 cloudflared 方式，也可一键导入本机 ~/.cloudflared 配置。",
    token: "在 Cloudflare Zero Trust 后台生成 Token 后粘贴到下方，仅通过环境变量传递。",
  },
  startBtn: "开启远程隧道",
  stopBtn: "关闭隧道",
  preflightBtn: "安全检查",
  saveBtn: "保存高级设置",
  savingBtn: "保存中…",
  savedMsg: "设置已保存",
  importLocalBtn: "导入 ~/.cloudflared",
  importingBtn: "扫描中…",
  downloadBinaryBtn: "下载 cloudflared 组件",
  cancelDownloadBtn: "取消下载",
  refreshLogsBtn: "刷新日志",
  purgeBtn: "停止并重置所有配置",
  purgeConfirm:
    "确认关闭隧道并清除 ~/.dsh/magpie-tunnel/ 下的所有本地配置、凭证与组件？此操作不可撤销。",
  sectionStatus: "远程隧道开关",
  sectionDomainWizard: "新手 3 步快速配置",
  sectionWizardDoneSummary: "配置向导（已完成 · 点击展开可更换域名或重新部署）",
  sectionAdvancedDrawer: "高级设置与排错（默认收起）",
  sectionAdvancedSubhint: "手动修改引擎、传统 cloudflared、安全检查与运行日志",
  sectionMagpieKey: "AI 访问密钥（API Key）",
  sectionConfig: "连接参数（手动覆盖）",
  sectionBinary: "引擎与传统组件（cloudflared）",
  sectionMobile: "手机与其他设备接入信息",
  sectionPreflight: "安全检查详情",
  sectionLogs: "运行日志（已脱敏）",
  sectionDanger: "重置与清理",
  stepperStep1: "连接账号",
  stepperStep2: "部署网址",
  stepperStep3: "读取密钥",
  stepperStep4: "开启隧道",
  stepDoneBadge: "已完成",
  stepOptionalBadge: "推荐",
  startBlockedPrefix: "还不能开启隧道，请先完成：",
  startBlockedNeedDeploy: "• 第 1–2 步：连接 Cloudflare 账号并一键部署远程网址",
  startBlockedNeedOrigin: "• 高级设置：填写本地 AI 服务地址",
  startBlockedNeedCloudflaredNamed: "• 传统模式：完成域名授权并绑定公网域名",
  startBlockedNeedCloudflaredToken: "• 高级设置：填入 Cloudflare Tunnel Token",
  startReadyHint: "配置已就绪！点击上方「开启远程隧道」即可让手机/其他设备连接。",
  wizardBadgeNewUser: "无需下载额外软件",
  wizardIntro:
    "传统模式需要下载约 53 MB 的 cloudflared 组件并在浏览器授权域名；一般用户直接使用默认的「零组件部署」即可。",
  wizardStep1Title: "第 1 步：浏览器授权 Cloudflare 域名",
  wizardStep2Title: "第 2 步：输入自有域名并自动绑定 DNS",
  wizardStep3Title: "第 3 步：读取本机 AI 访问密钥（推荐）",
  wizardTabWorker: "⚡ 零组件极速部署（推荐）",
  wizardTabCloudflared: "🛠️ 传统 cloudflared 模式",
  workerWizardIntro:
    "直接把轻量转发服务部署到你自己的 Cloudflare 免费账号中，无需下载额外程序。支持自有域名（手机免代理直连）或免费默认网址。",
  workerStep1Title: "第 1 步：连接 Cloudflare 账号",
  workerStep1Guide:
    "只需一把一次性令牌即可帮你在自己账号里自动部署，用完立即清空、绝不保存。",
  workerStep2Title: "第 2 步：选择访问网址并一键部署",
  workerStep2Guide:
    "推荐使用自己的域名（国内手机不开代理也能直连）；没有域名则留空，自动生成免费 *.workers.dev 地址。",
  workerApiTokenLabel: "Cloudflare 一次性 API 令牌",
  workerApiTokenPlaceholder: "粘贴刚创建的 API Token（部署完自动清空）",
  workerTokenCreateLink: "前往 Cloudflare 创建令牌",
  workerTokenPermissionsHint:
    "创建令牌时选择「编辑 Cloudflare Workers」模板即可（若绑自定义域名，确认包含账户 Workers 脚本编辑 + 区域 DNS/路由权限）。",
  workerInspectBtn: "验证令牌并读取可用域名",
  workerInspectingBtn: "正在连接 Cloudflare…",
  workerAccountLabel: "选择 Cloudflare 账户",
  workerSubdomainDetected: "已识别免费子域",
  workerSubdomainAutoActivate: "（首次部署将自动开通）",
  workerAvailableZonesLabel: "可用域名",
  workerQuickPickLabel: "快捷选择网址：",
  workerQuickPickReuseHint: "已绑定，可直接复用",
  workerQuickPickCustomHint: "手机免代理直连",
  workerQuickPickFreeChip: "使用免费 *.workers.dev（无需域名）",
  workerSubdomainSetupBtn: "前往 Cloudflare 激活免费子域（点一次即可）",
  workerDnsConflictUseSuggestedBtn: "一键改用并部署",
  workerDnsManageBtn: "打开 Cloudflare DNS 清理旧记录",
  workerTokenRepasteHint:
    "已保留第 1 步检测到的账号与域名；页面刷新后出于安全未保存 Token，请重新粘贴一次 API Token 即可直接部署。",
  workerScriptNameLabel: "云端服务名称（默认即可）",
  workerHostnameLabel: "自定义域名（可选，留空用免费网址）",
  workerHostnamePlaceholder: "例如：magpie.yourdomain.com（留空则用免费子域）",
  workerAdvancedOptionsLabel: "自定义服务名 / 轮换连接密钥（可选）",
  workerRotateSecretLabel: "重新生成新的连接密钥（默认保留已有密钥）",
  workerDeployBtn: "一键部署并自动配置",
  workerDeployingBtn: "正在部署到 Cloudflare…",
  workerDeploySuccess: "部署成功！配置已自动保存。",
  workerConfiguredBadge: "已配置完成",
  wizardAuthIdle: "未授权",
  wizardAuthAuthorizing: "等待浏览器完成授权…",
  wizardAuthPlugin: "已授权（插件独立证书）",
  wizardAuthSystem: "已检测到系统证书",
  wizardAuthError: "授权未完成",
  wizardLoginBtn: "浏览器授权 Cloudflare 域名",
  wizardReloginBtn: "重新授权",
  wizardCancelLoginBtn: "取消授权",
  wizardClearAuthBtn: "清除插件授权",
  wizardOpenLoginLink: "打开授权页面",
  wizardLoginUrlHint: "若浏览器未自动打开，请点击或复制链接完成授权：",
  wizardHostnameLabel: "公网域名",
  wizardHostnamePlaceholder: "例如：magpie.yourdomain.com",
  wizardTunnelNameLabel: "隧道名称（可选）",
  wizardTunnelNamePlaceholder: "留空自动生成",
  wizardOverwriteDnsLabel: "若同名 DNS 记录已存在则自动覆盖",
  wizardProvisionBtn: "创建隧道并绑定域名",
  wizardProvisioningBtn: "正在创建并绑定…",
  wizardProvisionSuccess: "域名与隧道已绑定完成！",
  magpieKeyIntro:
    "点一下「一键从本机读取」即可自动填入本机 Magpie 的 API Key，之后就能在上方直接复制给手机或 Cherry Studio，无需手动翻找配置文件。",
  magpieKeyLabel: "或者手动粘贴 API Key",
  magpieKeyPlaceholder: "sk-magpie-key-...",
  magpieKeySavedHint: "已安全保存（留空不会覆盖）",
  magpieKeySavedBadge: "已就绪",
  magpieKeyUnsetBadge: "未读取（可跳过）",
  magpieKeySaveBtn: "保存密钥",
  magpieKeyDetectBtn: "一键从本机读取密钥",
  magpieKeyDetectingBtn: "正在读取…",
  magpieKeyClearBtn: "清除密钥",
  magpieKeySavedOk: "AI 访问密钥已安全保存",
  magpieKeyClearedOk: "已清除保存的访问密钥",
  magpieKeyDetectedOk: "已自动读取并保存本机 AI 访问密钥！",
  fieldTunnelMode: "传统模式类型",
  fieldTunnelToken: "Cloudflare Tunnel Token",
  tokenSavedHint: "已保存 Token（留空保持不变）",
  tokenPlaceholder: "粘贴 eyJ... 开头的 Tunnel Token",
  clearTokenBtn: "清除 Token",
  fieldHostnameOptional: "展示用域名（可选）",
  fieldAutoInstallBinary: "缺少 cloudflared 时自动在后台下载",
  fieldEngine: "底层隧道引擎",
  fieldBinaryStrategy: "组件查找方式",
  fieldCustomBinary: "自定义 cloudflared 路径（可选）",
  fieldWorkerUrl: "远程服务地址（Worker URL）",
  fieldWorkerSecret: "内部连接密钥（TUNNEL_SECRET）",
  workerSecretSavedHint: "已安全保存（留空保持不变）",
  workerSecretPlaceholder: "通常由向导自动生成，无需手填",
  clearWorkerSecretBtn: "清除连接密钥",
  workerZeroBinaryNotice:
    "当前使用内置零组件引擎（worker-ws）：免下载外部程序，自动通过 DoH 绕过本地 DNS 缓存问题，支持流式输出与中断取消。",
  fieldTunnelId: "Tunnel UUID / 名称",
  fieldCredentialsFile: "凭证 JSON 文件路径",
  fieldHostname: "公网域名",
  fieldOriginUrl: "本地 AI 服务地址（Origin）",
  fieldProtocol: "传输协议（推荐 http2）",
  fieldMetricsPort: "本地探活端口",
  fieldAutoStart: "DSH 启动时自动开启远程隧道（默认关闭更安全）",
  fieldAllowInsecure: "调试选项：跳过本地 401 鉴权安全检查（不建议开启）",
  mobileBaseUrl: "API 地址（Base URL）",
  mobileModelsUrl: "模型列表地址",
  mobileApiKeyLabel: "API Key（点按钮安全复制，页面不显示明文）",
  mobileApiKeyCopyBtn: "复制 API Key",
  mobileApiKeyUnsetHint: "还没有读取本机 API Key，点击右侧按钮一键读取，手机客户端就能直接复制使用了。",
  mobileQrCaption: "手机扫码复制 API 地址",
  mobileClientTip: "使用方式：在手机 App / Cherry Studio / ChatBox / Cursor 中新增 OpenAI 兼容渠道，粘贴上面的「API 地址」和「API Key」即可。",
  mobileVerifyBtn: "测试公网连通",
  mobileVerifyingBtn: "正在测试…",
  mobileSecurityHint: "安全保护：未带密钥的公网请求会被自动拦截（401），明文密钥绝不暴露在页面或日志中。",
  copyBtn: "复制",
  copiedBtn: "已复制",
  noLogsYet: "暂无运行日志",
  binaryFound: "组件已就绪",
  binaryMissing: "尚未下载 cloudflared 组件",
  binaryAutoProvisionHint: "已开启自动下载；如被取消或离线，可点下方按钮重试。",
  uptimeLabel: "已运行",
  pidLabel: "PID",
  latencyLabel: "延迟",
  cookieProtected: "会话安全保护中",
};

const EN: CopyDict = {
  pluginTitle: "Remote AI Access (Magpie Tunnel)",
  pluginSubtitle:
    "Complete 3 simple steps to securely reach your local AI models from your phone, Cherry Studio, ChatBox, Cursor, or any remote device.",
  settingsNav: "Magpie Tunnel",
  sidebarLabel: "Magpie Tunnel",
  sidebarStartFailed: "Failed to start",
  sidebarStopFailed: "Failed to stop",
  sidebarActionFailed: "Action failed",
  phaseLabels: {
    stopped: "Off",
    installing: "Preparing",
    checking: "Checking",
    starting: "Connecting",
    running: "Online",
    stopping: "Stopping",
    error: "Error",
  },
  modeLabels: {
    named: "Fixed-Domain Named Tunnel",
    token: "Dashboard Token Tunnel",
  },
  modeHints: {
    named: "Classic cloudflared mode with local credentials or ~/.cloudflared import.",
    token: "Paste a Cloudflare Zero Trust Tunnel Token (passed via env var only).",
  },
  startBtn: "Start Remote Tunnel",
  stopBtn: "Stop Tunnel",
  preflightBtn: "Health Check",
  saveBtn: "Save Advanced Settings",
  savingBtn: "Saving…",
  savedMsg: "Settings saved",
  importLocalBtn: "Import ~/.cloudflared",
  importingBtn: "Importing…",
  downloadBinaryBtn: "Download cloudflared",
  cancelDownloadBtn: "Cancel Download",
  refreshLogsBtn: "Refresh Logs",
  purgeBtn: "Stop & Reset All Data",
  purgeConfirm:
    "Stop the tunnel and delete all local config, credentials, and managed files under ~/.dsh/magpie-tunnel/?",
  sectionStatus: "Remote Tunnel Control",
  sectionDomainWizard: "3-Step Quick Setup",
  sectionWizardDoneSummary: "Setup Wizard (Completed · Click to change domain or re-deploy)",
  sectionAdvancedDrawer: "Advanced Settings & Diagnostics (Collapsed by default)",
  sectionAdvancedSubhint: "Manual overrides, classic cloudflared mode, preflight details & logs",
  sectionMagpieKey: "AI Access Key (API Key)",
  sectionConfig: "Manual Connection Overrides",
  sectionBinary: "Engine & Classic cloudflared",
  sectionMobile: "Connect Phone & Other Devices",
  sectionPreflight: "Security Check Details",
  sectionLogs: "Redacted Logs",
  sectionDanger: "Reset & Cleanup",
  stepperStep1: "Connect",
  stepperStep2: "Deploy URL",
  stepperStep3: "API Key",
  stepperStep4: "Go Online",
  stepDoneBadge: "Done",
  stepOptionalBadge: "Recommended",
  startBlockedPrefix: "Complete these steps before starting:",
  startBlockedNeedDeploy: "• Steps 1–2: Connect Cloudflare and deploy your remote URL",
  startBlockedNeedOrigin: "• Advanced: Configure local AI origin URL",
  startBlockedNeedCloudflaredNamed: "• Classic Mode: Authorize and bind your domain",
  startBlockedNeedCloudflaredToken: "• Advanced: Paste your Cloudflare Tunnel Token",
  startReadyHint: "All set! Click \"Start Remote Tunnel\" above to go online.",
  wizardBadgeNewUser: "Zero extra installs",
  wizardIntro:
    "Classic mode requires downloading the ~53 MB cloudflared binary. Most users should use the default Zero-Install mode.",
  wizardStep1Title: "Step 1: Authorize Your Cloudflare Domain",
  wizardStep2Title: "Step 2: Bind Your Domain & DNS",
  wizardStep3Title: "Step 3: Load Local AI Access Key (Recommended)",
  wizardTabWorker: "⚡ Zero-Install Deploy (Recommended)",
  wizardTabCloudflared: "🛠️ Classic cloudflared Mode",
  workerWizardIntro:
    "Deploys a tiny relay directly to your own free Cloudflare account with zero external binaries. Supports your own domain or a free *.workers.dev URL.",
  workerStep1Title: "Step 1: Connect Cloudflare Account",
  workerStep1Guide:
    "Paste a one-shot API Token to deploy automatically. It stays in memory only and is cleared immediately after deploy.",
  workerStep2Title: "Step 2: Pick Your URL & Deploy",
  workerStep2Guide:
    "Use your own Cloudflare domain (best reliability everywhere) or leave blank for a free *.workers.dev URL.",
  workerApiTokenLabel: "One-Shot Cloudflare API Token",
  workerApiTokenPlaceholder: "Paste Cloudflare API Token (cleared after deploy, never saved)",
  workerTokenCreateLink: "Create Cloudflare API Token",
  workerTokenPermissionsHint:
    "Use the \"Edit Cloudflare Workers\" template (add Zone Read + Workers Routes / DNS Edit if binding a custom domain).",
  workerInspectBtn: "Verify Token & Load Domains",
  workerInspectingBtn: "Checking Cloudflare…",
  workerAccountLabel: "Cloudflare Account",
  workerSubdomainDetected: "Free subdomain ready",
  workerSubdomainAutoActivate: "(auto-activated on first deploy)",
  workerAvailableZonesLabel: "Available domains",
  workerQuickPickLabel: "Quick pick URL:",
  workerQuickPickReuseHint: "Already bound — reuse",
  workerQuickPickCustomHint: "Direct access everywhere",
  workerQuickPickFreeChip: "Use free *.workers.dev (no domain needed)",
  workerSubdomainSetupBtn: "Activate free workers.dev subdomain (1 click)",
  workerDnsConflictUseSuggestedBtn: "Switch & Deploy",
  workerDnsManageBtn: "Open Cloudflare DNS",
  workerTokenRepasteHint:
    "Step 1 account & domain detection is preserved; for security the API Token is cleared after a full page refresh—paste it once above to deploy.",
  workerScriptNameLabel: "Cloud Service Name (default is fine)",
  workerHostnameLabel: "Custom Domain (optional; leave blank for free URL)",
  workerHostnamePlaceholder: "e.g. magpie.yourdomain.com (or blank for workers.dev)",
  workerAdvancedOptionsLabel: "Custom script name / rotate secret (optional)",
  workerRotateSecretLabel: "Generate a fresh connection secret",
  workerDeployBtn: "One-Click Deploy & Configure",
  workerDeployingBtn: "Deploying to Cloudflare…",
  workerDeploySuccess: "Deployed and saved!",
  workerConfiguredBadge: "Configured",
  wizardAuthIdle: "Not authorized",
  wizardAuthAuthorizing: "Waiting for browser…",
  wizardAuthPlugin: "Authorized",
  wizardAuthSystem: "System cert detected",
  wizardAuthError: "Incomplete",
  wizardLoginBtn: "Authorize Cloudflare Domain",
  wizardReloginBtn: "Re-authorize",
  wizardCancelLoginBtn: "Cancel",
  wizardClearAuthBtn: "Clear Auth",
  wizardOpenLoginLink: "Open Authorization Page",
  wizardLoginUrlHint: "If your browser did not open, click or copy this link:",
  wizardHostnameLabel: "Public Domain",
  wizardHostnamePlaceholder: "e.g. magpie.yourdomain.com",
  wizardTunnelNameLabel: "Tunnel Name (optional)",
  wizardTunnelNamePlaceholder: "Auto-generated",
  wizardOverwriteDnsLabel: "Overwrite existing DNS record if present",
  wizardProvisionBtn: "Create Tunnel & Bind DNS",
  wizardProvisioningBtn: "Provisioning…",
  wizardProvisionSuccess: "Domain bound and saved!",
  magpieKeyIntro:
    "Click \"Auto-Detect from Local DSH\" so you can copy your API Key into your phone or Cherry Studio with one click.",
  magpieKeyLabel: "Or paste API Key manually",
  magpieKeyPlaceholder: "sk-magpie-key-...",
  magpieKeySavedHint: "Saved securely (leave blank to keep current key)",
  magpieKeySavedBadge: "Ready",
  magpieKeyUnsetBadge: "Optional",
  magpieKeySaveBtn: "Save Key",
  magpieKeyDetectBtn: "Auto-Detect from Local DSH",
  magpieKeyDetectingBtn: "Detecting…",
  magpieKeyClearBtn: "Clear Key",
  magpieKeySavedOk: "API Key saved securely",
  magpieKeyClearedOk: "Stored API Key cleared",
  magpieKeyDetectedOk: "Auto-detected and saved local AI API Key!",
  fieldTunnelMode: "Classic Mode Type",
  fieldTunnelToken: "Cloudflare Tunnel Token",
  tokenSavedHint: "Saved securely (leave blank to keep)",
  tokenPlaceholder: "Paste Cloudflare Tunnel Token (eyJ...)",
  clearTokenBtn: "Clear Token",
  fieldHostnameOptional: "Display Hostname (optional)",
  fieldAutoInstallBinary: "Auto-download cloudflared when missing",
  fieldEngine: "Tunnel Engine",
  fieldBinaryStrategy: "Binary Strategy",
  fieldCustomBinary: "Custom cloudflared Path (optional)",
  fieldWorkerUrl: "Worker Endpoint URL",
  fieldWorkerSecret: "Internal Tunnel Secret (TUNNEL_SECRET)",
  workerSecretSavedHint: "Saved securely (leave blank to keep)",
  workerSecretPlaceholder: "Auto-generated by the setup wizard",
  clearWorkerSecretBtn: "Clear Secret",
  workerZeroBinaryNotice:
    "Built-in zero-binary engine (worker-ws): no external executables, automatic DoH DNS bypass, native SSE streaming & instant cancel.",
  fieldTunnelId: "Tunnel UUID / Name",
  fieldCredentialsFile: "Credentials JSON Path",
  fieldHostname: "Public Hostname",
  fieldOriginUrl: "Local AI Origin URL",
  fieldProtocol: "Transport Protocol (http2 recommended)",
  fieldMetricsPort: "Local Metrics Port",
  fieldAutoStart: "Auto-start tunnel when DSH boots (off by default)",
  fieldAllowInsecure: "Debug: bypass local 401 auth check (not recommended)",
  mobileBaseUrl: "API Base URL",
  mobileModelsUrl: "Models Probe URL",
  mobileApiKeyLabel: "API Key (click to copy securely; never shown in plaintext)",
  mobileApiKeyCopyBtn: "Copy API Key",
  mobileApiKeyUnsetHint: "No API Key loaded yet — click the button to detect it from local DSH.",
  mobileQrCaption: "Scan to copy API Base URL",
  mobileClientTip: "Add an OpenAI-compatible provider in Cherry Studio, ChatBox, Cursor, or mobile dsh-go using the Base URL and API Key above.",
  mobileVerifyBtn: "Test Public Connection",
  mobileVerifyingBtn: "Testing…",
  mobileSecurityHint: "Protected: unauthenticated public requests are rejected (401), and keys are never exposed in DOM or logs.",
  copyBtn: "Copy",
  copiedBtn: "Copied",
  noLogsYet: "No logs yet",
  binaryFound: "Ready",
  binaryMissing: "cloudflared not downloaded yet",
  binaryAutoProvisionHint: "Auto-download enabled; click below to retry if needed.",
  uptimeLabel: "Uptime",
  pidLabel: "PID",
  latencyLabel: "Latency",
  cookieProtected: "Session Protected",
};

interface LocaleServiceLike {
  getLocale?: () => string;
  current?: string;
}

let activeLocale: LocaleKey | null = null;

export function setActiveLocale(locale: LocaleKey | null): void {
  activeLocale = locale;
}

export function getActiveLocale(): LocaleKey {
  return activeLocale ?? detectLocale();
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

export function formatRequestTimeout(seconds: number, suffix: string, locale = getActiveLocale()): string {
  return locale === "en"
    ? `Request timed out after ${seconds}s (${suffix})`
    : `请求超时（${seconds} 秒，${suffix}）`;
}

export function formatRequestCancelled(suffix: string, locale = getActiveLocale()): string {
  return locale === "en" ? `Request cancelled (${suffix})` : `请求已取消（${suffix}）`;
}

/**
 * Returns a human-friendly tooltip explaining exactly which setup step is still missing
 * when the tunnel cannot be started yet, or `null` when configuration is complete.
 */
export function describeMissingSetup(
  snapshot: TunnelSnapshot | null | undefined,
  copy: CopyDict,
): string | null {
  if (!snapshot) return null;
  if (snapshot.configComplete) return null;

  const missing = new Set(snapshot.missingFields);
  const reasons: string[] = [];

  if (snapshot.engineId === "worker-ws") {
    if (missing.has("workerUrl") || missing.has("workerSecret")) {
      reasons.push(copy.startBlockedNeedDeploy);
    }
  } else if (snapshot.tunnelMode === "token") {
    if (missing.has("tunnelToken")) {
      reasons.push(copy.startBlockedNeedCloudflaredToken);
    }
  } else if (missing.has("tunnelId") || missing.has("credentialsFile") || missing.has("hostname")) {
    reasons.push(copy.startBlockedNeedCloudflaredNamed);
  }

  if (missing.has("originUrl")) {
    reasons.push(copy.startBlockedNeedOrigin);
  }

  if (reasons.length === 0) {
    reasons.push(copy.startBlockedNeedDeploy);
  }

  return `${copy.startBlockedPrefix}\n${reasons.join("\n")}`;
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
