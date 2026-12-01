import React from "react";
import type {
  CloudflareAuthStatus,
  DomainProvisionRequest,
  TunnelEngineId,
  WorkerDeployRequest,
  WorkerDeployResult,
  WorkerInspectRequest,
  WorkerInspectResult,
} from "../../shared/types.js";
import type { CopyDict } from "../i18n.js";
import { readWizardDraft, updateWizardDraft } from "../wizard-draft.js";
import { MagpieKeyCard } from "./MagpieKeyCard.js";
import { WorkerDeploySteps } from "./WorkerDeploySteps.js";

export interface DomainWizardCardProps {
  engine: TunnelEngineId;
  configComplete: boolean;
  isRunning: boolean;
  auth: CloudflareAuthStatus | undefined;
  initialHostname: string;
  hasWorkerSecret: boolean;
  hasMagpieApiKey: boolean;
  magpieApiKeyPreview: string | null;
  workerInspect: WorkerInspectResult | null;
  workerDeploy: WorkerDeployResult | null;
  busyAction: string | null;
  copy: CopyDict;
  onInspectWorker: (req: WorkerInspectRequest) => Promise<boolean>;
  onDeployWorker: (req: WorkerDeployRequest) => Promise<boolean>;
  onStartLogin: () => void;
  onCancelLogin: () => void;
  onClearAuth: () => void;
  onProvision: (req: DomainProvisionRequest) => void;
  onSaveKey: (apiKey: string) => Promise<boolean>;
  onDetectKey: () => void;
  onClearKey: () => void;
}

