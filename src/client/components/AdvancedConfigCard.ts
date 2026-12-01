import React from "react";
import type {
  TunnelConfig,
  TunnelMode,
  TunnelProtocol,
  TunnelSnapshot,
} from "../../shared/types.js";
import type { CopyDict } from "../i18n.js";

export interface AdvancedConfigCardProps {
  draft: TunnelConfig;
  snapshot: TunnelSnapshot | null;
  busyAction: string | null;
  copy: CopyDict;
  onUpdateField: <K extends keyof TunnelConfig>(key: K, value: TunnelConfig[K]) => void;
  onSave: () => void;
  onClearToken: () => void;
  onClearWorkerSecret: () => void;
}

export function AdvancedConfigCard(props: AdvancedConfigCardProps) {
  const {
    draft,
    snapshot,
    busyAction,
    copy,
    onUpdateField,
    onSave,
    onClearToken,
    onClearWorkerSecret,
  } = props;

  const isWorkerWs = draft.engine === "worker-ws";

  return React.createElement(
    "section",
    { className: "dmt-card" },
    React.createElement("h3", { className: "dmt-card-title" }, copy.sectionConfig),

    !isWorkerWs
      ? React.createElement(
          "label",
          { className: "dmt-field" },
          React.createElement("span", { className: "dmt-label" }, copy.fieldTunnelMode),
          React.createElement(
            "select",
            {
              className: "dmt-select",
              value: draft.tunnelMode,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                onUpdateField("tunnelMode", e.target.value as TunnelMode),
            },
            React.createElement("option", { value: "named" }, copy.modeLabels.named),
            React.createElement("option", { value: "token" }, copy.modeLabels.token),
          ),
        )
      : null,

    React.createElement(
      "div",
      { className: isWorkerWs ? "dmt-alert dmt-alert-ok" : "dmt-alert" },
      isWorkerWs ? copy.workerZeroBinaryNotice : copy.modeHints[draft.tunnelMode],
    ),

    React.createElement(
      "div",
      { className: "dmt-grid" },
      isWorkerWs
        ? React.createElement(
            "label",
            { className: "dmt-field" },
            React.createElement("span", { className: "dmt-label" }, copy.fieldWorkerUrl),
            React.createElement("input", {
              className: "dmt-input",
              type: "text",
              placeholder: "https://magpie.yourdomain.com",
              value: draft.workerUrl,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                onUpdateField("workerUrl", e.target.value),
            }),
          )
        : null,
      isWorkerWs
        ? React.createElement(
            "label",
            { className: "dmt-field" },
            React.createElement("span", { className: "dmt-label" }, copy.fieldWorkerSecret),
            React.createElement("input", {
              className: "dmt-input",
              type: "password",
              autoComplete: "off",
              placeholder: snapshot?.hasWorkerSecret
                ? copy.workerSecretSavedHint
                : copy.workerSecretPlaceholder,
              value: draft.workerSecret,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                onUpdateField("workerSecret", e.target.value),
            }),
          )
        : null,
      !isWorkerWs && draft.tunnelMode === "token"
        ? React.createElement(
            "label",
            { className: "dmt-field" },
            React.createElement("span", { className: "dmt-label" }, copy.fieldTunnelToken),
            React.createElement("input", {
              className: "dmt-input",
              type: "password",
              autoComplete: "off",
              placeholder: snapshot?.hasTunnelToken ? copy.tokenSavedHint : copy.tokenPlaceholder,
              value: draft.tunnelToken,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                onUpdateField("tunnelToken", e.target.value),
            }),
          )
        : null,
      !isWorkerWs && draft.tunnelMode === "token"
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
                onUpdateField("hostname", e.target.value),
            }),
          )
        : null,
      isWorkerWs || draft.tunnelMode === "named"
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
                onUpdateField("hostname", e.target.value),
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
            onUpdateField("originUrl", e.target.value),
        }),
      ),
      !isWorkerWs && draft.tunnelMode === "named"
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
                onUpdateField("tunnelId", e.target.value),
            }),
          )
        : null,
      !isWorkerWs && draft.tunnelMode === "named"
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
                onUpdateField("credentialsFile", e.target.value),
            }),
          )
        : null,
      !isWorkerWs
        ? React.createElement(
            "label",
            { className: "dmt-field" },
            React.createElement("span", { className: "dmt-label" }, copy.fieldProtocol),
            React.createElement(
              "select",
              {
                className: "dmt-select",
                value: draft.protocol,
                onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                  onUpdateField("protocol", e.target.value as TunnelProtocol),
              },
              React.createElement("option", { value: "http2" }, "http2 (Recommended)"),
              React.createElement("option", { value: "quic" }, "quic"),
              React.createElement("option", { value: "auto" }, "auto"),
            ),
          )
        : null,
      !isWorkerWs
        ? React.createElement(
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
                onUpdateField("metricsPort", Number(e.target.value) || 20241),
            }),
          )
        : null,
    ),

    React.createElement(
      "label",
      { className: "dmt-checkbox" },
      React.createElement("input", {
        type: "checkbox",
        checked: draft.autoStart,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
          onUpdateField("autoStart", e.target.checked),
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
          onUpdateField("allowInsecureOrigin", e.target.checked),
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
          onClick: onSave,
        },
        busyAction === "save" ? copy.savingBtn : copy.saveBtn,
      ),
      !isWorkerWs && draft.tunnelMode === "token" && snapshot?.hasTunnelToken
        ? React.createElement(
            "button",
            {
              type: "button",
              className: "dmt-btn",
              disabled: busyAction !== null,
              onClick: onClearToken,
            },
            copy.clearTokenBtn,
          )
        : null,
      isWorkerWs && snapshot?.hasWorkerSecret
        ? React.createElement(
            "button",
            {
              type: "button",
              className: "dmt-btn",
              disabled: busyAction !== null,
              onClick: onClearWorkerSecret,
            },
            copy.clearWorkerSecretBtn,
          )
        : null,
    ),
  );
}
