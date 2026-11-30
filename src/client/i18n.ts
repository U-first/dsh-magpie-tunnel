import type { TunnelPhase } from "../shared/types.js";

export type LocaleKey = "zh" | "en";

export interface CopyDict {
  pluginTitle: string;
  pluginSubtitle: string;
  settingsNav: string;
  sidebarLabel: string;
  phaseLabels: Record<TunnelPhase, string>;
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
  fieldEngine: string;
  fieldBinaryStrategy: string;
  fieldCustomBinary: string;
  fieldLibcfdBinary: string;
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
  mobileSecurityHint: string;
  copyBtn: string;
  copiedBtn: string;
  noLogsYet: string;
  binaryFound: string;
  binaryMissing: string;
  uptimeLabel: string;
  pidLabel: string;
  latencyLabel: string;
  cookieProtected: string;
}

const ZH: CopyDict = {
  pluginTitle: "Magpie 公网隧道",
  pluginSubtitle: "按需启停 Cloudflare Named Tunnel，让手机 dsh-go 经蜂窝网络免 VPN 安全直连本地 Magpie 网关。",
  settingsNav: "Magpie 隧道",
  sidebarLabel: "Magpie 隧道",
  phaseLabels: {
    stopped: "已停止",
    checking: "安全体检中",
    starting: "正在启动",
    running: "运行中",
    stopping: "正在停止",
    error: "异常",
  },
  startBtn: "开启公网隧道",
  stopBtn: "停止隧道",
  preflightBtn: "安全体检",
  saveBtn: "保存配置",
  savingBtn: "保存中…",
  savedMsg: "配置已保存",
  importLocalBtn: "一键导入 ~/.cloudflared 配置",
  importingBtn: "扫描导入中…",
  downloadBinaryBtn: "下载官方私有内核",
  cancelDownloadBtn: "取消下载",
  refreshLogsBtn: "刷新日志",
  purgeBtn: "停止并清理所有私有数据",
  purgeConfirm: "确认停止隧道并删除 ~/.dsh/magpie-tunnel/ 下的配置与私有二进制文件？此操作不可撤销。",
  sectionStatus: "运行状态与快捷控制",
  sectionConfig: "隧道连接配置",
  sectionBinary: "Sidecar 内核管理",
  sectionMobile: "手机 dsh-go 接入信息",
  sectionPreflight: "三项防裸奔安全预检",
  sectionLogs: "实时脱敏日志",
  sectionDanger: "零残留清理（危险区）",
  fieldEngine: "隧道引擎",
  fieldBinaryStrategy: "二进制策略",
  fieldCustomBinary: "自定义 cloudflared 路径（可选）",
  fieldLibcfdBinary: "Phase 3 libcfd-sidecar 路径（可选）",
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
  mobileSecurityHint: "安全提示：插件绝不明文保存 Magpie API Key，请在手机 dsh-go 中手动粘贴您的 sk-magpie-key-*。",
  copyBtn: "复制",
  copiedBtn: "已复制",
  noLogsYet: "暂无运行日志",
  binaryFound: "就绪",
  binaryMissing: "未找到可执行文件",
  uptimeLabel: "已运行",
  pidLabel: "进程 PID",
  latencyLabel: "探活延迟",
  cookieProtected: "GUI 会话 Cookie 写保护已启用",
};

const EN: CopyDict = {
  pluginTitle: "Magpie Public Tunnel",
  pluginSubtitle: "On-demand Cloudflare Named Tunnel toggle for connecting mobile dsh-go to your local Magpie gateway over cellular without VPN conflicts.",
  settingsNav: "Magpie Tunnel",
  sidebarLabel: "Magpie Tunnel",
  phaseLabels: {
    stopped: "Stopped",
    checking: "Checking",
    starting: "Starting",
    running: "Running",
    stopping: "Stopping",
    error: "Error",
  },
  startBtn: "Start Tunnel",
  stopBtn: "Stop Tunnel",
  preflightBtn: "Run Preflight",
  saveBtn: "Save Config",
  savingBtn: "Saving…",
  savedMsg: "Configuration saved",
  importLocalBtn: "Import ~/.cloudflared Config",
  importingBtn: "Importing…",
  downloadBinaryBtn: "Download Managed Binary",
  cancelDownloadBtn: "Cancel Download",
  refreshLogsBtn: "Refresh Logs",
  purgeBtn: "Stop & Purge Private Data",
  purgeConfirm: "Stop the tunnel and delete all configuration and managed binaries under ~/.dsh/magpie-tunnel/?",
  sectionStatus: "Status & Quick Control",
  sectionConfig: "Tunnel Configuration",
  sectionBinary: "Sidecar Engine Binary",
  sectionMobile: "Mobile dsh-go Endpoint",
  sectionPreflight: "3-Gate Security Preflight",
  sectionLogs: "Redacted Runtime Logs",
  sectionDanger: "Zero-Residue Cleanup",
  fieldEngine: "Tunnel Engine",
  fieldBinaryStrategy: "Binary Strategy",
  fieldCustomBinary: "Custom cloudflared Path (optional)",
  fieldLibcfdBinary: "Phase 3 libcfd-sidecar Path (optional)",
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
  mobileSecurityHint: "Security note: this plugin never stores your Magpie API key. Paste your sk-magpie-key-* directly inside mobile dsh-go.",
  copyBtn: "Copy",
  copiedBtn: "Copied",
  noLogsYet: "No runtime logs yet",
  binaryFound: "Ready",
  binaryMissing: "Binary missing",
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
