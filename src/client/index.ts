import React from "react";
import { PACKAGE_ID } from "../shared/defaults.js";
import { ConfigPanel } from "./components/ConfigPanel.js";
import { SidebarToggle } from "./components/SidebarToggle.js";
import { detectLocale, getCopy, type LocaleKey } from "./i18n.js";
import { TunnelIcon } from "./icons.js";
import { installPluginStyles } from "./styles.js";

const SIDEBAR_SLOT = "sidebar.footer.action";
const BUNDLE_CONFIG_SLOT = "plugins.bundle.config";
const SETTINGS_SLOT = "settings.section";
const SETTINGS_ICON_SLOT = "settings.section.icon";
const SETTINGS_ENTRY_ID = "magpie-tunnel-settings";

interface SlotsServiceLike {
  inject?: (slotName: string, callback: () => (() => void) | void) => void;
  register?: (
    descriptor: Record<string, unknown>,
    component: React.ComponentType<Record<string, unknown>>,
  ) => (() => void) | void;
}

interface ClientContextLike {
  slots?: SlotsServiceLike;
  get?: (name: string) => unknown;
  on?: (event: string, listener: (...args: unknown[]) => void) => (() => void) | void;
  effect?: (callback: () => (() => void) | void, label?: string) => void;
}

export const inject = ["slots"];

function useLiveLocale(ctx: ClientContextLike): LocaleKey {
  const [locale, setLocale] = React.useState<LocaleKey>(() => detectLocale(ctx));

  React.useEffect(() => {
    if (typeof ctx.on !== "function") return;
    const dispose = ctx.on("locale/change", () => {
      setLocale(detectLocale(ctx));
    });
    return () => {
      if (typeof dispose === "function") dispose();
    };
  }, [ctx]);

  return locale;
}

function registerSafe(
  ctx: ClientContextLike,
  slotName: string,
  descriptor: Record<string, unknown>,
  component: React.ComponentType<Record<string, unknown>>,
): void {
  try {
    ctx.slots?.inject?.(slotName, () => ctx.slots?.register?.(descriptor, component));
  } catch (err) {
    try {
      console.error(`[${PACKAGE_ID}] Failed to register slot ${slotName}:`, err);
    } catch {
      // Never throw during client mount.
    }
  }
}

export function apply(ctx: ClientContextLike): void {
  try {
    const disposeStyles = installPluginStyles();
    if (typeof ctx.effect === "function") {
      ctx.effect(() => disposeStyles, `${PACKAGE_ID}:styles`);
    }

    const SidebarSlotEntry: React.FC = () => {
      const locale = useLiveLocale(ctx);
      return React.createElement(SidebarToggle, { copy: getCopy(locale) });
    };

    const PanelSlotEntry: React.FC = () => {
      const locale = useLiveLocale(ctx);
      return React.createElement(ConfigPanel, { copy: getCopy(locale) });
    };

    const NavIconEntry: React.FC<{ size?: number }> = (props) =>
      React.createElement(TunnelIcon, {
        size: typeof props?.size === "number" ? props.size : 16,
      });

    // 1. Sidebar footer quick toggle + status indicator
    registerSafe(
      ctx,
      SIDEBAR_SLOT,
      {
        name: SIDEBAR_SLOT,
        id: "magpie-tunnel-toggle",
        order: 40,
        label: () => getCopy(detectLocale(ctx)).sidebarLabel,
      },
      SidebarSlotEntry,
    );

    // 2. Plugins -> Bundle detail configuration tab
    registerSafe(
      ctx,
      BUNDLE_CONFIG_SLOT,
      {
        name: BUNDLE_CONFIG_SLOT,
        key: PACKAGE_ID,
        label: () => getCopy(detectLocale(ctx)).pluginTitle,
      },
      PanelSlotEntry,
    );

    // 3. Settings -> Dedicated section & icon
    registerSafe(
      ctx,
      SETTINGS_ICON_SLOT,
      {
        name: SETTINGS_ICON_SLOT,
        id: SETTINGS_ENTRY_ID,
        order: 64,
        label: () => getCopy(detectLocale(ctx)).settingsNav,
      },
      NavIconEntry,
    );

    registerSafe(
      ctx,
      SETTINGS_SLOT,
      {
        name: SETTINGS_SLOT,
        id: SETTINGS_ENTRY_ID,
        order: 64,
        label: () => getCopy(detectLocale(ctx)).settingsNav,
      },
      PanelSlotEntry,
    );
  } catch (err) {
    try {
      console.error(`[${PACKAGE_ID}] Client apply() failed safely:`, err);
    } catch {
      // Ignore logging errors.
    }
  }
}
