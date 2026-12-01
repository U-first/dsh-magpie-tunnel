import React from "react";
import type { CopyDict } from "../i18n.js";

export interface MagpieKeyCardProps {
  hasMagpieApiKey: boolean;
  magpieApiKeyPreview: string | null;
  busyAction: string | null;
  copy: CopyDict;
  asStep?: boolean;
  stepState?: "idle" | "active" | "done";
  stepTitle?: string;
  onSaveKey: (apiKey: string) => Promise<boolean>;
  onDetectKey: () => void;
  onClearKey: () => void;
}

export function MagpieKeyCard(props: MagpieKeyCardProps) {
  const {
    hasMagpieApiKey,
    magpieApiKeyPreview,
    busyAction,
    copy,
    asStep = false,
    stepState = "idle",
    stepTitle,
    onSaveKey,
    onDetectKey,
    onClearKey,
  } = props;

  const [keyInput, setKeyInput] = React.useState("");

  const handleSave = async () => {
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    const ok = await onSaveKey(trimmed);
    if (ok) {
      setKeyInput("");
    }
  };

  const statusBadge = React.createElement(
    "span",
    { className: `dmt-badge ${hasMagpieApiKey ? "dmt-badge-ok" : ""}` },
    React.createElement("span", {
      className: "dmt-dot",
      "data-phase": hasMagpieApiKey ? "running" : "stopped",
    }),
    React.createElement(
      "span",
      null,
      hasMagpieApiKey
        ? `${copy.magpieKeySavedBadge}${magpieApiKeyPreview ? ` (${magpieApiKeyPreview})` : ""}`
        : copy.magpieKeyUnsetBadge,
    ),
  );

  const headerNode = asStep
    ? React.createElement(
        "div",
        { className: "dmt-card-title" },
        React.createElement("div", { className: "dmt-step-title" }, stepTitle ?? copy.wizardStep3Title),
        statusBadge,
      )
    : React.createElement(
        "div",
        { className: "dmt-card-title" },
        React.createElement("span", null, copy.sectionMagpieKey),
        statusBadge,
      );

  return React.createElement(
    asStep ? "div" : "section",
    {
      className: asStep ? "dmt-step-box" : "dmt-card",
      ...(asStep ? { "data-state": hasMagpieApiKey ? "done" : stepState } : {}),
    },
    headerNode,
    React.createElement("div", { className: "dmt-helper" }, copy.magpieKeyIntro),
    React.createElement(
      "div",
      { className: "dmt-row" },
      React.createElement(
        "button",
        {
          type: "button",
          className: hasMagpieApiKey ? "dmt-btn" : "dmt-btn dmt-btn-primary",
          disabled: busyAction !== null,
          onClick: onDetectKey,
        },
        busyAction === "magpie-key-detect" ? copy.magpieKeyDetectingBtn : copy.magpieKeyDetectBtn,
      ),
      hasMagpieApiKey
        ? React.createElement(
            "button",
            {
              type: "button",
              className: "dmt-btn",
              disabled: busyAction !== null,
              onClick: onClearKey,
            },
            copy.magpieKeyClearBtn,
          )
        : null,
    ),
    React.createElement(
      "div",
      { className: "dmt-row" },
      React.createElement("input", {
        className: "dmt-input",
        style: { flex: "1 1 220px" },
        type: "password",
        autoComplete: "off",
        placeholder: hasMagpieApiKey ? copy.magpieKeySavedHint : copy.magpieKeyPlaceholder,
        value: keyInput,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => setKeyInput(e.target.value),
      }),
      React.createElement(
        "button",
        {
          type: "button",
          className: "dmt-btn",
          disabled: busyAction !== null || !keyInput.trim(),
          onClick: () => {
            void handleSave();
          },
        },
        busyAction === "magpie-key-save" ? copy.savingBtn : copy.magpieKeySaveBtn,
      ),
    ),
  );
}
