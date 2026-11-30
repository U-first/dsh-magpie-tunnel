import type { TunnelPhase } from "./types.js";

/**
 * Explicit finite-state-machine transition table for tunnel lifecycle.
 * Prevents duplicate spawns and invalid UI state jumps.
 */
export const ALLOWED_TRANSITIONS: Readonly<Record<TunnelPhase, readonly TunnelPhase[]>> =
  Object.freeze({
    stopped: ["installing", "checking", "stopped"],
    installing: ["checking", "stopping", "error", "stopped"],
    checking: ["starting", "stopping", "error", "stopped"],
    starting: ["running", "stopping", "error", "stopped"],
    running: ["stopping", "error"],
    stopping: ["stopped", "error"],
    error: ["installing", "checking", "stopping", "stopped"],
  });

export function canTransition(from: TunnelPhase, to: TunnelPhase): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertTransition(from: TunnelPhase, to: TunnelPhase): TunnelPhase {
  if (!canTransition(from, to)) {
    throw new Error(`Illegal tunnel state transition: ${from} -> ${to}`);
  }
  return to;
}

export function isActivePhase(phase: TunnelPhase): boolean {
  return (
    phase === "installing" ||
    phase === "checking" ||
    phase === "starting" ||
    phase === "running"
  );
}

export function isTransitioningPhase(phase: TunnelPhase): boolean {
  return (
    phase === "installing" ||
    phase === "checking" ||
    phase === "starting" ||
    phase === "stopping"
  );
}
