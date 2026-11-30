export const STYLE_ID = "dsh-magpie-tunnel-styles";

/**
 * Theme-safe CSS relying exclusively on DeepSeek Harness `--dsw-*` design tokens.
 */
export const PLUGIN_CSS = `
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
  opacity: 0.65;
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

.dmt-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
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
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, #888);
  line-height: 1.5;
}
.dmt-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.25));
  background: var(--dsw-alias-bg-secondary, transparent);
}
.dmt-card-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.dmt-step-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: 8px;
  border: 1px dashed var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.28));
  background: var(--dsw-alias-bg-primary, rgba(128, 128, 128, 0.03));
}
.dmt-step-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.dmt-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.dmt-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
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
}
.dmt-btn:hover:not(:disabled) {
  background: var(--dsw-alias-bg-hover, rgba(128, 128, 128, 0.14));
}
.dmt-btn:disabled {
  opacity: 0.55;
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
.dmt-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 12px;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.25));
}
.dmt-alert {
  padding: 8px 11px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.5;
  border: 1px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.25));
}
.dmt-alert-error {
  border-color: var(--dsw-alias-status-error, #ef4444);
  color: var(--dsw-alias-status-error, #ef4444);
}
.dmt-alert-ok {
  border-color: var(--dsw-alias-status-success, #22c55e);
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
`;

export function installPluginStyles(stylesBuiltin?: { insert?: (css: string) => () => void }): () => void {
  if (stylesBuiltin && typeof stylesBuiltin.insert === "function") {
    return stylesBuiltin.insert(PLUGIN_CSS);
  }
  if (typeof document === "undefined") {
    return () => {};
  }
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = STYLE_ID;
    el.textContent = PLUGIN_CSS;
    document.head?.appendChild(el);
  }
  return () => {
    el?.remove();
  };
}
