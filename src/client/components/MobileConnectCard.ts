import React from "react";
import type { PublicVerifyResult, TunnelMode } from "../../shared/types.js";
import type { CopyDict } from "../i18n.js";

export interface MobileConnectCardProps {
  publicUrl: string | null;
  tunnelMode?: TunnelMode;
  hasMagpieApiKey: boolean;
  magpieApiKeyPreview: string | null;
  isRunning: boolean;
  busyAction: string | null;
  verifyResult: PublicVerifyResult | null;
  copy: CopyDict;
  onCopyMagpieKey: () => Promise<boolean>;
  onVerifyPublic: () => void;
}

function CopyRow(props: { label: string; value: string; copy: CopyDict }) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(props.value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1_600);
    } catch {
      // Clipboard API unavailable in restricted context.
    }
  };

  return React.createElement(
    "div",
    { className: "dmt-field" },
    React.createElement("span", { className: "dmt-label" }, props.label),
    React.createElement(
      "div",
      { className: "dmt-code-box" },
      React.createElement("span", null, props.value),
      React.createElement(
        "button",
        {
          type: "button",
          className: "dmt-btn",
          onClick: () => {
            void handleCopy();
          },
        },
        copied ? props.copy.copiedBtn : props.copy.copyBtn,
      ),
    ),
  );
}

export function MobileConnectCard(props: MobileConnectCardProps) {
  const {
    publicUrl,
    tunnelMode,
    hasMagpieApiKey,
    magpieApiKeyPreview,
    isRunning,
    busyAction,
    verifyResult,
    copy,
    onCopyMagpieKey,
    onVerifyPublic,
  } = props;

  const [copiedKey, setCopiedKey] = React.useState(false);

  if (!publicUrl) return null;

  const baseUrl = `${publicUrl}/v1`;
  const modelsUrl = `${publicUrl}/v1/models`;

  const handleCopyKey = async () => {
    const ok = await onCopyMagpieKey();
    if (ok) {
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 1_800);
    }
  };

  return React.createElement(
    "section",
    { className: "dmt-card" },
    React.createElement(
      "div",
      { className: "dmt-card-title" },
      React.createElement("span", null, copy.sectionMobile),
      tunnelMode === "quick"
        ? React.createElement("span", { className: "dmt-badge" }, copy.mobileQuickBadge)
        : null,
    ),
    React.createElement(CopyRow, { label: copy.mobileBaseUrl, value: baseUrl, copy }),
    React.createElement(CopyRow, { label: copy.mobileModelsUrl, value: modelsUrl, copy }),
    hasMagpieApiKey
      ? React.createElement(
          "div",
          { className: "dmt-field" },
          React.createElement("span", { className: "dmt-label" }, copy.mobileApiKeyLabel),
          React.createElement(
            "div",
            { className: "dmt-code-box" },
            React.createElement("span", null, magpieApiKeyPreview ?? "••••••••"),
            React.createElement(
              "button",
              {
                type: "button",
                className: "dmt-btn",
                disabled: busyAction !== null,
                onClick: () => {
                  void handleCopyKey();
                },
              },
              copiedKey ? copy.copiedBtn : copy.mobileApiKeyCopyBtn,
            ),
          ),
        )
      : React.createElement("div", { className: "dmt-alert" }, copy.mobileApiKeyUnsetHint),
    isRunning
      ? React.createElement(
          "div",
          { className: "dmt-row" },
          React.createElement(
            "button",
            {
              type: "button",
              className: "dmt-btn",
              disabled: busyAction !== null,
              onClick: onVerifyPublic,
            },
            busyAction === "verify-public" ? copy.mobileVerifyingBtn : copy.mobileVerifyBtn,
          ),
        )
      : null,
    verifyResult
      ? React.createElement(
          "div",
          {
            className: `dmt-alert ${verifyResult.ok ? "dmt-alert-ok" : "dmt-alert-error"}`,
          },
          React.createElement("strong", null, verifyResult.ok ? "[PASS] " : "[FAIL] "),
          `${verifyResult.detail} (${verifyResult.latencyMs}ms)`,
        )
      : null,
    React.createElement("div", { className: "dmt-alert" }, copy.mobileSecurityHint),
  );
}
