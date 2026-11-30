import React from "react";
import type { TunnelMode } from "../../shared/types.js";
import type { CopyDict } from "../i18n.js";

export interface MobileConnectCardProps {
  publicUrl: string | null;
  tunnelMode?: TunnelMode;
  copy: CopyDict;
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
  const { publicUrl, tunnelMode, copy } = props;
  if (!publicUrl) return null;

  const baseUrl = `${publicUrl}/v1`;
  const modelsUrl = `${publicUrl}/v1/models`;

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
    React.createElement("div", { className: "dmt-alert" }, copy.mobileSecurityHint),
  );
}
