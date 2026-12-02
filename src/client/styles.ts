export const STYLE_ID = "dsh-magpie-tunnel-styles";

/**
 * Theme-safe CSS relying exclusively on DeepSeek Harness `--dsw-*` design tokens.
 */
export const PLUGIN_CSS = `
.dmt-sidebar-wrap {
  position: relative;
  display: block;
  width: 100%;
}
.dmt-sidebar-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
  text-align: left;
}
.dmt-sidebar-btn:hover:not(:disabled) {
  background: var(--dsw-alias-bg-hover, rgba(128, 128, 128, 0.12));
}
.dmt-sidebar-btn:disabled {
  opacity: 0.58;
  cursor: not-allowed;
}
.dmt-sidebar-btn[data-busy="true"]:disabled {
  cursor: wait;
}
.dmt-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex-shrink: 0;
  background: var(--dsw-alias-label-tertiary, #8c8c8c);
}
.dmt-dot[data-phase="running"],
.dmt-dot[data-phase="authorized"] {
  background: var(--dsw-alias-status-success, #22c55e);
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.2);
}
.dmt-dot[data-phase="installing"],
.dmt-dot[data-phase="authorizing"] {
  background: var(--dsw-alias-brand-primary, #2563eb);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.22);
}
.dmt-dot[data-phase="checking"],
.dmt-dot[data-phase="starting"],
.dmt-dot[data-phase="stopping"] {
  background: var(--dsw-alias-status-warning, #f59e0b);
}
.dmt-dot[data-phase="error"] {
  background: var(--dsw-alias-status-error, #ef4444);
}
.dmt-sidebar-phase {
  margin-left: auto;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, #888);
}
.dmt-sidebar-error {
  margin-top: 4px;
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 11px;
  line-height: 1.35;
  color: var(--dsw-alias-status-error, #ef4444);
  background: rgba(239, 68, 68, 0.1);
  word-break: break-word;
}

.dmt-panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  max-width: 780px;
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 13px;
}
.dmt-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dmt-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 8px;
}
.dmt-subtitle {
  margin: 0;
  font-size: 12.5px;
  color: var(--dsw-alias-label-secondary, #888);
  line-height: 1.55;
}
.dmt-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.24));
  background: var(--dsw-alias-bg-secondary, transparent);
}
.dmt-card-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.dmt-stepper {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}
.dmt-stepper-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  background: var(--dsw-alias-bg-primary, transparent);
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary, #888);
}
.dmt-stepper-item[data-state="active"] {
  border-color: var(--dsw-alias-brand-primary, #2563eb);
  background: rgba(37, 99, 235, 0.08);
  color: var(--dsw-alias-label-primary, inherit);
  font-weight: 600;
}
.dmt-stepper-item[data-state="done"] {
  border-color: rgba(34, 197, 94, 0.45);
  color: var(--dsw-alias-label-primary, inherit);
}
.dmt-step-num {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  flex-shrink: 0;
  background: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  color: var(--dsw-alias-label-primary, inherit);
}
.dmt-stepper-item[data-state="active"] .dmt-step-num {
  background: var(--dsw-alias-brand-primary, #2563eb);
  color: #ffffff;
}
.dmt-stepper-item[data-state="done"] .dmt-step-num {
  background: var(--dsw-alias-status-success, #22c55e);
  color: #ffffff;
}
.dmt-step-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 9px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.24));
  background: var(--dsw-alias-bg-primary, rgba(128, 128, 128, 0.03));
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.dmt-step-box[data-state="active"] {
  border-color: var(--dsw-alias-brand-primary, #2563eb);
  box-shadow: 0 0 0 1px rgba(37, 99, 235, 0.18);
}
.dmt-step-box[data-state="done"] {
  border-color: rgba(34, 197, 94, 0.42);
}
.dmt-step-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.dmt-helper {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #888);
  line-height: 1.5;
}
.dmt-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.dmt-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 10px 14px;
}
.dmt-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dmt-label {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #888);
}
.dmt-input,
.dmt-select {
  width: 100%;
  box-sizing: border-box;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.3));
  background: var(--dsw-alias-bg-primary, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
}
.dmt-checkbox {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  cursor: pointer;
}
.dmt-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.3));
  background: var(--dsw-alias-bg-primary, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  text-decoration: none;
  transition: background 0.15s ease, opacity 0.15s ease;
}
.dmt-btn:hover:not(:disabled) {
  background: var(--dsw-alias-bg-hover, rgba(128, 128, 128, 0.14));
}
.dmt-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.dmt-btn-primary {
  background: var(--dsw-alias-brand-primary, #2563eb);
  border-color: var(--dsw-alias-brand-primary, #2563eb);
  color: #ffffff;
}
.dmt-btn-primary:hover:not(:disabled) {
  opacity: 0.92;
  background: var(--dsw-alias-brand-primary, #2563eb);
}
.dmt-btn-danger {
  color: var(--dsw-alias-status-error, #ef4444);
  border-color: var(--dsw-alias-status-error, #ef4444);
}
.dmt-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.32));
  background: var(--dsw-alias-bg-primary, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dmt-chip:hover {
  border-color: var(--dsw-alias-brand-primary, #2563eb);
}
.dmt-chip[data-selected="true"] {
  border-color: var(--dsw-alias-brand-primary, #2563eb);
  background: rgba(37, 99, 235, 0.12);
  font-weight: 500;
}
.dmt-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11.5px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.25));
}
.dmt-badge-ok {
  border-color: rgba(34, 197, 94, 0.45);
  background: rgba(34, 197, 94, 0.1);
}
.dmt-alert {
  padding: 8px 11px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.55;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.25));
}
.dmt-alert-error {
  border-color: var(--dsw-alias-status-error, #ef4444);
  color: var(--dsw-alias-status-error, #ef4444);
}
.dmt-alert-ok {
  border-color: var(--dsw-alias-status-success, #22c55e);
}
.dmt-alert-warn {
  border-color: var(--dsw-alias-status-warning, #f59e0b);
}
.dmt-code-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 7px;
  background: var(--dsw-alias-bg-primary, rgba(128, 128, 128, 0.08));
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.2));
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  word-break: break-all;
}
.dmt-link {
  color: var(--dsw-alias-brand-primary, #2563eb);
  text-decoration: underline;
  word-break: break-all;
}
.dmt-logs {
  max-height: 220px;
  overflow-y: auto;
  padding: 8px 10px;
  border-radius: 7px;
  background: var(--dsw-alias-bg-primary, rgba(0, 0, 0, 0.05));
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.2));
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.55;
}
.dmt-log-line {
  white-space: pre-wrap;
  word-break: break-word;
}
.dmt-log-line[data-level="error"] {
  color: var(--dsw-alias-status-error, #ef4444);
}
.dmt-log-line[data-level="warn"] {
  color: var(--dsw-alias-status-warning, #d97706);
}
.dmt-progress {
  width: 100%;
  height: 6px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.2));
}
.dmt-progress-fill {
  height: 100%;
  background: var(--dsw-alias-brand-primary, #2563eb);
  transition: width 0.2s ease;
}
.dmt-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.dmt-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.28));
  background: transparent;
  color: var(--dsw-alias-label-secondary, #888);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.dmt-tab[data-active="true"] {
  border-color: var(--dsw-alias-brand-primary, #2563eb);
  background: rgba(37, 99, 235, 0.12);
  color: var(--dsw-alias-label-primary, inherit);
}
.dmt-step-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

/* Hover tooltip wrapper that works reliably even when the inner button is disabled */
.dmt-tooltip-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}
.dmt-tooltip-wrap[data-tooltip]:hover::after,
.dmt-tooltip-wrap[data-tooltip]:focus-within::after {
  content: attr(data-tooltip);
  position: absolute;
  left: 0;
  bottom: calc(100% + 8px);
  z-index: 60;
  min-width: 220px;
  max-width: 340px;
  padding: 8px 11px;
  border-radius: 8px;
  background: #1e293b;
  color: #f8fafc;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.5;
  white-space: pre-line;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.28);
  pointer-events: none;
}

/* Collapsible details/summary cards for default-collapsed advanced settings */
.dmt-collapsible {
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.24));
  background: var(--dsw-alias-bg-secondary, transparent);
}
.dmt-collapsible-summary {
  list-style: none;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  padding: 12px 16px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
}
.dmt-collapsible-summary::-webkit-details-marker {
  display: none;
}
.dmt-collapsible-summary::before {
  content: "▸";
  display: inline-block;
  margin-right: 6px;
  transition: transform 0.15s ease;
}
.dmt-collapsible[open] > .dmt-collapsible-summary::before {
  transform: rotate(90deg);
}
.dmt-collapsible-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0 14px 14px 14px;
}

/* Mobile QR layout */
.dmt-connect-layout {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  align-items: flex-start;
}
.dmt-connect-fields {
  flex: 1 1 320px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.dmt-qr-box {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 10px;
  border-radius: 9px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.22));
  background: var(--dsw-alias-bg-primary, transparent);
}
.dmt-qr-svg {
  width: 124px;
  height: 124px;
  border-radius: 6px;
  background: #ffffff;
  display: block;
}
.dmt-qr-caption {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, #888);
  text-align: center;
  max-width: 130px;
  line-height: 1.35;
}
`;

export function injectPluginStyles(): () => void {
  if (typeof document === "undefined") return () => {};
  const existing = document.getElementById(STYLE_ID);
  if (existing) {
    existing.textContent = PLUGIN_CSS;
    return () => {};
  }
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = PLUGIN_CSS;
  document.head.appendChild(style);
  return () => {
    style.remove();
  };
}

export const installPluginStyles = injectPluginStyles;
