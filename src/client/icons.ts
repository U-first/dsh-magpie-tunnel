import React from "react";

export function TunnelIcon(props: { size?: number; className?: string }) {
  const size = props.size ?? 16;
  return React.createElement(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.9,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      className: props.className,
      "aria-hidden": true,
    },
    React.createElement("path", { d: "M4 18a8 8 0 0 1 16 0" }),
    React.createElement("path", { d: "M8 18a4 4 0 0 1 8 0" }),
    React.createElement("circle", { cx: 12, cy: 18, r: 1.5, fill: "currentColor" }),
    React.createElement("path", { d: "M12 4v3" }),
    React.createElement("path", { d: "M4.93 6.93l2.12 2.12" }),
    React.createElement("path", { d: "M19.07 6.93l-2.12 2.12" }),
  );
}
