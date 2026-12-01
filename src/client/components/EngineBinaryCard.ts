import React from "react";
import type {
  BinaryStrategy,
  TunnelConfig,
  TunnelEngineId,
  TunnelSnapshot,
} from "../../shared/types.js";
import type { CopyDict } from "../i18n.js";

export interface EngineBinaryCardProps {
  draft: TunnelConfig;
  snapshot: TunnelSnapshot | null;
  isDownloading: boolean;
  dlState: string;
  busyAction: string | null;
  copy: CopyDict;
  onUpdateField: <K extends keyof TunnelConfig>(key: K, value: TunnelConfig[K]) => void;
  onDownloadBinary: () => void;
  onCancelDownload: () => void;
}

export function EngineBinaryCard(props: EngineBinaryCardProps) {
  const {
    draft,
    snapshot,
    isDownloading,
    dlState,
    busyAction,
    copy,
    onUpdateField,
    onDownloadBinary,
    onCancelDownload,
  } = props;

  const isWorkerWs = draft.engine === "worker-ws";
  const canDownloadManually = draft.engine === "cloudflared";

  return React.createElement(
    "section",
    { className: "dmt-card" },
    React.createElement("h3", { className: "dmt-card-title" }, copy.sectionBinary),

    !isWorkerWs
      ? React.createElement(
          "label",
          { className: "dmt-checkbox" },
          React.createElement("input", {
            type: "checkbox",
            checked: draft.autoInstallBinary,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
              onUpdateField("autoInstallBinary", e.target.checked),
          }),
          React.createElement("span", null, copy.fieldAutoInstallBinary),
        )
      : null,

    React.createElement(
      "div",
      { className: "dmt-grid" },
      React.createElement(
        "label",
        { className: "dmt-field" },
        React.createElement("span", { className: "dmt-label" }, copy.fieldEngine),
        React.createElement(
          "select",
          {
            className: "dmt-select",
            value: draft.engine,
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
              onUpdateField("engine", e.target.value as TunnelEngineId),
          },
          React.createElement("option", { value: "cloudflared" }, "cloudflared (Official Sidecar)"),
          React.createElement("option", { value: "worker-ws" }, "worker-ws (Zero-Binary Edge WS)"),
        ),
      ),
      !isWorkerWs
        ? React.createElement(
            "label",
            { className: "dmt-field" },
            React.createElement("span", { className: "dmt-label" }, copy.fieldBinaryStrategy),
            React.createElement(
              "select",
              {
                className: "dmt-select",
                value: draft.binaryStrategy,
                onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                  onUpdateField("binaryStrategy", e.target.value as BinaryStrategy),
              },
              React.createElement("option", { value: "auto" }, "auto (Managed -> System PATH)"),
              React.createElement("option", { value: "managed" }, "managed (~/.dsh/magpie-tunnel/bin)"),
              React.createElement("option", { value: "system" }, "system (PATH / Custom)"),
            ),
          )
        : null,
      !isWorkerWs
        ? React.createElement(
            "label",
            { className: "dmt-field" },
            React.createElement("span", { className: "dmt-label" }, copy.fieldCustomBinary),
            React.createElement("input", {
              className: "dmt-input",
              type: "text",
              value: draft.customBinaryPath,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                onUpdateField("customBinaryPath", e.target.value),
            }),
          )
        : null,
    ),

    isWorkerWs
      ? React.createElement(
          "div",
          { className: "dmt-alert dmt-alert-ok" },
          copy.workerZeroBinaryNotice,
        )
      : React.createElement(
          React.Fragment,
          null,
          React.createElement(
            "div",
            { className: "dmt-alert" },
            snapshot?.binaryInfo?.resolvedPath
              ? `${copy.binaryFound} (${snapshot.binaryInfo.source}, ${snapshot.binaryInfo.version ?? "n/a"}): ${snapshot.binaryInfo.resolvedPath}`
              : `${copy.binaryMissing} (${snapshot?.binaryInfo?.managedPath ?? ""})`,
          ),
          !snapshot?.binaryInfo?.resolvedPath &&
          !isDownloading &&
          dlState === "error" &&
          snapshot?.downloadProgress?.message
            ? React.createElement(
                "div",
                { className: "dmt-alert dmt-alert-error" },
                snapshot.downloadProgress.message,
              )
            : null,
          !snapshot?.binaryInfo?.resolvedPath &&
          !isDownloading &&
          draft.autoInstallBinary &&
          draft.binaryStrategy !== "system" &&
          canDownloadManually
            ? React.createElement(
                "div",
                { className: "dmt-alert dmt-alert-ok" },
                copy.binaryAutoProvisionHint,
              )
            : null,
          isDownloading && snapshot?.downloadProgress
            ? React.createElement(
                "div",
                { className: "dmt-field" },
                React.createElement(
                  "span",
                  { className: "dmt-label" },
                  `${snapshot.downloadProgress.message ?? ""} (${snapshot.downloadProgress.percent ?? 0}%)`,
                ),
                React.createElement(
                  "div",
                  { className: "dmt-progress" },
                  React.createElement("div", {
                    className: "dmt-progress-fill",
                    style: { width: `${snapshot.downloadProgress.percent ?? 10}%` },
                  }),
                ),
              )
            : null,
          React.createElement(
            "div",
            { className: "dmt-row" },
            !isDownloading
              ? React.createElement(
                  "button",
                  {
                    type: "button",
                    className: "dmt-btn",
                    disabled: busyAction !== null || !canDownloadManually,
                    onClick: onDownloadBinary,
                  },
                  copy.downloadBinaryBtn,
                )
              : React.createElement(
                  "button",
                  {
                    type: "button",
                    className: "dmt-btn dmt-btn-danger",
                    onClick: onCancelDownload,
                  },
                  copy.cancelDownloadBtn,
                ),
          ),
        ),
  );
}
