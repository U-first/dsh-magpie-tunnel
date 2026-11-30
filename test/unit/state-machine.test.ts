import { describe, expect, it } from "vitest";
import {
  assertTransition,
  canTransition,
  isActivePhase,
  isTransitioningPhase,
} from "../../src/shared/state-machine.js";

describe("tunnel finite state machine", () => {
  it("allows nominal start -> run -> stop lifecycle", () => {
    expect(assertTransition("stopped", "checking")).toBe("checking");
    expect(assertTransition("checking", "starting")).toBe("starting");
    expect(assertTransition("starting", "running")).toBe("running");
    expect(assertTransition("running", "stopping")).toBe("stopping");
    expect(assertTransition("stopping", "stopped")).toBe("stopped");
  });

  it("allows zero-install auto-provisioning lifecycle", () => {
    expect(assertTransition("stopped", "installing")).toBe("installing");
    expect(assertTransition("installing", "checking")).toBe("checking");
    expect(canTransition("error", "installing")).toBe(true);
    expect(canTransition("installing", "stopped")).toBe(true);
    expect(canTransition("installing", "error")).toBe(true);
    expect(canTransition("running", "installing")).toBe(false);
  });

  it("allows recovery from error state", () => {
    expect(canTransition("error", "checking")).toBe(true);
    expect(canTransition("error", "stopped")).toBe(true);
    expect(canTransition("running", "error")).toBe(true);
  });

  it("rejects illegal transitions", () => {
    expect(canTransition("stopped", "running")).toBe(false);
    expect(canTransition("stopped", "starting")).toBe(false);
    expect(canTransition("running", "checking")).toBe(false);
    expect(() => assertTransition("stopped", "running")).toThrow(/Illegal tunnel state transition/);
  });

  it("classifies active and transitioning phases accurately", () => {
    expect(isActivePhase("running")).toBe(true);
    expect(isActivePhase("starting")).toBe(true);
    expect(isActivePhase("checking")).toBe(true);
    expect(isActivePhase("installing")).toBe(true);
    expect(isActivePhase("stopped")).toBe(false);
    expect(isActivePhase("error")).toBe(false);

    expect(isTransitioningPhase("installing")).toBe(true);
    expect(isTransitioningPhase("checking")).toBe(true);
    expect(isTransitioningPhase("starting")).toBe(true);
    expect(isTransitioningPhase("stopping")).toBe(true);
    expect(isTransitioningPhase("running")).toBe(false);
    expect(isTransitioningPhase("stopped")).toBe(false);
  });
});
