import React from "react";
import type { CopyDict } from "../i18n.js";

export interface MagpieKeyCardProps {
  hasMagpieApiKey: boolean;
  magpieApiKeyPreview: string | null;
  busyAction: string | null;
  copy: CopyDict;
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

  return React.createElement(
    "section",
    { className: "dmt-card" },
    React.createElement(
      "div",
      { className: "dmt-card-title" },
      React.createElement("span", null, copy.sectionMagpieKey),
      React.createElement(
        "span",
        { className: "dmt-badge" },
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
      ),
    ),
    React.createElement("div", { className: "dmt-alert" }, copy.magpieKeyIntro),
    React.createElement(
      "label",
      { className: "dmt-field" },
      React.createElement("span", { className: "dmt-label" }, copy.magpieKeyLabel),
      React.createElement("input", {
        className: "dmt-input",
        type: "password",
        autoComplete: "off",
        placeholder: hasMagpieApiKey ? copy.magpieKeySavedHint : copy.magpieKeyPlaceholder,
        value: keyInput,
        onChange: (e: React.ChangeEvent<HTMLInputElement>) => setKeyInput(e.target.value),
      }),
    ),
    React.createElement(
      "div",
      { className: "dmt-row" },
      React.createElement(
        "button",
        {
          type: "button",
          className: "dmt-btn dmt-btn-primary",
          disabled: busyAction !== null || !keyInput.trim(),
          onClick: () => {
            void handleSave();
          },
        },
        busyAction === "magpie-key-save" ? copy.savingBtn : copy.magpieKeySaveBtn,
      ),
      React.createElement(
        "button",
        {
          type: "button",
          className: "dmt-btn",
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
  );
}
