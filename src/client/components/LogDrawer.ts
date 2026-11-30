import React from "react";
import type { LogEntry } from "../../shared/types.js";
import type { CopyDict } from "../i18n.js";

export interface LogDrawerProps {
  entries: LogEntry[];
  copy: CopyDict;
  onRefresh: () => void;
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

export function LogDrawer(props: LogDrawerProps) {
  const { entries, copy, onRefresh } = props;

  return React.createElement(
    "section",
    { className: "dmt-card" },
    React.createElement(
      "div",
      { className: "dmt-card-title" },
      React.createElement("span", null, `${copy.sectionLogs} (${entries.length})`),
      React.createElement(
        "button",
        { type: "button", className: "dmt-btn", onClick: onRefresh },
        copy.refreshLogsBtn,
      ),
    ),
    React.createElement(
      "div",
      { className: "dmt-logs" },
      entries.length === 0
        ? React.createElement("div", { className: "dmt-label" }, copy.noLogsYet)
        : entries.map((entry) =>
            React.createElement(
              "div",
              {
                key: entry.id,
                className: "dmt-log-line",
                "data-level": entry.level,
              },
              `[${formatTime(entry.timestamp)}] [${entry.source}] ${entry.message}`,
            ),
          ),
    ),
  );
}
