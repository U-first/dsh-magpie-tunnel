import React from "react";
import { DEFAULT_CONFIG } from "../../shared/defaults.js";
import { isActivePhase, isTransitioningPhase } from "../../shared/state-machine.js";
import type {
  BinaryStrategy,
  DomainProvisionRequest,
  LogEntry,
  PublicVerifyResult,
  TunnelConfig,
  TunnelEngineId,
  TunnelMode,
  TunnelProtocol,
  TunnelSnapshot,
} from "../../shared/types.js";
import { tunnelApi } from "../api.js";
import { formatUptime, type CopyDict } from "../i18n.js";
import { TunnelIcon } from "../icons.js";
import { DomainWizardCard } from "./DomainWizardCard.js";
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
  const [verifyResult, setVerifyResult] = React.useState<PublicVerifyResult | null>(null);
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

  const phase = snapshot?.phase ?? "stopped";
  const dlState = snapshot?.downloadProgress?.state ?? "idle";
  const isDownloading = dlState === "downloading" || dlState === "verifying";
  const isAuthorizingCf = snapshot?.cloudflareAuth?.phase === "authorizing";
  const fastPoll =
    isDownloading || isAuthorizingCf || isTransitioningPhase(phase) || busyAction !== null;

  React.useEffect(() => {
    void refreshState(true);
  }, [refreshState]);

  React.useEffect(() => {
    const timer = setInterval(() => {
      void refreshState(false);
    }, fastPoll ? 1_000 : 3_000);
    return () => clearInterval(timer);
  }, [refreshState, fastPoll]);

  const updateField = <K extends keyof TunnelConfig>(key: K, value: TunnelConfig[K]) => {
    dirtyRef.current = true;
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const runAction = async (
    actionKey: string,
    fn: () => Promise<{
      ok: boolean;
      error?: string;
      snapshot?: TunnelSnapshot;
      config?: TunnelConfig;
      publicVerify?: PublicVerifyResult;
    }>,
    successMsg?: string,
  ): Promise<boolean> => {
    setBusyAction(actionKey);
    setNotice(null);
    try {
      const res = await fn();
      if (res.snapshot) setSnapshot(res.snapshot);
      if (res.config) {
        dirtyRef.current = false;
        setDraft(res.config);
      }
      if (res.publicVerify) {
        setVerifyResult(res.publicVerify);
      }
      if (!res.ok && res.error) {
        setNotice({ kind: "error", text: res.error });
      } else if (res.ok && successMsg) {
        setNotice({ kind: "ok", text: successMsg });
      }
      const logsRes = await tunnelApi.getLogs(120);
      setLogs(logsRes.entries);
      return res.ok;
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : String(err) });
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyMagpieKey = async (): Promise<boolean> => {
    try {
      const res = await tunnelApi.revealMagpieKey();
      if (!res.ok || !res.magpieApiKey) {
        setNotice({ kind: "error", text: res.error ?? "Failed to read saved Magpie API key" });
        return false;
      }
      await navigator.clipboard.writeText(res.magpieApiKey);
      return true;
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : String(err) });
      return false;
    }
  };

  const active = isActivePhase(phase);
  const canCancelInstall = phase === "installing";
  const transitioning =
    (!canCancelInstall && isTransitioningPhase(phase)) ||
    (!canCancelInstall && busyAction === "toggle");
  const canDownloadManually =
    draft.engine === "cloudflared" ||
    (draft.engine === "libcfd" && Boolean(draft.libcfdReleaseUrl.trim()));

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
          React.createElement("span", {
            className: "dmt-dot",
            "data-phase": isDownloading && phase === "stopped" ? "installing" : phase,
          }),
          React.createElement(
            "strong",
            null,
            isDownloading && phase === "stopped"
              ? copy.phaseLabels.installing
              : copy.phaseLabels[phase],
          ),
        ),
        snapshot?.tunnelMode
          ? React.createElement("span", { className: "dmt-badge" }, snapshot.tunnelMode.toUpperCase())
          : null,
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
      (phase === "installing" || isDownloading) && snapshot?.downloadProgress
        ? React.createElement(
            "div",
            { className: "dmt-field" },
            React.createElement(
              "div",
              { className: "dmt-row" },
              React.createElement(
                "span",
                { className: "dmt-label" },
                `${snapshot.downloadProgress.message ?? ""} (${snapshot.downloadProgress.percent ?? 0}%)`,
              ),
              phase !== "installing"
                ? React.createElement(
                    "button",
                    {
                      type: "button",
                      className: "dmt-btn dmt-btn-danger",
                      onClick: () => {
                        void runAction("cancel-download", () => tunnelApi.cancelBinaryInstall());
                      },
                    },
                    copy.cancelDownloadBtn,
                  )
                : null,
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
              setVerifyResult(null);
              void runAction("toggle", () => (active ? tunnelApi.stop() : tunnelApi.start()));
            },
          },
          canCancelInstall ? copy.cancelDownloadBtn : active ? copy.stopBtn : copy.startBtn,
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
      snapshot?.preflight
        ? React.createElement(
            "div",
            { className: "dmt-field" },
            React.createElement("span", { className: "dmt-label" }, copy.sectionPreflight),
            ...snapshot.preflight.checks.map((c) =>
              React.createElement(
                "div",
                {
                  key: c.id,
                  className: `dmt-alert ${
                    c.status === "fail" ? "dmt-alert-error" : c.status === "pass" ? "dmt-alert-ok" : ""
                  }`,
                },
                React.createElement("strong", null, `[${c.status.toUpperCase()}] ${c.id}: `),
                c.message,
                c.detail ? React.createElement("div", { className: "dmt-label" }, c.detail) : null,
              ),
            ),
          )
        : null,
    ),

    React.createElement(MobileConnectCard, {
      publicUrl: snapshot?.publicUrl ?? null,
      hasMagpieApiKey: Boolean(snapshot?.hasMagpieApiKey),
      magpieApiKeyPreview: snapshot?.magpieApiKeyPreview ?? null,
      isRunning: phase === "running",
      busyAction,
      verifyResult,
      copy,
      onCopyMagpieKey: handleCopyMagpieKey,
      onVerifyPublic: () => {
        void runAction("verify-public", () => tunnelApi.verifyPublic());
      },
    }),

    React.createElement(DomainWizardCard, {
      auth: snapshot?.cloudflareAuth,
      initialHostname: draft.hostname,
      hasMagpieApiKey: Boolean(snapshot?.hasMagpieApiKey),
      magpieApiKeyPreview: snapshot?.magpieApiKeyPreview ?? null,
      busyAction,
      copy,
      onStartLogin: () => {
        void runAction("wizard-login", () => tunnelApi.startCloudflareLogin());
      },
      onCancelLogin: () => {
        void runAction("wizard-login-cancel", () => tunnelApi.cancelCloudflareLogin());
      },
      onClearAuth: () => {
        void runAction("wizard-auth-clear", () => tunnelApi.clearCloudflareAuth());
      },
      onProvision: (req: DomainProvisionRequest) => {
        void runAction(
          "wizard-provision",
          () => tunnelApi.provisionCloudflareDomain(req),
          copy.wizardProvisionSuccess,
        );
      },
      onSaveKey: (apiKey: string) =>
        runAction(
          "magpie-key-save",
          () => tunnelApi.saveConfig({ magpieApiKey: apiKey }),
          copy.magpieKeySavedOk,
        ),
      onDetectKey: () => {
        void runAction(
          "magpie-key-detect",
          () => tunnelApi.detectMagpieKey(),
          copy.magpieKeyDetectedOk,
        );
      },
      onClearKey: () => {
        void runAction(
          "magpie-key-clear",
          () => tunnelApi.saveConfig({ clearMagpieApiKey: true }),
          copy.magpieKeyClearedOk,
        );
      },
    }),

    React.createElement(
      "section",
      { className: "dmt-card" },
      React.createElement("h3", { className: "dmt-card-title" }, copy.sectionConfig),
      React.createElement(
        "label",
        { className: "dmt-field" },
        React.createElement("span", { className: "dmt-label" }, copy.fieldTunnelMode),
        React.createElement(
          "select",
          {
            className: "dmt-select",
            value: draft.tunnelMode,
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
              updateField("tunnelMode", e.target.value as TunnelMode),
          },
          React.createElement("option", { value: "named" }, copy.modeLabels.named),
          React.createElement("option", { value: "token" }, copy.modeLabels.token),
        ),
      ),
      React.createElement("div", { className: "dmt-alert" }, copy.modeHints[draft.tunnelMode]),
      React.createElement(
        "div",
        { className: "dmt-grid" },
        draft.tunnelMode === "token"
          ? React.createElement(
              "label",
              { className: "dmt-field" },
              React.createElement("span", { className: "dmt-label" }, copy.fieldTunnelToken),
              React.createElement("input", {
                className: "dmt-input",
                type: "password",
                autoComplete: "off",
                placeholder: snapshot?.hasTunnelToken
                  ? copy.tokenSavedHint
                  : copy.tokenPlaceholder,
                value: draft.tunnelToken,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  updateField("tunnelToken", e.target.value),
              }),
            )
          : null,
        draft.tunnelMode === "token"
          ? React.createElement(
              "label",
              { className: "dmt-field" },
              React.createElement("span", { className: "dmt-label" }, copy.fieldHostnameOptional),
              React.createElement("input", {
                className: "dmt-input",
                type: "text",
                placeholder: "magpie.example.com",
                value: draft.hostname,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  updateField("hostname", e.target.value),
              }),
            )
          : null,
        draft.tunnelMode === "named"
          ? React.createElement(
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
            )
          : null,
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
        draft.tunnelMode === "named"
          ? React.createElement(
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
            )
          : null,
        draft.tunnelMode === "named"
          ? React.createElement(
              "label",
              { className: "dmt-field" },
              React.createElement("span", { className: "dmt-label" }, copy.fieldCredentialsFile),
              React.createElement("input", {
                className: "dmt-input",
                type: "text",
                placeholder: "C:\\Users\\...\\.dsh\\magpie-tunnel\\credentials\\<name>.json",
                value: draft.credentialsFile,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  updateField("credentialsFile", e.target.value),
              }),
            )
          : null,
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
        draft.tunnelMode === "token" && snapshot?.hasTunnelToken
          ? React.createElement(
              "button",
              {
                type: "button",
                className: "dmt-btn",
                disabled: busyAction !== null,
                onClick: () => {
                  void runAction(
                    "clear-token",
                    () => tunnelApi.saveConfig({ clearTunnelToken: true }),
                    copy.savedMsg,
                  );
                },
              },
              copy.clearTokenBtn,
            )
          : null,
      ),
    ),

    React.createElement(
      "section",
      { className: "dmt-card" },
      React.createElement("h3", { className: "dmt-card-title" }, copy.sectionBinary),
      React.createElement(
        "label",
        { className: "dmt-checkbox" },
        React.createElement("input", {
          type: "checkbox",
          checked: draft.autoInstallBinary,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
            updateField("autoInstallBinary", e.target.checked),
        }),
        React.createElement("span", null, copy.fieldAutoInstallBinary),
      ),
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
            React.createElement("option", { value: "auto" }, "auto (Managed -> System PATH)"),
            React.createElement("option", { value: "managed" }, "managed (~/.dsh/magpie-tunnel/bin)"),
            React.createElement("option", { value: "system" }, "system (PATH / Custom)"),
          ),
        ),
        draft.engine === "cloudflared"
          ? React.createElement(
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
            )
          : null,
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
        draft.engine === "libcfd"
          ? React.createElement(
              "label",
              { className: "dmt-field" },
              React.createElement("span", { className: "dmt-label" }, copy.fieldLibcfdReleaseUrl),
              React.createElement("input", {
                className: "dmt-input",
                type: "text",
                placeholder: "https://api.github.com/repos/.../releases/latest",
                value: draft.libcfdReleaseUrl,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                  updateField("libcfdReleaseUrl", e.target.value),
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
      !snapshot?.binaryInfo?.resolvedPath &&
      !isDownloading &&
      dlState === "error" &&
      snapshot?.downloadProgress?.message
        ? React.createElement(
            "div",
            { className: "dmt-alert dmt-alert-error" },
            snapshot.downloadProgress.message,
          )
        : null,
      !snapshot?.binaryInfo?.resolvedPath &&
      !isDownloading &&
      draft.autoInstallBinary &&
      draft.binaryStrategy !== "system" &&
      canDownloadManually
        ? React.createElement("div", { className: "dmt-alert dmt-alert-ok" }, copy.binaryAutoProvisionHint)
        : null,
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
                disabled: busyAction !== null || !canDownloadManually,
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
                setVerifyResult(null);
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
