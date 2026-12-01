import React from "react";
import { isActivePhase, isTransitioningPhase } from "../../shared/state-machine.js";
import type { TunnelSnapshot } from "../../shared/types.js";
import { tunnelApi } from "../api.js";
import { describeMissingSetup, type CopyDict } from "../i18n.js";
import { TunnelIcon } from "../icons.js";

export interface SidebarToggleProps {
  copy: CopyDict;
}

export function SidebarToggle(props: SidebarToggleProps) {
  const { copy } = props;
  const [snapshot, setSnapshot] = React.useState<TunnelSnapshot | null>(null);
  const [busy, setBusy] = React.useState(false);

  const phase = snapshot?.phase ?? "stopped";
  const dlState = snapshot?.downloadProgress?.state ?? "idle";
  const isDownloading = dlState === "downloading" || dlState === "verifying";
  const fastPoll = busy || isDownloading || isTransitioningPhase(phase);

  React.useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const res = await tunnelApi.getState();
        if (alive) setSnapshot(res.snapshot);
      } catch {
        // Fail open: keep sidebar intact if host route is temporarily unavailable.
      }
    };
    void poll();
    const timer = setInterval(() => {
      void poll();
    }, fastPoll ? 1_200 : 5_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [fastPoll]);

  const active = isActivePhase(phase);
  const transitioning = busy || isTransitioningPhase(phase);
  const missingTip = !active ? describeMissingSetup(snapshot, copy) : null;
  const blockedByConfig = Boolean(missingTip);

  const onToggle = async () => {
    if (transitioning || blockedByConfig) return;
    setBusy(true);
    try {
      const res = active ? await tunnelApi.stop() : await tunnelApi.start();
      if (res?.snapshot) {
        setSnapshot(res.snapshot);
      }
    } catch {
      try {
        const latest = await tunnelApi.getState();
        setSnapshot(latest.snapshot);
      } catch {
        // Ignore follow-up refresh error.
      }
    } finally {
      setBusy(false);
    }
  };

  const showingInstall = phase === "installing" || isDownloading;
  const installPct =
    showingInstall &&
    snapshot?.downloadProgress?.percent !== null &&
    snapshot?.downloadProgress?.percent !== undefined
      ? ` ${snapshot.downloadProgress.percent}%`
      : "";
  const visualPhase = isDownloading && phase === "stopped" ? "installing" : phase;
  const phaseLabel = showingInstall
    ? `${copy.phaseLabels.installing}${installPct}`
    : copy.phaseLabels[phase];

  const tooltip = missingTip
    ? missingTip
    : snapshot?.lastError
      ? `${copy.sidebarLabel}: ${snapshot.lastError}`
      : snapshot?.publicUrl
        ? `${copy.sidebarLabel} (${phaseLabel}) — ${snapshot.publicUrl}`
        : `${copy.sidebarLabel} (${phaseLabel})`;

  return React.createElement(
    "span",
    {
      className: "dmt-sidebar-wrap",
      title: tooltip,
    },
    React.createElement(
      "button",
      {
        type: "button",
        className: "dmt-sidebar-btn",
        disabled: transitioning || blockedByConfig,
        "data-busy": transitioning ? "true" : "false",
        title: tooltip,
        onClick: () => {
          void onToggle();
        },
      },
      React.createElement("span", { className: "dmt-dot", "data-phase": visualPhase }),
      React.createElement(TunnelIcon, { size: 15 }),
      React.createElement("span", null, copy.sidebarLabel),
      React.createElement("span", { className: "dmt-sidebar-phase" }, phaseLabel),
    ),
  );
}
