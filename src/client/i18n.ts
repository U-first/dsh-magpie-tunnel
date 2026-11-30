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
  sectionConfig: string;
  sectionBinary: string;
  sectionMobile: string;
  sectionPreflight: string;
  sectionLogs: string;
  sectionDanger: string;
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
  mobileQuickBadge: string;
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
    "零依赖一键启停 Cloudflare Tunnel：新电脑无需本地安装 cloudflared，开启即可自动下载私有内核并安全暴露本地 Magpie 网关供手机 dsh-go 直连。",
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
    quick: "一键临时隧道 (Quick — 零配置免域名，开箱即用)",
    token: "Token 托管隧道 (Cloudflare Dashboard 远程配置)",
    named: "本地 Named 隧道 (~/.cloudflared 凭证文件)",
  },
  modeHints: {
    quick:
      "零配置推荐：无需购买域名、无需登录 Cloudflare。点击「开启公网隧道」会自动下载私有 cloudflared（若缺失）并生成临时 https://*.trycloudflare.com 公网地址（重启后会更换）。",
    token:
      "多设备固定域名推荐：在 Cloudflare Zero Trust Dashboard 创建隧道后粘贴 Token 即可在任意新电脑使用固定域名。Token 仅经环境变量传递，绝不出现在命令行或日志中。",
    named:
      "进阶本地模式：使用本地 ~/.cloudflared/config.yml 与 <uuid>.json 凭证文件，可点击上方「一键导入」自动填充。",
  },
  startBtn: "开启公网隧道",
  stopBtn: "停止隧道",
  preflightBtn: "安全体检",
  saveBtn: "保存配置",
  savingBtn: "保存中…",
  savedMsg: "配置已保存",
  importLocalBtn: "一键导入 ~/.cloudflared 配置",
  importingBtn: "扫描导入中…",
  downloadBinaryBtn: "手动下载官方私有内核",
  cancelDownloadBtn: "取消下载",
  refreshLogsBtn: "刷新日志",
  purgeBtn: "停止并清理所有私有数据",
  purgeConfirm:
    "确认停止隧道并删除 ~/.dsh/magpie-tunnel/ 下的配置与私有二进制文件？此操作不可撤销。",
  sectionStatus: "运行状态与一键控制",
  sectionConfig: "隧道连接模式与配置",
  sectionBinary: "Sidecar 内核管理",
  sectionMobile: "手机 dsh-go 接入信息",
  sectionPreflight: "三项防裸奔安全预检",
  sectionLogs: "实时脱敏日志",
  sectionDanger: "零残留清理（危险区）",
  fieldTunnelMode: "隧道运行模式",
  fieldTunnelToken: "Cloudflare Tunnel Token",
  tokenSavedHint: "已安全保存 Token（留空保存将保留原 Token，不会明文回显）",
  tokenPlaceholder: "粘贴 eyJ... 开头的 Cloudflare Tunnel Token",
  clearTokenBtn: "清除已存 Token",
  fieldHostnameOptional: "固定域名显示提示（可选，仅用于生成复制地址）",
  fieldAutoInstallBinary: "本地无 cloudflared 时，点击开启自动下载私有内核（新电脑零安装推荐）",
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
  mobileBaseUrl: "dsh-go API Base URL",
  mobileModelsUrl: "模型列表校验地址",
  mobileQuickBadge: "临时公网地址（重启隧道后会刷新）",
  mobileSecurityHint:
    "安全提示：插件绝不明文保存 Magpie API Key，请在手机 dsh-go 中手动粘贴您的 sk-magpie-key-*。",
  copyBtn: "复制",
  copiedBtn: "已复制",
  noLogsYet: "暂无运行日志",
  binaryFound: "就绪",
  binaryMissing: "尚未下载本地内核",
  binaryAutoProvisionHint: "已开启自动下载：直接点击「开启公网隧道」将自动拉取官方私有内核，无需手动安装。",
  uptimeLabel: "已运行",
  pidLabel: "进程 PID",
  latencyLabel: "探活延迟",
  cookieProtected: "GUI 会话 Cookie 写保护已启用",
};

const EN: CopyDict = {
  pluginTitle: "Magpie Public Tunnel",
  pluginSubtitle:
    "Zero-install one-click Cloudflare Tunnel toggle: auto-provisions a private cloudflared binary on fresh PCs and securely connects mobile dsh-go to your local Magpie gateway.",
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
    quick: "Quick Tunnel (Zero-config, no domain needed)",
    token: "Token Tunnel (Cloudflare Dashboard remote-managed)",
    named: "Local Named Tunnel (~/.cloudflared credentials JSON)",
  },
  modeHints: {
    quick:
      "Zero-config default: no domain or Cloudflare account required. Clicking Start auto-downloads a private cloudflared binary if absent and assigns an instant https://*.trycloudflare.com URL.",
    token:
      "Best for fixed domains across multiple PCs: create a tunnel in Cloudflare Zero Trust Dashboard and paste its Token. Passed solely via TUNNEL_TOKEN env var, never CLI args or logs.",
    named:
      "Local credentials mode: uses ~/.cloudflared/config.yml and <uuid>.json. Click Import Local Config above to auto-fill.",
  },
  startBtn: "Start Tunnel",
  stopBtn: "Stop Tunnel",
  preflightBtn: "Run Preflight",
  saveBtn: "Save Config",
  savingBtn: "Saving…",
  savedMsg: "Configuration saved",
  importLocalBtn: "Import ~/.cloudflared Config",
  importingBtn: "Importing…",
  downloadBinaryBtn: "Download Managed Binary Now",
  cancelDownloadBtn: "Cancel Download",
  refreshLogsBtn: "Refresh Logs",
  purgeBtn: "Stop & Purge Private Data",
  purgeConfirm:
    "Stop the tunnel and delete all configuration and managed binaries under ~/.dsh/magpie-tunnel/?",
  sectionStatus: "Status & One-Click Control",
  sectionConfig: "Tunnel Mode & Configuration",
  sectionBinary: "Sidecar Engine Binary",
  sectionMobile: "Mobile dsh-go Endpoint",
  sectionPreflight: "3-Gate Security Preflight",
  sectionLogs: "Redacted Runtime Logs",
  sectionDanger: "Zero-Residue Cleanup",
  fieldTunnelMode: "Tunnel Mode",
  fieldTunnelToken: "Cloudflare Tunnel Token",
  tokenSavedHint: "Token stored securely (leave blank when saving to keep current token)",
  tokenPlaceholder: "Paste Cloudflare Tunnel Token (eyJ...)",
  clearTokenBtn: "Clear Stored Token",
  fieldHostnameOptional: "Fixed Hostname Display Hint (optional, for copy card)",
  fieldAutoInstallBinary:
    "Auto-download private cloudflared binary on Start when missing (recommended for new PCs)",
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
  mobileBaseUrl: "dsh-go API Base URL",
  mobileModelsUrl: "Models Probe URL",
  mobileQuickBadge: "Ephemeral Quick URL (changes on restart)",
  mobileSecurityHint:
    "Security note: this plugin never stores your Magpie API key. Paste your sk-magpie-key-* directly inside mobile dsh-go.",
  copyBtn: "Copy",
  copiedBtn: "Copied",
  noLogsYet: "No runtime logs yet",
  binaryFound: "Ready",
  binaryMissing: "Local binary not installed yet",
  binaryAutoProvisionHint:
    "Auto-install is enabled: clicking Start Tunnel will automatically fetch the official private binary.",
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
