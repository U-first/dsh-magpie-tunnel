import React from "react";
import type { CloudflareAuthStatus, DomainProvisionRequest } from "../../shared/types.js";
import type { CopyDict } from "../i18n.js";
import { MagpieKeyCard } from "./MagpieKeyCard.js";

export interface DomainWizardCardProps {
  auth: CloudflareAuthStatus | undefined;
  initialHostname: string;
  hasMagpieApiKey: boolean;
  magpieApiKeyPreview: string | null;
  busyAction: string | null;
  copy: CopyDict;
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
    auth,
    initialHostname,
    hasMagpieApiKey,
    magpieApiKeyPreview,
    busyAction,
    copy,
    onStartLogin,
    onCancelLogin,
    onClearAuth,
    onProvision,
    onSaveKey,
    onDetectKey,
    onClearKey,
  } = props;

  const [hostname, setHostname] = React.useState(initialHostname);
  const [tunnelName, setTunnelName] = React.useState("");
  const [overwriteDns, setOverwriteDns] = React.useState(true);
  const [copiedUrl, setCopiedUrl] = React.useState(false);

  React.useEffect(() => {
    if (!hostname && initialHostname) {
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

  return React.createElement(
    "section",
    { className: "dmt-card" },
    React.createElement(
      "div",
      { className: "dmt-card-title" },
      React.createElement("span", null, copy.sectionDomainWizard),
      React.createElement("span", { className: "dmt-badge" }, copy.wizardBadgeNewUser),
    ),
    React.createElement("div", { className: "dmt-alert" }, copy.wizardIntro),

    React.createElement(
      "div",
      { className: "dmt-step-box" },
      React.createElement("div", { className: "dmt-step-title" }, copy.wizardStep1Title),
      React.createElement(
        "div",
        { className: "dmt-row" },
        React.createElement(
          "span",
          { className: "dmt-badge" },
          React.createElement("span", { className: "dmt-dot", "data-phase": phase }),
          React.createElement("span", null, authBadgeText),
        ),
        !isAuthorizing
          ? React.createElement(
              "button",
              {
                type: "button",
                className: `dmt-btn ${hasCert ? "" : "dmt-btn-primary"}`,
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
      isAuthorizing && auth?.loginUrl
        ? React.createElement(
            "div",
            { className: "dmt-field" },
            React.createElement("span", { className: "dmt-label" }, copy.wizardLoginUrlHint),
            React.createElement(
              "div",
              { className: "dmt-code-box" },
              React.createElement(
                "a",
                {
                  className: "dmt-link",
                  href: auth.loginUrl,
                  target: "_blank",
                  rel: "noreferrer noopener",
                },
                auth.loginUrl,
              ),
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
      { className: "dmt-step-box" },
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

    React.createElement(MagpieKeyCard, {
      asStep: true,
      stepTitle: copy.wizardStep3Title,
      hasMagpieApiKey,
      magpieApiKeyPreview,
      busyAction,
      copy,
      onSaveKey,
      onDetectKey,
      onClearKey,
    }),
  );
}
