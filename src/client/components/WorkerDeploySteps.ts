import React from "react";
import type {
  WorkerDeployRequest,
  WorkerDeployResult,
  WorkerInspectRequest,
  WorkerInspectResult,
} from "../../shared/types.js";
import type { CopyDict } from "../i18n.js";
import {
  clearWizardApiToken,
  readWizardDraft,
  subscribeWizardDraft,
  updateWizardDraft,
} from "../wizard-draft.js";

const CF_API_TOKENS_URL = "https://dash.cloudflare.com/profile/api-tokens";

function isWorkersDevUrl(host: string): boolean {
  const cleaned = host.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0] ?? "";
  return cleaned === "workers.dev" || cleaned.endsWith(".workers.dev");
}

export interface WorkerDeployStepsProps {
  initialHostname: string;
  hasWorkerSecret: boolean;
  inspectResult: WorkerInspectResult | null;
  deployResult: WorkerDeployResult | null;
  busyAction: string | null;
  copy: CopyDict;
  onInspect: (req: WorkerInspectRequest) => Promise<boolean>;
  onDeploy: (req: WorkerDeployRequest) => Promise<boolean>;
}

export function WorkerDeploySteps(props: WorkerDeployStepsProps) {
  const {
    initialHostname,
    hasWorkerSecret,
    inspectResult,
    deployResult,
    busyAction,
    copy,
    onInspect,
    onDeploy,
  } = props;

  // Never backfill a previously deployed `*.workers.dev` hostname into the custom domain input.
  const initialCustomHost = isWorkersDevUrl(initialHostname) ? "" : initialHostname;
  const savedDraft = React.useMemo(() => readWizardDraft(), []);

  const [apiToken, setApiTokenState] = React.useState(() => savedDraft.apiToken);
  const [accountId, setAccountIdState] = React.useState(() => savedDraft.accountId);
  const [scriptName, setScriptNameState] = React.useState(
    () => savedDraft.scriptName || "dsh-magpie-tunnel",
  );
  const [hostname, setHostnameState] = React.useState(
    () => savedDraft.hostname || initialCustomHost,
  );
  const [rotateSecret, setRotateSecretState] = React.useState(() => savedDraft.rotateSecret);

  const setApiToken = React.useCallback((value: string) => {
    setApiTokenState(value);
    updateWizardDraft({ apiToken: value });
  }, []);

  const setAccountId = React.useCallback((value: string) => {
    setAccountIdState(value);
    updateWizardDraft({ accountId: value });
  }, []);

  const setScriptName = React.useCallback((value: string) => {
    setScriptNameState(value);
    updateWizardDraft({ scriptName: value });
  }, []);

  const setHostname = React.useCallback((value: string) => {
    setHostnameState(value);
    updateWizardDraft({ hostname: value });
  }, []);

  const setRotateSecret = React.useCallback((value: boolean) => {
    setRotateSecretState(value);
    updateWizardDraft({ rotateSecret: value });
  }, []);

  // Keep local inputs synchronized across concurrent mounts and on Purge/reset.
  React.useEffect(() => {
    return subscribeWizardDraft((nextDraft) => {
      setApiTokenState((prev) => (prev === nextDraft.apiToken ? prev : nextDraft.apiToken));
      setAccountIdState((prev) => (prev === nextDraft.accountId ? prev : nextDraft.accountId));
      const nextScript = nextDraft.scriptName || "dsh-magpie-tunnel";
      setScriptNameState((prev) => (prev === nextScript ? prev : nextScript));
      setHostnameState((prev) => (prev === nextDraft.hostname ? prev : nextDraft.hostname));
      setRotateSecretState((prev) => (prev === nextDraft.rotateSecret ? prev : nextDraft.rotateSecret));
    });
  }, []);

  React.useEffect(() => {
    if (!hostname && initialHostname && !isWorkersDevUrl(initialHostname)) {
      setHostname(initialHostname);
    }
  }, [initialHostname, hostname, setHostname]);

  React.useEffect(() => {
    if (inspectResult?.selectedAccountId && !accountId) {
      setAccountId(inspectResult.selectedAccountId);
    }
  }, [inspectResult, accountId, setAccountId]);

  const accounts = inspectResult?.accounts ?? [];
  const zones = inspectResult?.zones ?? [];
  const existingWorkerDomains = inspectResult?.existingWorkerDomains ?? [];
  const recommendedHostnames =
    inspectResult?.recommendedHostnames && inspectResult.recommendedHostnames.length > 0
      ? inspectResult.recommendedHostnames
      : zones.map((z) => `magpie.${z.name}`);

  // Auto-recommend the safest conflict-free hostname when active Cloudflare zones or
  // previously bound Worker domains are detected.
  const autoPickedRef = React.useRef(false);
  React.useEffect(() => {
    if (inspectResult?.ok && !autoPickedRef.current && !hostname) {
      const preferred = existingWorkerDomains[0] ?? recommendedHostnames[0];
      if (preferred) {
        autoPickedRef.current = true;
        setHostname(preferred);
      }
    }
  }, [inspectResult, hostname, existingWorkerDomains, recommendedHostnames]);

  const step1Done = Boolean(inspectResult?.ok);
  const step2Done = hasWorkerSecret;
  const canInspect = busyAction === null && Boolean(apiToken.trim());
  const canDeploy = busyAction === null && Boolean(apiToken.trim());

  const handleDeploy = async (overrideHostname?: string) => {
    const cleanedHost = (overrideHostname ?? hostname).trim();
    if (overrideHostname !== undefined) {
      setHostname(cleanedHost);
    }
    const ok = await onDeploy({
      apiToken: apiToken.trim(),
      accountId: accountId.trim() || undefined,
      scriptName: scriptName.trim() || undefined,
      hostname: cleanedHost && !isWorkersDevUrl(cleanedHost) ? cleanedHost : undefined,
      rotateSecret,
    });
    if (ok) {
      // Clear one-shot Cloudflare API Token from browser memory immediately after success.
      clearWizardApiToken();
      setApiTokenState("");
    }
  };

  // Deduplicated quick-pick chips: existing reusable Worker domains first, then conflict-free suggestions.
  const quickPickChips: Array<{ host: string; kind: "reuse" | "recommended" }> = [];
  const seenQuickPick = new Set<string>();
  for (const h of existingWorkerDomains) {
    const key = h.trim().toLowerCase();
    if (key && !seenQuickPick.has(key)) {
      seenQuickPick.add(key);
      quickPickChips.push({ host: h, kind: "reuse" });
    }
  }
  for (const h of recommendedHostnames) {
    const key = h.trim().toLowerCase();
    if (key && !seenQuickPick.has(key)) {
      seenQuickPick.add(key);
      quickPickChips.push({ host: h, kind: "recommended" });
    }
  }

  return React.createElement(
    React.Fragment,
    null,

    // Step 1: Connect Cloudflare Account
    React.createElement(
      "div",
      {
        className: "dmt-step-box",
        "data-state": step1Done ? "done" : hasWorkerSecret ? "done" : "active",
      },
      React.createElement(
        "div",
        { className: "dmt-card-title" },
        React.createElement("span", { className: "dmt-step-title" }, copy.workerStep1Title),
        step1Done
          ? React.createElement("span", { className: "dmt-badge dmt-badge-ok" }, `✓ ${copy.stepDoneBadge}`)
          : hasWorkerSecret
            ? React.createElement("span", { className: "dmt-badge dmt-badge-ok" }, copy.workerConfiguredBadge)
            : null,
      ),
      React.createElement("div", { className: "dmt-helper" }, copy.workerStep1Guide),
      React.createElement(
        "div",
        { className: "dmt-row" },
        React.createElement(
          "a",
          {
            className: "dmt-btn",
            href: CF_API_TOKENS_URL,
            target: "_blank",
            rel: "noreferrer noopener",
          },
          `↗ ${copy.workerTokenCreateLink}`,
        ),
      ),
      React.createElement("div", { className: "dmt-helper" }, copy.workerTokenPermissionsHint),
      React.createElement(
        "label",
        { className: "dmt-field" },
        React.createElement("span", { className: "dmt-label" }, copy.workerApiTokenLabel),
        React.createElement("input", {
          className: "dmt-input",
          type: "password",
          autoComplete: "off",
          placeholder: copy.workerApiTokenPlaceholder,
          value: apiToken,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setApiToken(e.target.value),
        }),
      ),
      React.createElement(
        "div",
        { className: "dmt-row" },
        React.createElement(
          "button",
          {
            type: "button",
            className: step1Done ? "dmt-btn" : "dmt-btn dmt-btn-primary",
            disabled: !canInspect,
            onClick: () => {
              void onInspect({
                apiToken: apiToken.trim(),
                accountId: accountId.trim() || undefined,
              });
            },
          },
          busyAction === "worker-inspect" ? copy.workerInspectingBtn : copy.workerInspectBtn,
        ),
      ),
      accounts.length > 1
        ? React.createElement(
            "label",
            { className: "dmt-field" },
            React.createElement("span", { className: "dmt-label" }, copy.workerAccountLabel),
            React.createElement(
              "select",
              {
                className: "dmt-select",
                value: accountId || inspectResult?.selectedAccountId || "",
                onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setAccountId(e.target.value),
              },
              ...accounts.map((acc) =>
                React.createElement("option", { key: acc.id, value: acc.id }, `${acc.name} (${acc.id})`),
              ),
            ),
          )
        : null,
      inspectResult?.ok
        ? React.createElement(
            "div",
            { className: "dmt-alert dmt-alert-ok" },
            `${copy.workerSubdomainDetected}: ${
              inspectResult.workersSubdomain
                ? `*.${inspectResult.workersSubdomain}.workers.dev`
                : copy.workerSubdomainAutoActivate
            }` +
              (zones.length > 0
                ? ` · ${copy.workerAvailableZonesLabel}: ${zones.map((z) => z.name).join(", ")}`
                : ""),
          )
        : null,
    ),

    // Step 2: Pick URL & One-Click Deploy
    React.createElement(
      "div",
      {
        className: "dmt-step-box",
        "data-state": step2Done ? "done" : step1Done ? "active" : "idle",
      },
      React.createElement(
        "div",
        { className: "dmt-card-title" },
        React.createElement("span", { className: "dmt-step-title" }, copy.workerStep2Title),
        step2Done
          ? React.createElement("span", { className: "dmt-badge dmt-badge-ok" }, `✓ ${copy.stepDoneBadge}`)
          : null,
      ),
      React.createElement("div", { className: "dmt-helper" }, copy.workerStep2Guide),

      quickPickChips.length > 0 || inspectResult?.ok
        ? React.createElement(
            "div",
            { className: "dmt-field" },
            React.createElement("span", { className: "dmt-label" }, copy.workerQuickPickLabel),
            React.createElement(
              "div",
              { className: "dmt-row" },
              ...quickPickChips.map(({ host, kind }) => {
                const selected = hostname.trim().toLowerCase() === host.toLowerCase();
                const prefix = kind === "reuse" ? "✅" : "✨";
                const hint =
                  kind === "reuse" ? copy.workerQuickPickReuseHint : copy.workerQuickPickCustomHint;
                return React.createElement(
                  "button",
                  {
                    key: host,
                    type: "button",
                    className: "dmt-chip",
                    "data-selected": selected ? "true" : "false",
                    onClick: () => setHostname(host),
                  },
                  `${prefix} ${host}（${hint}）`,
                );
              }),
              React.createElement(
                "button",
                {
                  type: "button",
                  className: "dmt-chip",
                  "data-selected": hostname.trim() === "" ? "true" : "false",
                  onClick: () => setHostname(""),
                },
                `🆓 ${copy.workerQuickPickFreeChip}`,
              ),
            ),
          )
        : null,

      React.createElement(
        "label",
        { className: "dmt-field" },
        React.createElement("span", { className: "dmt-label" }, copy.workerHostnameLabel),
        React.createElement("input", {
          className: "dmt-input",
          type: "text",
          list: quickPickChips.length > 0 ? "dmt-cf-zone-suggestions" : undefined,
          placeholder: copy.workerHostnamePlaceholder,
          value: hostname,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setHostname(e.target.value),
        }),
        quickPickChips.length > 0
          ? React.createElement(
              "datalist",
              { id: "dmt-cf-zone-suggestions" },
              ...quickPickChips.map(({ host }) =>
                React.createElement("option", { key: host, value: host }),
              ),
            )
          : null,
      ),

      React.createElement(
        "details",
        { className: "dmt-collapsible" },
        React.createElement(
          "summary",
          { className: "dmt-collapsible-summary", style: { padding: "8px 12px", fontSize: "12px" } },
          copy.workerAdvancedOptionsLabel,
        ),
        React.createElement(
          "div",
          { className: "dmt-collapsible-body" },
          React.createElement(
            "label",
            { className: "dmt-field" },
            React.createElement("span", { className: "dmt-label" }, copy.workerScriptNameLabel),
            React.createElement("input", {
              className: "dmt-input",
              type: "text",
              placeholder: "dsh-magpie-tunnel",
              value: scriptName,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => setScriptName(e.target.value),
            }),
          ),
          hasWorkerSecret
            ? React.createElement(
                "label",
                { className: "dmt-checkbox" },
                React.createElement("input", {
                  type: "checkbox",
                  checked: rotateSecret,
                  onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                    setRotateSecret(e.target.checked),
                }),
                React.createElement("span", null, copy.workerRotateSecretLabel),
              )
            : null,
        ),
      ),

      step1Done && !apiToken.trim() && !step2Done
        ? React.createElement("div", { className: "dmt-helper" }, copy.workerTokenRepasteHint)
        : null,

      React.createElement(
        "div",
        { className: "dmt-row" },
        React.createElement(
          "button",
          {
            type: "button",
            className: "dmt-btn dmt-btn-primary",
            disabled: !canDeploy,
            onClick: () => {
              void handleDeploy();
            },
          },
          busyAction === "worker-deploy" ? copy.workerDeployingBtn : copy.workerDeployBtn,
        ),
        deployResult?.subdomainSetupUrl
          ? React.createElement(
              "a",
              {
                className: "dmt-btn",
                href: deployResult.subdomainSetupUrl,
                target: "_blank",
                rel: "noreferrer noopener",
              },
              `↗ ${copy.workerSubdomainSetupBtn}`,
            )
          : null,
      ),

      deployResult && deployResult.steps.length > 0
        ? React.createElement(
            "div",
            {
              className: `dmt-alert ${deployResult.ok ? "dmt-alert-ok" : "dmt-alert-error"}`,
            },
            React.createElement(
              "div",
              { className: "dmt-step-list" },
              ...deployResult.steps.map((s, idx) => {
                const icon =
                  s.status === "pending" ? "⏳" : s.ok ? "✓" : "✕";
                return React.createElement(
                  "div",
                  { key: `${s.id}-${idx}` },
                  `${icon} ${s.message}`,
                );
              }),
            ),
            deployResult.dnsConflict
              ? React.createElement(
                  "div",
                  { className: "dmt-row", style: { marginTop: "8px" } },
                  React.createElement(
                    "button",
                    {
                      type: "button",
                      className: "dmt-btn dmt-btn-primary",
                      disabled: !canDeploy,
                      onClick: () => {
                        void handleDeploy(deployResult.dnsConflict!.suggestedHostname);
                      },
                    },
                    `✨ ${copy.workerDnsConflictUseSuggestedBtn} (${deployResult.dnsConflict.suggestedHostname})`,
                  ),
                  React.createElement(
                    "a",
                    {
                      className: "dmt-btn",
                      href: deployResult.dnsConflict.dnsManageUrl,
                      target: "_blank",
                      rel: "noreferrer noopener",
                    },
                    `↗ ${copy.workerDnsManageBtn}`,
                  ),
                )
              : null,
          )
        : null,
    ),
  );
}