export function DomainWizardCard(props: DomainWizardCardProps) {
  const {
    engine,
    configComplete,
    isRunning,
    auth,
    initialHostname,
    hasWorkerSecret,
    hasMagpieApiKey,
    magpieApiKeyPreview,
    workerInspect,
    workerDeploy,
    busyAction,
    copy,
    onInspectWorker,
    onDeployWorker,
    onStartLogin,
    onCancelLogin,
    onClearAuth,
    onProvision,
    onSaveKey,
    onDetectKey,
    onClearKey,
  } = props;

  const [activeTab, setActiveTabState] = React.useState<TunnelEngineId>(() => {
    const savedTab = readWizardDraft().activeTab;
    if (savedTab) return savedTab;
    return engine === "cloudflared" && Boolean(auth?.hasOriginCert) ? "cloudflared" : "worker-ws";
  });
  const setActiveTab = (tab: TunnelEngineId) => {
    setActiveTabState(tab);
    updateWizardDraft({ activeTab: tab });
  };
  const [hostname, setHostname] = React.useState(
    initialHostname.toLowerCase().endsWith(".workers.dev") ? "" : initialHostname,
  );
  const [tunnelName, setTunnelName] = React.useState("");
  const [overwriteDns, setOverwriteDns] = React.useState(true);
  const [copiedUrl, setCopiedUrl] = React.useState(false);

  React.useEffect(() => {
    if (!hostname && initialHostname && !initialHostname.toLowerCase().endsWith(".workers.dev")) {
      setHostname(initialHostname);
    }
  }, [initialHostname, hostname]);

  const phase = auth?.phase ?? "idle";
  const isAuthorizing = phase === "authorizing";
  const hasCert = Boolean(auth?.hasOriginCert);

  const authBadgeText = isAuthorizing
    ? copy.wizardAuthAuthorizing
    : hasCert
      ? auth?.certSource === "plugin"
        ? copy.wizardAuthPlugin
        : copy.wizardAuthSystem
      : phase === "error"
        ? copy.wizardAuthError
        : copy.wizardAuthIdle;

  const handleCopyLoginUrl = async () => {
    if (!auth?.loginUrl) return;
    try {
      await navigator.clipboard.writeText(auth.loginUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1_600);
    } catch {
      // Clipboard API unavailable
    }
  };

  const step1Done =
    activeTab === "worker-ws" ? Boolean(workerInspect?.ok) || hasWorkerSecret : hasCert;
  const step2Done = configComplete;
  const step3Done = hasMagpieApiKey;
  const step4Done = isRunning;

  const stepperNode = React.createElement(
    "div",
    { className: "dmt-stepper" },
    ...[
      { num: "1", label: copy.stepperStep1, state: step1Done ? "done" : "active" },
      { num: "2", label: copy.stepperStep2, state: step2Done ? "done" : step1Done ? "active" : "idle" },
      { num: "3", label: copy.stepperStep3, state: step3Done ? "done" : step2Done ? "active" : "idle" },
      { num: "4", label: copy.stepperStep4, state: step4Done ? "done" : step2Done ? "active" : "idle" },
    ].map((item) =>
      React.createElement(
        "div",
        { key: item.num, className: "dmt-stepper-item", "data-state": item.state },
        React.createElement("span", { className: "dmt-step-num" }, item.state === "done" ? "✓" : item.num),
        React.createElement("span", null, item.label),
      ),
    ),
  );

  const wizardBody = React.createElement(
    React.Fragment,
    null,
    stepperNode,

    activeTab === "worker-ws"
      ? React.createElement(WorkerDeploySteps, {
          initialHostname,
          hasWorkerSecret,
          inspectResult: workerInspect,
          deployResult: workerDeploy,
          busyAction,
          copy,
          onInspect: onInspectWorker,
          onDeploy: onDeployWorker,
        })
      : React.createElement(
          React.Fragment,
          null,
          React.createElement("div", { className: "dmt-alert" }, copy.wizardIntro),
          React.createElement(
            "div",
            { className: "dmt-step-box", "data-state": hasCert ? "done" : "active" },
            React.createElement(
              "div",
              { className: "dmt-card-title" },
              React.createElement("span", { className: "dmt-step-title" }, copy.wizardStep1Title),
              React.createElement(
                "span",
                { className: "dmt-badge" },
                React.createElement("span", {
                  className: "dmt-dot",
                  "data-phase": hasCert
                    ? "authorized"
                    : isAuthorizing
                      ? "authorizing"
                      : phase === "error"
                        ? "error"
                        : "stopped",
                }),
                React.createElement("span", null, authBadgeText),
              ),
            ),
            React.createElement(
              "div",
              { className: "dmt-row" },
              !isAuthorizing
                ? React.createElement(
                    "button",
                    {
                      type: "button",
                      className: hasCert ? "dmt-btn" : "dmt-btn dmt-btn-primary",
                      disabled: busyAction !== null,
                      onClick: onStartLogin,
                    },
                    hasCert ? copy.wizardReloginBtn : copy.wizardLoginBtn,
                  )
                : React.createElement(
                    "button",
                    {
                      type: "button",
                      className: "dmt-btn dmt-btn-danger",
                      disabled: busyAction !== null,
                      onClick: onCancelLogin,
                    },
                    copy.wizardCancelLoginBtn,
                  ),
              auth?.certSource === "plugin" && !isAuthorizing
                ? React.createElement(
                    "button",
                    {
                      type: "button",
                      className: "dmt-btn",
                      disabled: busyAction !== null,
                      onClick: onClearAuth,
                    },
                    copy.wizardClearAuthBtn,
                  )
                : null,
            ),
            auth?.loginUrl && isAuthorizing
              ? React.createElement(
                  "div",
                  { className: "dmt-alert dmt-alert-ok" },
                  React.createElement(
                    "div",
                    { className: "dmt-field" },
                    React.createElement("span", null, copy.wizardLoginUrlHint),
                    React.createElement(
                      "div",
                      { className: "dmt-row" },
                      React.createElement(
                        "a",
                        {
                          className: "dmt-btn dmt-btn-primary",
                          href: auth.loginUrl,
                          target: "_blank",
                          rel: "noreferrer noopener",
                        },
                        copy.wizardOpenLoginLink,
                      ),
                      React.createElement(
                        "button",
                        {
                          type: "button",
                          className: "dmt-btn",
                          onClick: () => {
                            void handleCopyLoginUrl();
                          },
                        },
                        copiedUrl ? copy.copiedBtn : copy.copyBtn,
                      ),
                    ),
                  ),
                )
              : null,
            auth?.error
              ? React.createElement("div", { className: "dmt-alert dmt-alert-error" }, auth.error)
              : null,
          ),

          React.createElement(
            "div",
            { className: "dmt-step-box", "data-state": configComplete ? "done" : hasCert ? "active" : "idle" },
            React.createElement("div", { className: "dmt-step-title" }, copy.wizardStep2Title),
            React.createElement(
              "div",
              { className: "dmt-grid" },
              React.createElement(
                "label",
                { className: "dmt-field" },
                React.createElement("span", { className: "dmt-label" }, copy.wizardHostnameLabel),
                React.createElement("input", {
                  className: "dmt-input",
                  type: "text",
                  placeholder: copy.wizardHostnamePlaceholder,
                  value: hostname,
                  onChange: (e: React.ChangeEvent<HTMLInputElement>) => setHostname(e.target.value),
                }),
              ),
              React.createElement(
                "label",
                { className: "dmt-field" },
                React.createElement("span", { className: "dmt-label" }, copy.wizardTunnelNameLabel),
                React.createElement("input", {
                  className: "dmt-input",
                  type: "text",
                  placeholder: copy.wizardTunnelNamePlaceholder,
                  value: tunnelName,
                  onChange: (e: React.ChangeEvent<HTMLInputElement>) => setTunnelName(e.target.value),
                }),
              ),
            ),
            React.createElement(
              "label",
              { className: "dmt-checkbox" },
              React.createElement("input", {
                type: "checkbox",
                checked: overwriteDns,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) => setOverwriteDns(e.target.checked),
              }),
              React.createElement("span", null, copy.wizardOverwriteDnsLabel),
            ),
            React.createElement(
              "div",
              { className: "dmt-row" },
              React.createElement(
                "button",
                {
                  type: "button",
                  className: "dmt-btn dmt-btn-primary",
                  disabled: busyAction !== null || !hasCert || !hostname.trim(),
                  onClick: () => {
                    onProvision({
                      hostname: hostname.trim(),
                      tunnelName: tunnelName.trim() || undefined,
                      overwriteDns,
                    });
                  },
                },
                busyAction === "wizard-provision"
                  ? copy.wizardProvisioningBtn
                  : copy.wizardProvisionBtn,
              ),
            ),
          ),
        ),

    React.createElement(MagpieKeyCard, {
      asStep: true,
      stepState: step2Done ? "active" : "idle",
      stepTitle: copy.wizardStep3Title,
      hasMagpieApiKey,
      magpieApiKeyPreview,
      busyAction,
      copy,
      onSaveKey,
      onDetectKey,
      onClearKey,
    }),

    React.createElement(
      "div",
      { className: "dmt-tabs" },
      React.createElement(
        "button",
        {
          type: "button",
          className: "dmt-tab",
          "data-active": activeTab === "worker-ws" ? "true" : "false",
          onClick: () => setActiveTab("worker-ws"),
        },
        copy.wizardTabWorker,
      ),
      React.createElement(
        "button",
        {
          type: "button",
          className: "dmt-tab",
          "data-active": activeTab === "cloudflared" ? "true" : "false",
          onClick: () => setActiveTab("cloudflared"),
        },
        copy.wizardTabCloudflared,
      ),
    ),
  );

  if (configComplete) {
    return React.createElement(
      "details",
      { className: "dmt-collapsible" },
      React.createElement(
        "summary",
        { className: "dmt-collapsible-summary" },
        React.createElement("span", null, copy.sectionWizardDoneSummary),
        React.createElement("span", { className: "dmt-badge dmt-badge-ok" }, `✓ ${copy.stepDoneBadge}`),
      ),
      React.createElement("div", { className: "dmt-collapsible-body" }, wizardBody),
    );
  }

  return React.createElement(
    "section",
    { className: "dmt-card" },
    React.createElement(
      "div",
      { className: "dmt-card-title" },
      React.createElement("span", null, copy.sectionDomainWizard),
      React.createElement("span", { className: "dmt-badge" }, copy.wizardBadgeNewUser),
    ),
    wizardBody,
  );
}
