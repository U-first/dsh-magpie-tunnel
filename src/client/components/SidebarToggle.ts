import React from "react";
import { isActivePhase, isTransitioningPhase } from "../../shared/state-machine.js";
import type { TunnelSnapshot } from "../../shared/types.js";
import { tunnelApi } from "../api.js";
import type { CopyDict } from "../i18n.js";
import { TunnelIcon } from "../icons.js";

export interface SidebarToggleProps {
  copy: CopyDict;
}

export function SidebarToggle(props: SidebarToggleProps) {
  const { copy } = props;
  const [snapshot, setSnapshot] = React.useState<TunnelSnapshot | null>(null);
  const [busy, setBusy] = React.useState(false);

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
    }, 5_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const phase = snapshot?.phase ?? "stopped";
  const active = isActivePhase(phase);
  const transitioning = busy || isTransitioningPhase(phase);

  const onToggle = async () => {
    if (transitioning) return;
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

  const tooltip = snapshot?.lastError
    ? `${copy.sidebarLabel}: ${snapshot.lastError}`
    : snapshot?.publicUrl
      ? `${copy.sidebarLabel} (${copy.phaseLabels[phase]}) — ${snapshot.publicUrl}`
      : `${copy.sidebarLabel} (${copy.phaseLabels[phase]})`;

  return React.createElement(
    "button",
    {
      type: "button",
      className: "dmt-sidebar-btn",
      disabled: transitioning,
      title: tooltip,
      onClick: () => {
        void onToggle();
      },
    },
    React.createElement("span", { className: "dmt-dot", "data-phase": phase }),
    React.createElement(TunnelIcon, { size: 15 }),
    React.createElement("span", null, copy.sidebarLabel),
    React.createElement("span", { className: "dmt-sidebar-phase" }, copy.phaseLabels[phase]),
  );
}
