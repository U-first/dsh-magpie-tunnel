import React from "react";
import { DEFAULT_CONFIG } from "../../shared/defaults.js";
import { isActivePhase, isTransitioningPhase } from "../../shared/state-machine.js";
import type {
  DomainProvisionRequest,
  LogEntry,
  PublicVerifyResult,
  TunnelConfig,
  TunnelSnapshot,
  WorkerDeployRequest,
  WorkerDeployResult,
  WorkerInspectRequest,
  WorkerInspectResult,
} from "../../shared/types.js";
import { tunnelApi } from "../api.js";
import type { CopyDict } from "../i18n.js";
import { TunnelIcon } from "../icons.js";
import {
  clearWizardDraft,
  readWizardDraft,
  subscribeWizardDraft,
  updateWizardDraft,
} from "../wizard-draft.js";
import { AdvancedConfigCard } from "./AdvancedConfigCard.js";
import { DomainWizardCard } from "./DomainWizardCard.js";
import { EngineBinaryCard } from "./EngineBinaryCard.js";
import { LogDrawer } from "./LogDrawer.js";
import { MobileConnectCard } from "./MobileConnectCard.js";
import { StatusOverviewCard } from "./StatusOverviewCard.js";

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
  const initialWizardDraft = React.useMemo(() => readWizardDraft(), []);
  const [workerInspect, setWorkerInspect] = React.useState<WorkerInspectResult | null>(
    initialWizardDraft.inspectResult,
  );
  const [workerDeploy, setWorkerDeploy] = React.useState<WorkerDeployResult | null>(
    initialWizardDraft.deployResult,
  );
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
      if (stateRes.lastWorkerInspect?.ok) {
        setWorkerInspect((prev) => {
          if (prev?.ok) return prev;
          updateWizardDraft({ inspectResult: stateRes.lastWorkerInspect! });
          return stateRes.lastWorkerInspect!;
        });
      }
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
    return subscribeWizardDraft((nextDraft) => {
      setWorkerInspect(nextDraft.inspectResult);
      setWorkerDeploy(nextDraft.deployResult);
    });
  }, []);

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
      workerInspect?: WorkerInspectResult;
      workerDeploy?: WorkerDeployResult;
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
      if (res.workerInspect) {
        setWorkerInspect(res.workerInspect);
        if (res.workerInspect.ok) {
          updateWizardDraft({ inspectResult: res.workerInspect });
        }
      }
      if (res.workerDeploy) {
        setWorkerDeploy(res.workerDeploy);
        updateWizardDraft({ deployResult: res.workerDeploy });
      }
      if (!res.ok && res.error) {
        setNotice({ kind: "error", text: res.error });
      } else if (res.ok && successMsg) {
        setNotice({ kind: "ok", text: successMsg });
      }
      const logsRes = await tunnelApi.getLogs(120);
      setLogs(logsRes.entries);
      return Boolean(res.ok);
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : String(err) });
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const active = isActivePhase(phase);
  const canCancelInstall = phase === "installing" && isDownloading;
  const transitioning =
    busyAction !== null || (isTransitioningPhase(phase) && !canCancelInstall);
  const configComplete = Boolean(snapshot?.configComplete);

  const handleToggle = () => {
    if (canCancelInstall) {
      void runAction("cancel-download", () => tunnelApi.cancelBinaryInstall());
      return;
    }
    if (active) {
      void runAction("stop", () => tunnelApi.stop());
      return;
    }
    void runAction("start", () => tunnelApi.start());
  };

  const handleCopyMagpieKey = async (): Promise<boolean> => {
    setBusyAction("magpie-key-reveal");
    try {
      const res = await tunnelApi.revealMagpieKey();
      if (!res.ok || !res.magpieApiKey) {
        setNotice({ kind: "error", text: res.error ?? "Magpie API key unavailable" });
        return false;
      }
      await navigator.clipboard.writeText(res.magpieApiKey);
      return true;
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : String(err) });
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleDetectKey = () => {
    void runAction(
      "magpie-key-detect",
      () => tunnelApi.detectMagpieKey(),
      copy.magpieKeyDetectedOk,
    );
  };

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
          { className: `dmt-alert ${notice.kind === "error" ? "dmt-alert-error" : "dmt-alert-ok"}` },
          notice.text,
        )
      : null,

    React.createElement(StatusOverviewCard, {
      snapshot,
      phase,
      active,
      canCancelInstall,
      transitioning,
      isDownloading,
      cookieGate,
      copy,
      onToggle: handleToggle,
      onCancelDownload: () => {
        void runAction("cancel-download", () => tunnelApi.cancelBinaryInstall());
      },
    }),

    React.createElement(MobileConnectCard, {
      publicUrl: snapshot?.publicUrl ?? null,
      hasMagpieApiKey: Boolean(snapshot?.hasMagpieApiKey),
      magpieApiKeyPreview: snapshot?.magpieApiKeyPreview ?? null,
      isRunning: phase === "running",
      busyAction,
      verifyResult,
      copy,
      onCopyMagpieKey: handleCopyMagpieKey,
      onDetectKey: handleDetectKey,
      onVerifyPublic: () => {
        void runAction("verify-public", () => tunnelApi.verifyPublic());
      },
    }),

    React.createElement(DomainWizardCard, {
      engine: draft.engine,
      configComplete,
      isRunning: phase === "running",
      auth: snapshot?.cloudflareAuth,
      initialHostname: draft.hostname,
      hasWorkerSecret: Boolean(snapshot?.hasWorkerSecret),
      hasMagpieApiKey: Boolean(snapshot?.hasMagpieApiKey),
      magpieApiKeyPreview: snapshot?.magpieApiKeyPreview ?? null,
      workerInspect,
      workerDeploy,
      busyAction,
      copy,
      onInspectWorker: (req: WorkerInspectRequest) =>
        runAction("worker-inspect", () => tunnelApi.inspectCloudflareWorker(req)),
      onDeployWorker: (req: WorkerDeployRequest) =>
        runAction(
          "worker-deploy",
          () => tunnelApi.deployCloudflareWorker(req),
          copy.workerDeploySuccess,
        ),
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
      onDetectKey: handleDetectKey,
      onClearKey: () => {
        void runAction(
          "magpie-key-clear",
          () => tunnelApi.saveConfig({ clearMagpieApiKey: true }),
          copy.magpieKeyClearedOk,
        );
      },
    }),

    // All power-user configuration, diagnostics, logs, and reset controls collapsed by default
    React.createElement(
      "details",
      { className: "dmt-collapsible" },
      React.createElement(
        "summary",
        { className: "dmt-collapsible-summary" },
        React.createElement("span", null, copy.sectionAdvancedDrawer),
        React.createElement("span", { className: "dmt-label" }, copy.sectionAdvancedSubhint),
      ),
      React.createElement(
        "div",
        { className: "dmt-collapsible-body" },

        React.createElement(
          "section",
          { className: "dmt-card" },
          React.createElement("h3", { className: "dmt-card-title" }, copy.sectionPreflight),
          React.createElement(
            "div",
            { className: "dmt-row" },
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

        React.createElement(AdvancedConfigCard, {
          draft,
          snapshot,
          busyAction,
          copy,
          onUpdateField: updateField,
          onSave: () => {
            void runAction("save", () => tunnelApi.saveConfig(draft), copy.savedMsg);
          },
          onClearToken: () => {
            void runAction(
              "clear-token",
              () => tunnelApi.saveConfig({ clearTunnelToken: true }),
              copy.savedMsg,
            );
          },
          onClearWorkerSecret: () => {
            void runAction(
              "clear-worker-secret",
              () => tunnelApi.saveConfig({ clearWorkerSecret: true }),
              copy.savedMsg,
            );
          },
        }),

        React.createElement(EngineBinaryCard, {
          draft,
          snapshot,
          isDownloading,
          dlState,
          busyAction,
          copy,
          onUpdateField: updateField,
          onDownloadBinary: () => {
            void runAction("download", () => tunnelApi.installBinary());
          },
          onCancelDownload: () => {
            void runAction("cancel-download", () => tunnelApi.cancelBinaryInstall());
          },
        }),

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
                    clearWizardDraft();
                    setVerifyResult(null);
                    setWorkerInspect(null);
                    setWorkerDeploy(null);
                    void runAction("purge", () => tunnelApi.purge());
                  }
                },
              },
              copy.purgeBtn,
            ),
          ),
        ),
      ),
    ),
  );
}
