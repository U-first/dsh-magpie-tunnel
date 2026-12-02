import type {
  TunnelEngineId,
  WorkerDeployResult,
  WorkerInspectResult,
} from "../shared/types.js";

const SESSION_STORAGE_KEY = "dsh-magpie-tunnel:wizard-progress:v1";

export interface WizardDraftState {
  /** Ephemeral RAM-only Cloudflare API Token (NEVER written to sessionStorage/localStorage/disk). */
  apiToken: string;
  accountId: string;
  scriptName: string;
  hostname: string;
  rotateSecret: boolean;
  inspectResult: WorkerInspectResult | null;
  deployResult: WorkerDeployResult | null;
  activeTab: TunnelEngineId | null;
}

interface PersistedNonSecretProgress {
  accountId?: string;
  scriptName?: string;
  hostname?: string;
  inspectResult?: WorkerInspectResult | null;
  activeTab?: TunnelEngineId | null;
}

const DEFAULT_SCRIPT_NAME = "dsh-magpie-tunnel";

function createEmptyDraft(): WizardDraftState {
  return {
    apiToken: "",
    accountId: "",
    scriptName: DEFAULT_SCRIPT_NAME,
    hostname: "",
    rotateSecret: false,
    inspectResult: null,
    deployResult: null,
    activeTab: null,
  };
}

type WizardDraftListener = (draft: WizardDraftState) => void;

let memoryDraft: WizardDraftState = createEmptyDraft();
let hydratedFromSession = false;
const listeners = new Set<WizardDraftListener>();

function notifyListeners(): void {
  if (listeners.size === 0) return;
  const snapshot = { ...memoryDraft };
  for (const listener of Array.from(listeners)) {
    try {
      listener(snapshot);
    } catch {
      // Ignore listener errors.
    }
  }
}

export function subscribeWizardDraft(listener: WizardDraftListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSessionStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Restricted storage environment.
  }
  return null;
}

function hydrateNonSecretProgressOnce(): void {
  if (hydratedFromSession) return;
  hydratedFromSession = true;

  const storage = getSessionStorage();
  if (!storage) return;

  try {
    const raw = storage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as PersistedNonSecretProgress;
    if (!parsed || typeof parsed !== "object") return;

    if (typeof parsed.accountId === "string") {
      memoryDraft.accountId = parsed.accountId;
    }
    if (typeof parsed.scriptName === "string" && parsed.scriptName.trim()) {
      memoryDraft.scriptName = parsed.scriptName;
    }
    if (typeof parsed.hostname === "string") {
      memoryDraft.hostname = parsed.hostname;
    }
    if (parsed.inspectResult && typeof parsed.inspectResult === "object" && parsed.inspectResult.ok) {
      memoryDraft.inspectResult = parsed.inspectResult;
    }
    if (parsed.activeTab === "worker-ws" || parsed.activeTab === "cloudflared") {
      memoryDraft.activeTab = parsed.activeTab;
    }
  } catch {
    // Ignore corrupt session draft.
  }
}

function persistNonSecretProgress(): void {
  const storage = getSessionStorage();
  if (!storage) return;

  // Strictly serialize ONLY non-secret progress fields (apiToken is NEVER written to storage).
  const payload: PersistedNonSecretProgress = {
    accountId: memoryDraft.accountId,
    scriptName: memoryDraft.scriptName,
    hostname: memoryDraft.hostname,
    inspectResult: memoryDraft.inspectResult?.ok ? memoryDraft.inspectResult : null,
    activeTab: memoryDraft.activeTab,
  };

  try {
    storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Storage quota or restricted mode; RAM draft still works seamlessly.
  }
}

export function readWizardDraft(): WizardDraftState {
  hydrateNonSecretProgressOnce();
  return { ...memoryDraft };
}

export function updateWizardDraft(patch: Partial<WizardDraftState>): WizardDraftState {
  hydrateNonSecretProgressOnce();
  memoryDraft = { ...memoryDraft, ...patch };
  persistNonSecretProgress();
  notifyListeners();
  return { ...memoryDraft };
}

export function clearWizardApiToken(): void {
  hydrateNonSecretProgressOnce();
  memoryDraft = { ...memoryDraft, apiToken: "" };
  notifyListeners();
}

export function clearWizardDraft(): void {
  memoryDraft = createEmptyDraft();
  hydratedFromSession = true;
  const storage = getSessionStorage();
  try {
    storage?.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage error.
  }
  notifyListeners();
}

/** Test-only helper to simulate a browser page reload (RAM wiped, sessionStorage retained). */
export function resetWizardMemoryForTest(): void {
  memoryDraft = createEmptyDraft();
  hydratedFromSession = false;
  listeners.clear();
}
