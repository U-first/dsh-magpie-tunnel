import { execFile, type ChildProcess } from "node:child_process";

export interface ReapOptions {
  /** Graceful wait duration before escalating to forced tree termination. */
  graceMs?: number;
  /** Final wait duration after forced kill. */
  killTimeoutMs?: number;
}

export interface ReapResult {
  exited: boolean;
  forced: boolean;
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const done = (exited: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.off("exit", onExit);
      child.off("close", onExit);
      resolve(exited);
    };
    const onExit = () => done(true);
    const timer = setTimeout(() => done(false), timeoutMs);
    timer.unref?.();
    child.once("exit", onExit);
    child.once("close", onExit);
  });
}

function runWindowsTaskkill(pid: number): Promise<void> {
  return new Promise<void>((resolve) => {
    execFile(
      "taskkill",
      ["/PID", String(pid), "/T", "/F"],
      { windowsHide: true, timeout: 5_000 },
      () => resolve(),
    );
  });
}

/**
 * Gracefully stops a sidecar child process, escalating to forced process-tree
 * termination (`taskkill /T /F` on Windows, `SIGKILL` on POSIX) to guarantee zero orphans.
 */
export async function terminateProcessTree(
  child: ChildProcess,
  options: ReapOptions = {},
): Promise<ReapResult> {
  const graceMs = options.graceMs ?? 3_500;
  const killTimeoutMs = options.killTimeoutMs ?? 2_000;

  if (child.exitCode !== null || child.signalCode !== null) {
    return { exited: true, forced: false };
  }

  // Step 1: Graceful termination request
  try {
    child.kill(process.platform === "win32" ? "SIGTERM" : "SIGINT");
  } catch {
    // Process may already be gone.
  }

  const exitedGracefully = await waitForExit(child, graceMs);
  if (exitedGracefully) {
    return { exited: true, forced: false };
  }

  // Step 2: Forced process-tree kill
  const pid = child.pid;
  if (pid && process.platform === "win32") {
    await runWindowsTaskkill(pid);
  } else {
    if (pid) {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // Fallback to single PID if child is not a process group leader.
      }
    }
    try {
      child.kill("SIGKILL");
    } catch {
      // Ignore ESRCH.
    }
  }

  const exitedForced = await waitForExit(child, killTimeoutMs);
  return { exited: exitedForced, forced: true };
}
