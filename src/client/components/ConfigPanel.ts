import React from "react";
import { DEFAULT_CONFIG } from "../../shared/defaults.js";
import { isActivePhase, isTransitioningPhase } from "../../shared/state-machine.js";
import type {
  BinaryStrategy,
  LogEntry,
  TunnelConfig,
  TunnelEngineId,
  TunnelProtocol,
  TunnelSnapshot,
} from "../../shared/types.js";
import { tunnelApi } from "../api.js";
import { formatUptime, type CopyDict } from "../i18n.js";
import { TunnelIcon } from "../icons.js";
import { LogDrawer } from "./LogDrawer.js";
import { MobileConnectCard } from "./MobileConnectCard.js";

export interface ConfigPanelProps {
  copy: CopyDict;
}

export function ConfigPanel(props: ConfigPanelProps) {
  const { copy } = props;
  const [snapshot, setSnapshot] = React.useState<TunnelSnapshot | null>(null);
  const [draft, setDraft] = React.useState<TunnelConfig>({ ...DEFAULT_CONFIG });
  const [cookieGate, setCookieGate] = React.useState<boolean>(false);
  const [version, setVersion] = React.useState<string>("");
  const [logs, setLogs] = React.useState<LogEntry[]>([]);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const dirtyRef = React.useRef(false);

  const refreshState = React.useCallback(async (syncDraft: boolean) => {
    try {
      const [stateRes, logsRes] = await Promise.all([
        tunnelApi.getState(),
        tunnelApi.getLogs(120),
      ]);
      setSnapshot(stateRes.snapshot);
      setCookieGate(stateRes.cookieGateEnforced);
      setVersion(stateRes.pluginVersion);
      setLogs(logsRes.entries);
      if (syncDraft || !dirtyRef.current) {
        setDraft(stateRes.config);
      }
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  React.useEffect(() => {
    void refreshState(true);
    const timer = setInterval(() => {
      void refreshState(false);
    }, 3_000);
    return () => clearInterval(timer);
  }, [refreshState]);

  const updateField = <K extends keyof TunnelConfig>(key: K, value: TunnelConfig[K]) => {
    dirtyRef.current = true;
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const runAction = async (
    actionKey: string,
    fn: () => Promise<{ ok: boolean; error?: string; snapshot?: TunnelSnapshot; config?: TunnelConfig }>,
    successMsg?: string,
  ) => {
    setBusyAction(actionKey);
    setNotice(null);
    try {
      const res = await fn();
      if (res.snapshot) setSnapshot(res.snapshot);
      if (res.config) {
        dirtyRef.current = false;
        setDraft(res.config);
      }
      if (!res.ok && res.error) {
        setNotice({ kind: "error", text: res.error });
      } else if (successMsg) {
        setNotice({ kind: "ok", text: successMsg });
      }
      const logsRes = await tunnelApi.getLogs(120);
      setLogs(logsRes.entries);
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const phase = snapshot?.phase ?? "stopped";
  const active = isActivePhase(phase);
  const transitioning = isTransitioningPhase(phase) || busyAction === "toggle";
  const dlState = snapshot?.downloadProgress?.state ?? "idle";
  const isDownloading = dlState === "downloading" || dlState === "verifying";

  return React.createElement(
    "div",
    { className: "dmt-panel" },

    React.createElement(
      "header",
      { className: "dmt-header" },
      React.createElement(
        "h2",
        { className: "dmt-title" },
        React.createElement(TunnelIcon, { size: 20 }),
        React.createElement("span", null, copy.pluginTitle),
        version ? React.createElement("span", { className: "dmt-badge" }, `v${version}`) : null,
      ),
      React.createElement("p", { className: "dmt-subtitle" }, copy.pluginSubtitle),
    ),

    notice
      ? React.createElement(
          "div",
          {
            className: `dmt-alert ${notice.kind === "error" ? "dmt-alert-error" : "dmt-alert-ok"}`,
          },
          notice.text,
        )
      : null,

    React.createElement(
      "section",
      { className: "dmt-card" },
      React.createElement(
        "div",
        { className: "dmt-card-title" },
        React.createElement("span", null, copy.sectionStatus),
        cookieGate ? React.createElement("span", { className: "dmt-badge" }, copy.cookieProtected) : null,
      ),
      React.createElement(
        "div",
        { className: "dmt-row" },
        React.createElement(
          "span",
          { className: "dmt-badge" },
          React.createElement("span", { className: "dmt-dot", "data-phase": phase }),
          React.createElement("strong", null, copy.phaseLabels[phase]),
        ),
        snapshot?.pid
          ? React.createElement("span", { className: "dmt-badge" }, `${copy.pidLabel}: ${snapshot.pid}`)
          : null,
        snapshot && snapshot.uptimeMs > 0
          ? React.createElement(
              "span",
              { className: "dmt-badge" },
              `${copy.uptimeLabel}: ${formatUptime(snapshot.uptimeMs)}`,
            )
          : null,
        snapshot?.lastLatencyMs !== null && snapshot?.lastLatencyMs !== undefined
          ? React.createElement(
              "span",
              { className: "dmt-badge" },
              `${copy.latencyLabel}: ${snapshot.lastLatencyMs}ms`,
            )
          : null,
      ),
      snapshot?.lastError
        ? React.createElement("div", { className: "dmt-alert dmt-alert-error" }, snapshot.lastError)
        : null,
      React.createElement(
        "div",
        { className: "dmt-row" },
        React.createElement(
          "button",
          {
            type: "button",
            className: `dmt-btn ${active ? "dmt-btn-danger" : "dmt-btn-primary"}`,
            disabled: transitioning,
            onClick: () => {
              void runAction("toggle", () => (active ? tunnelApi.stop() : tunnelApi.start()));
            },
          },
          active ? copy.stopBtn : copy.startBtn,
        ),
        React.createElement(
          "button",
          {
            type: "button",
            className: "dmt-btn",
            disabled: busyAction !== null,
            onClick: () => {
              void runAction("preflight", () => tunnelApi.preflight());
            },
          },
          copy.preflightBtn,
        ),
        React.createElement(
          "button",
          {
            type: "button",
            className: "dmt-btn",
            disabled: busyAction !== null,
            onClick: () => {
              void runAction("import", () => tunnelApi.importLocal());
            },
          },
          busyAction === "import" ? copy.importingBtn : copy.importLocalBtn,
        ),
      ),
    ),

    React.createElement(MobileConnectCard, {
      publicUrl: snapshot?.publicUrl ?? null,
      copy,
    }),

    snapshot?.preflight
      ? React.createElement(
          "section",
          { className: "dmt-card" },
          React.createElement("h3", { className: "dmt-card-title" }, copy.sectionPreflight),
          ...snapshot.preflight.checks.map((c) =>
            React.createElement(
              "div",
              {
                key: c.id,
                className: `dmt-alert ${c.status === "fail" ? "dmt-alert-error" : c.status === "pass" ? "dmt-alert-ok" : ""}`,
              },
              React.createElement("strong", null, `[${c.status.toUpperCase()}] ${c.id}: `),
              c.message,
              c.detail ? React.createElement("div", { className: "dmt-label" }, c.detail) : null,
            ),
          ),
        )
      : null,

    React.createElement(
      "section",
      { className: "dmt-card" },
      React.createElement("h3", { className: "dmt-card-title" }, copy.sectionConfig),
      React.createElement(
        "div",
        { className: "dmt-grid" },
        React.createElement(
          "label",
          { className: "dmt-field" },
          React.createElement("span", { className: "dmt-label" }, copy.fieldHostname),
          React.createElement("input", {
            className: "dmt-input",
            type: "text",
            placeholder: "magpie.example.com",
            value: draft.hostname,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              updateField("hostname", e.target.value),
          }),
        ),
        React.createElement(
          "label",
          { className: "dmt-field" },
          React.createElement("span", { className: "dmt-label" }, copy.fieldOriginUrl),
          React.createElement("input", {
            className: "dmt-input",
            type: "text",
            placeholder: "http://127.0.0.1:3425",
            value: draft.originUrl,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              updateField("originUrl", e.target.value),
          }),
        ),
        React.createElement(
          "label",
          { className: "dmt-field" },
          React.createElement("span", { className: "dmt-label" }, copy.fieldTunnelId),
          React.createElement("input", {
            className: "dmt-input",
            type: "text",
            placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
            value: draft.tunnelId,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              updateField("tunnelId", e.target.value),
          }),
        ),
        React.createElement(
          "label",
          { className: "dmt-field" },
          React.createElement("span", { className: "dmt-label" }, copy.fieldCredentialsFile),
          React.createElement("input", {
            className: "dmt-input",
            type: "text",
            placeholder: "C:\\Users\\...\\.cloudflared\\<uuid>.json",
            value: draft.credentialsFile,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              updateField("credentialsFile", e.target.value),
          }),
        ),
        React.createElement(
          "label",
          { className: "dmt-field" },
          React.createElement("span", { className: "dmt-label" }, copy.fieldProtocol),
          React.createElement(
            "select",
            {
              className: "dmt-select",
              value: draft.protocol,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                updateField("protocol", e.target.value as TunnelProtocol),
            },
            React.createElement("option", { value: "http2" }, "http2 (Recommended)"),
            React.createElement("option", { value: "quic" }, "quic"),
            React.createElement("option", { value: "auto" }, "auto"),
          ),
        ),
        React.createElement(
          "label",
          { className: "dmt-field" },
          React.createElement("span", { className: "dmt-label" }, copy.fieldMetricsPort),
          React.createElement("input", {
            className: "dmt-input",
            type: "number",
            min: 1024,
            max: 65535,
            value: draft.metricsPort,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              updateField("metricsPort", Number(e.target.value) || 20241),
          }),
        ),
      ),
      React.createElement(
        "label",
        { className: "dmt-checkbox" },
        React.createElement("input", {
          type: "checkbox",
          checked: draft.autoStart,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            updateField("autoStart", e.target.checked),
        }),
        React.createElement("span", null, copy.fieldAutoStart),
      ),
      React.createElement(
        "label",
        { className: "dmt-checkbox" },
        React.createElement("input", {
          type: "checkbox",
          checked: draft.allowInsecureOrigin,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            updateField("allowInsecureOrigin", e.target.checked),
        }),
        React.createElement("span", null, copy.fieldAllowInsecure),
      ),
      React.createElement(
        "div",
        { className: "dmt-row" },
        React.createElement(
          "button",
          {
            type: "button",
            className: "dmt-btn dmt-btn-primary",
            disabled: busyAction !== null,
            onClick: () => {
              void runAction("save", () => tunnelApi.saveConfig(draft), copy.savedMsg);
            },
          },
          busyAction === "save" ? copy.savingBtn : copy.saveBtn,
        ),
      ),
    ),

    React.createElement(
      "section",
      { className: "dmt-card" },
      React.createElement("h3", { className: "dmt-card-title" }, copy.sectionBinary),
      React.createElement(
        "div",
        { className: "dmt-grid" },
        React.createElement(
          "label",
          { className: "dmt-field" },
          React.createElement("span", { className: "dmt-label" }, copy.fieldEngine),
          React.createElement(
            "select",
            {
              className: "dmt-select",
              value: draft.engine,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                updateField("engine", e.target.value as TunnelEngineId),
            },
            React.createElement("option", { value: "cloudflared" }, "cloudflared (Official Sidecar)"),
            React.createElement("option", { value: "libcfd" }, "libcfd (Phase 3 Experimental Sidecar)"),
          ),
        ),
        React.createElement(
          "label",
          { className: "dmt-field" },
          React.createElement("span", { className: "dmt-label" }, copy.fieldBinaryStrategy),
          React.createElement(
            "select",
            {
              className: "dmt-select",
              value: draft.binaryStrategy,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                updateField("binaryStrategy", e.target.value as BinaryStrategy),
            },
            React.createElement("option", { value: "auto" }, "auto (Managed -> System)"),
            React.createElement("option", { value: "managed" }, "managed (~/.dsh/magpie-tunnel/bin)"),
            React.createElement("option", { value: "system" }, "system (PATH / Custom)"),
          ),
        ),
        React.createElement(
          "label",
          { className: "dmt-field" },
          React.createElement("span", { className: "dmt-label" }, copy.fieldCustomBinary),
          React.createElement("input", {
            className: "dmt-input",
            type: "text",
            value: draft.customBinaryPath,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              updateField("customBinaryPath", e.target.value),
          }),
        ),
        draft.engine === "libcfd"
          ? React.createElement(
              "label",
              { className: "dmt-field" },
              React.createElement("span", { className: "dmt-label" }, copy.fieldLibcfdBinary),
              React.createElement("input", {
                className: "dmt-input",
                type: "text",
                value: draft.libcfdBinaryPath,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  updateField("libcfdBinaryPath", e.target.value),
              }),
            )
          : null,
      ),
      React.createElement(
        "div",
        { className: "dmt-alert" },
        snapshot?.binaryInfo?.resolvedPath
          ? `${copy.binaryFound} (${snapshot.binaryInfo.source}, ${snapshot.binaryInfo.version ?? "n/a"}): ${snapshot.binaryInfo.resolvedPath}`
          : `${copy.binaryMissing} (${snapshot?.binaryInfo?.managedPath ?? ""})`,
      ),
      isDownloading && snapshot?.downloadProgress
        ? React.createElement(
            "div",
            { className: "dmt-field" },
            React.createElement(
              "span",
              { className: "dmt-label" },
              `${snapshot.downloadProgress.message ?? ""} (${snapshot.downloadProgress.percent ?? 0}%)`,
            ),
            React.createElement(
              "div",
              { className: "dmt-progress" },
              React.createElement("div", {
                className: "dmt-progress-fill",
                style: { width: `${snapshot.downloadProgress.percent ?? 10}%` },
              }),
            ),
          )
        : null,
      React.createElement(
        "div",
        { className: "dmt-row" },
        !isDownloading
          ? React.createElement(
              "button",
              {
                type: "button",
                className: "dmt-btn",
                disabled: busyAction !== null || draft.engine !== "cloudflared",
                onClick: () => {
                  void runAction("download", () => tunnelApi.installBinary());
                },
              },
              copy.downloadBinaryBtn,
            )
          : React.createElement(
              "button",
              {
                type: "button",
                className: "dmt-btn dmt-btn-danger",
                onClick: () => {
                  void runAction("cancel-download", () => tunnelApi.cancelBinaryInstall());
                },
              },
              copy.cancelDownloadBtn,
            ),
      ),
    ),

    React.createElement(LogDrawer, {
      entries: logs,
      copy,
      onRefresh: () => {
        void refreshState(false);
      },
    }),

    React.createElement(
      "section",
      { className: "dmt-card" },
      React.createElement("h3", { className: "dmt-card-title" }, copy.sectionDanger),
      React.createElement(
        "div",
        { className: "dmt-row" },
        React.createElement(
          "button",
          {
            type: "button",
            className: "dmt-btn dmt-btn-danger",
            disabled: busyAction !== null,
            onClick: () => {
              if (typeof window === "undefined" || window.confirm(copy.purgeConfirm)) {
                void runAction("purge", () => tunnelApi.purge());
              }
            },
          },
          copy.purgeBtn,
        ),
      ),
    ),
  );
}
