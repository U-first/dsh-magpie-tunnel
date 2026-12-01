import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

const hookCalls: string[] = [];

vi.mock("react", () => ({
  default: {
    useState: (initial?: unknown) => {
      hookCalls.push("useState");
      return [typeof initial === "function" ? (initial as () => unknown)() : initial, vi.fn()];
    },
    useMemo: (factory: () => unknown) => {
      hookCalls.push("useMemo");
      return factory();
    },
    createElement: (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) => ({
      type,
      props: { ...(props ?? {}), children },
    }),
  },
}));

import { MobileConnectCard } from "../../src/client/components/MobileConnectCard.js";
import { getCopy } from "../../src/client/i18n.js";

describe("MobileConnectCard React hook stability", () => {
  it("invokes identical hooks before and after publicUrl transitions from null to a URL", () => {
    const baseProps = {
      hasMagpieApiKey: false,
      magpieApiKeyPreview: null,
      isRunning: false,
      busyAction: null,
      verifyResult: null,
      copy: getCopy("zh"),
      onCopyMagpieKey: async () => false,
      onDetectKey: () => {},
      onVerifyPublic: () => {},
    };

    // Render 1: unconfigured (publicUrl === null)
    hookCalls.length = 0;
    const first = MobileConnectCard({ ...baseProps, publicUrl: null });
    const firstHooks = [...hookCalls];
    expect(first).toBeNull();

    // Render 2: right after Worker deploy succeeds (publicUrl populated)
    hookCalls.length = 0;
    const second = MobileConnectCard({
      ...baseProps,
      publicUrl: "https://magpie.ohmyai.de5.net",
    });
    const secondHooks = [...hookCalls];
    expect(second).not.toBeNull();

    // Render 3: after purge (publicUrl returns to null)
    hookCalls.length = 0;
    const third = MobileConnectCard({ ...baseProps, publicUrl: null });
    const thirdHooks = [...hookCalls];
    expect(third).toBeNull();

    // Rules of Hooks: exact same hook sequence on every render (prevents React error #310).
    expect(secondHooks).toEqual(firstHooks);
    expect(thirdHooks).toEqual(firstHooks);
    expect(firstHooks).toEqual(["useState", "useMemo"]);
  });

  it("ensures no client component calls React.use* after an early return null", () => {
    const componentsDir = path.resolve(process.cwd(), "src/client/components");
    const files = fs.readdirSync(componentsDir).filter((f) => f.endsWith(".ts"));

    for (const file of files) {
      const source = fs.readFileSync(path.join(componentsDir, file), "utf8");
      const functions = source.split(/\n(?:export )?function /);
      for (const fnBody of functions.slice(1)) {
        const earlyReturnIdx = fnBody.indexOf("return null;");
        if (earlyReturnIdx === -1) continue;
        const afterEarlyReturn = fnBody.slice(earlyReturnIdx);
        expect(
          /React\.use[A-Z]/.test(afterEarlyReturn),
          `${file} calls a React hook after an early return null`,
        ).toBe(false);
      }
    }
  });
});
