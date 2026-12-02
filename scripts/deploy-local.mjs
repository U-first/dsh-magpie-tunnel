import { cp, mkdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const PACKAGE_NAME = "dsh-magpie-tunnel";

function parseArgs(argv) {
  let profile = "desktop";
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--profile" && argv[i + 1]) {
      profile = argv[i + 1];
      i += 1;
    }
  }
  return { profile };
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const { profile } = parseArgs(process.argv.slice(2));
  const libIndex = path.join(rootDir, "lib", "index.js");
  const libClient = path.join(rootDir, "lib", "client.js");
  if (!(await exists(libIndex)) || !(await exists(libClient))) {
    throw new Error("Build artifacts missing in lib/. Run `npm run build` first.");
  }

  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
  const targetDir = path.join(dshHome, "profiles", profile, "node_modules", PACKAGE_NAME);

  await rm(targetDir, { recursive: true, force: true });
  await mkdir(targetDir, { recursive: true });

  const filesToCopy = [
    "package.json",
    "cordis.patch.yml",
    "lib",
    "docs",
    "README.md",
    "README.en.md",
    "DESIGN.md",
    "CHANGELOG.md",
    "LICENSE",
  ];

  for (const rel of filesToCopy) {
    const src = path.join(rootDir, rel);
    if (await exists(src)) {
      await cp(src, path.join(targetDir, rel), { recursive: true });
    }
  }

  console.log(`[deploy-local] Synced ${PACKAGE_NAME} -> ${targetDir}`);
  console.log(
    `[deploy-local] Next steps:\n` +
      `  1. Ensure "${PACKAGE_NAME}" is listed in ${path.join(dshHome, "profiles", profile, "package.json")} -> dsh.profile.bundles (or install via plugin_manager).\n` +
      `  2. Restart DSH or refresh the DSH Web GUI to load the updated bundle.`,
  );
}

main().catch((err) => {
  console.error("[deploy-local] failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
