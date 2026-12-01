import React from "react";
import type { PublicVerifyResult } from "../../shared/types.js";
import type { CopyDict } from "../i18n.js";
import { buildQrSvgData } from "../qr.js";

export interface MobileConnectCardProps {
  publicUrl: string | null;
  hasMagpieApiKey: boolean;
  magpieApiKeyPreview: string | null;
  isRunning: boolean;
  busyAction: string | null;
  verifyResult: PublicVerifyResult | null;
  copy: CopyDict;
  onCopyMagpieKey: () => Promise<boolean>;
  onDetectKey: () => void;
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
    hasMagpieApiKey,
    magpieApiKeyPreview,
    isRunning,
    busyAction,
    verifyResult,
    copy,
    onCopyMagpieKey,
    onDetectKey,
    onVerifyPublic,
  } = props;

  const [copiedKey, setCopiedKey] = React.useState(false);
  const baseUrl = publicUrl ? `${publicUrl}/v1` : null;
  const qrData = React.useMemo(() => (baseUrl ? buildQrSvgData(baseUrl) : null), [baseUrl]);

  if (!publicUrl || !baseUrl) return null;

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
      isRunning
        ? React.createElement(
            "button",
            {
              type: "button",
              className: "dmt-btn",
              disabled: busyAction !== null,
              onClick: onVerifyPublic,
            },
            busyAction === "verify-public" ? copy.mobileVerifyingBtn : copy.mobileVerifyBtn,
          )
        : null,
    ),

    React.createElement("div", { className: "dmt-helper" }, copy.mobileClientTip),

    React.createElement(
      "div",
      { className: "dmt-connect-layout" },
      React.createElement(
        "div",
        { className: "dmt-connect-fields" },
        React.createElement(CopyRow, { label: copy.mobileBaseUrl, value: baseUrl, copy }),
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
                    className: "dmt-btn dmt-btn-primary",
                    disabled: busyAction !== null,
                    onClick: () => {
                      void handleCopyKey();
                    },
                  },
                  copiedKey ? copy.copiedBtn : copy.mobileApiKeyCopyBtn,
                ),
              ),
            )
          : React.createElement(
              "div",
              { className: "dmt-alert dmt-alert-warn" },
              React.createElement(
                "div",
                { className: "dmt-row" },
                React.createElement("span", { style: { flex: "1 1 220px" } }, copy.mobileApiKeyUnsetHint),
                React.createElement(
                  "button",
                  {
                    type: "button",
                    className: "dmt-btn dmt-btn-primary",
                    disabled: busyAction !== null,
                    onClick: onDetectKey,
                  },
                  busyAction === "magpie-key-detect"
                    ? copy.magpieKeyDetectingBtn
                    : copy.magpieKeyDetectBtn,
                ),
              ),
            ),
      ),

      qrData
        ? React.createElement(
            "div",
            { className: "dmt-qr-box" },
            React.createElement(
              "svg",
              {
                className: "dmt-qr-svg",
                viewBox: `0 0 ${qrData.viewBox} ${qrData.viewBox}`,
                role: "img",
                "aria-label": copy.mobileQrCaption,
                shapeRendering: "crispEdges",
              },
              React.createElement("rect", {
                width: qrData.viewBox,
                height: qrData.viewBox,
                fill: "#ffffff",
              }),
              React.createElement("path", {
                d: qrData.path,
                fill: "#111827",
              }),
            ),
            React.createElement("span", { className: "dmt-qr-caption" }, copy.mobileQrCaption),
          )
        : null,
    ),

    verifyResult
      ? React.createElement(
          "div",
          {
            className: `dmt-alert ${verifyResult.ok ? "dmt-alert-ok" : "dmt-alert-error"}`,
          },
          React.createElement("strong", null, verifyResult.ok ? "✓ " : "✕ "),
          `${verifyResult.detail} (${verifyResult.latencyMs}ms)`,
        )
      : null,

    React.createElement("div", { className: "dmt-helper" }, copy.mobileSecurityHint),
  );
}
