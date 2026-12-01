import React from "react";
import type { TunnelPhase, TunnelSnapshot } from "../../shared/types.js";
import { describeMissingSetup, formatUptime, type CopyDict } from "../i18n.js";

export interface StatusOverviewCardProps {
  snapshot: TunnelSnapshot | null;
  phase: TunnelPhase;
  active: boolean;
  canCancelInstall: boolean;
  transitioning: boolean;
  isDownloading: boolean;
  cookieGate: boolean;
  copy: CopyDict;
  onToggle: () => void;
  onCancelDownload: () => void;
}

export function StatusOverviewCard(props: StatusOverviewCardProps) {
  const {
    snapshot,
    phase,
    active,
    canCancelInstall,
    transitioning,
    isDownloading,
    cookieGate,
    copy,
    onToggle,
    onCancelDownload,
  } = props;

  const missingTip = !active && !canCancelInstall ? describeMissingSetup(snapshot, copy) : null;
  const startDisabled = transitioning || Boolean(missingTip);

  const toggleButton = React.createElement(
    "button",
    {
      type: "button",
      className: `dmt-btn ${active ? "dmt-btn-danger" : "dmt-btn-primary"}`,
      disabled: startDisabled,
      onClick: onToggle,
    },
    canCancelInstall ? copy.cancelDownloadBtn : active ? copy.stopBtn : copy.startBtn,
  );

  return React.createElement(
    "section",
    { className: "dmt-card" },
    React.createElement(
      "div",
      { className: "dmt-card-title" },
      React.createElement("span", null, copy.sectionStatus),
      React.createElement(
        "div",
        { className: "dmt-row" },
        React.createElement(
          "span",
          { className: "dmt-badge" },
          React.createElement("span", {
            className: "dmt-dot",
            "data-phase": isDownloading && phase === "stopped" ? "installing" : phase,
          }),
          React.createElement(
            "strong",
            null,
            isDownloading && phase === "stopped"
              ? copy.phaseLabels.installing
              : copy.phaseLabels[phase],
          ),
        ),
        cookieGate
          ? React.createElement("span", { className: "dmt-badge" }, copy.cookieProtected)
          : null,
      ),
    ),

    React.createElement(
      "div",
      { className: "dmt-row" },
      missingTip
        ? React.createElement(
            "span",
            {
              className: "dmt-tooltip-wrap",
              "data-tooltip": missingTip,
              title: missingTip,
            },
            toggleButton,
          )
        : toggleButton,
      snapshot && snapshot.uptimeMs > 0
        ? React.createElement(
            "span",
            { className: "dmt-badge" },
            `${copy.uptimeLabel}: ${formatUptime(snapshot.uptimeMs)}`,
          )
        : null,
      snapshot?.lastLatencyMs !== null && snapshot?.lastLatencyMs !== undefined && active
        ? React.createElement(
            "span",
            { className: "dmt-badge" },
            `${copy.latencyLabel}: ${snapshot.lastLatencyMs}ms`,
          )
        : null,
      snapshot?.publicUrl && active
        ? React.createElement("span", { className: "dmt-badge dmt-badge-ok" }, snapshot.publicUrl)
        : null,
    ),

    !active && !missingTip && snapshot?.configComplete && !snapshot.lastError
      ? React.createElement("div", { className: "dmt-alert dmt-alert-ok" }, copy.startReadyHint)
      : null,

    (phase === "installing" || isDownloading) && snapshot?.downloadProgress
      ? React.createElement(
          "div",
          { className: "dmt-field" },
          React.createElement(
            "div",
            { className: "dmt-row" },
            React.createElement(
              "span",
              { className: "dmt-label" },
              `${snapshot.downloadProgress.message ?? ""} (${snapshot.downloadProgress.percent ?? 0}%)`,
            ),
            phase !== "installing"
              ? React.createElement(
                  "button",
                  {
                    type: "button",
                    className: "dmt-btn dmt-btn-danger",
                    onClick: onCancelDownload,
                  },
                  copy.cancelDownloadBtn,
                )
              : null,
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

    snapshot?.lastError
      ? React.createElement("div", { className: "dmt-alert dmt-alert-error" }, snapshot.lastError)
      : null,
  );
}
