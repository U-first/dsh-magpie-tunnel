import { access, constants, readdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { LocalImportResult, TunnelConfig, TunnelProtocol } from "../shared/types.js";
import { normalizeHostname, normalizeOriginUrl } from "../shared/validation.js";

interface ParsedCloudflaredYaml {
  detected: Partial<TunnelConfig>;
  warnings: string[];
}

function stripYamlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && line[i - 1] !== "\\") {
      inDouble = !inDouble;
    } else if (ch === "#" && !inSingle && !inDouble) {
      if (i === 0 || /\s/.test(line[i - 1] ?? "")) {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2) {
    if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      return trimmed
        .slice(1, -1)
        .replace(/\\\\/g, "\\")
        .replace(/\\"/g, '"');
    }
  }
  return trimmed;
}

function splitKeyValue(text: string): [string, string] | null {
  const idx = text.indexOf(":");
  if (idx <= 0) return null;
  const key = text.slice(0, idx).trim();
  const value = text.slice(idx + 1).trim();
  if (!key) return null;
  return [key, value];
}

/**
 * Zero-dependency parser tailored for `~/.cloudflared/config.yml`.
 * Extracts tunnel ID, credentials-file, protocol, and the first concrete ingress rule.
 */
export function parseCloudflaredYaml(content: string): ParsedCloudflaredYaml {
  const detected: Partial<TunnelConfig> = {};
  const warnings: string[] = [];

  const lines = content.split(/\r?\n/);
  let inIngress = false;
  let ingressIndent = -1;

  interface IngressRule {
    hostname?: string;
    service?: string;
    noTlsVerify?: boolean;
  }
  const ingressRules: IngressRule[] = [];
  let currentRule: IngressRule | null = null;

  for (const rawLine of lines) {
    const cleaned = stripYamlComment(rawLine);
    if (!cleaned.trim()) continue;

    const indent = cleaned.length - cleaned.trimStart().length;
    const trimmed = cleaned.trim();

    if (inIngress && indent <= ingressIndent && !trimmed.startsWith("-")) {
      inIngress = false;
      currentRule = null;
    }

    if (!inIngress) {
      const kv = splitKeyValue(trimmed);
      if (!kv) continue;
      const [key, rawVal] = kv;
      const val = unquoteYamlScalar(rawVal);

      if (key === "tunnel" && val) {
        detected.tunnelId = val;
      } else if (key === "credentials-file" && val) {
        detected.credentialsFile = val;
      } else if (key === "protocol" && val) {
        const lower = val.toLowerCase();
        if (lower === "http2" || lower === "quic" || lower === "auto") {
          detected.protocol = lower as TunnelProtocol;
        } else {
          warnings.push(`Unsupported protocol "${val}" in config.yml; kept default.`);
        }
      } else if (key === "ingress") {
        inIngress = true;
        ingressIndent = indent;
      }
      continue;
    }

    // Inside ingress list
    if (trimmed.startsWith("-")) {
      currentRule = {};
      ingressRules.push(currentRule);
      const afterDash = trimmed.slice(1).trim();
      if (afterDash) {
        const kv = splitKeyValue(afterDash);
        if (kv) {
          applyIngressField(currentRule, kv[0], unquoteYamlScalar(kv[1]));
        }
      }
    } else if (currentRule) {
      const kv = splitKeyValue(trimmed);
      if (kv) {
        applyIngressField(currentRule, kv[0], unquoteYamlScalar(kv[1]));
      }
    }
  }

  // Pick the first concrete ingress rule (skipping catch-all http_status:404)
  const chosen =
    ingressRules.find(
      (r) =>
        Boolean(r.hostname) &&
        Boolean(r.service) &&
        !r.service!.toLowerCase().startsWith("http_status:"),
    ) ?? ingressRules.find((r) => Boolean(r.hostname));

  if (chosen?.hostname) {
    const host = normalizeHostname(chosen.hostname);
    if (host) detected.hostname = host;
  }
  if (chosen?.service) {
    const normalized = normalizeOriginUrl(chosen.service);
    if (normalized.ok) {
      detected.originUrl = normalized.value;
    } else {
      warnings.push(`Ignored non-HTTP ingress service "${chosen.service}".`);
    }
  }
  if (chosen?.noTlsVerify !== undefined) {
    detected.noTlsVerify = chosen.noTlsVerify;
  }

  return { detected, warnings };
}

function applyIngressField(rule: { hostname?: string; service?: string; noTlsVerify?: boolean }, key: string, val: string): void {
  if (key === "hostname" && val) {
    rule.hostname = val;
  } else if (key === "service" && val) {
    rule.service = val;
  } else if (key === "noTLSVerify") {
    rule.noTlsVerify = val.toLowerCase() === "true";
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath, constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export interface LocalImportOptions {
  homeDir?: string;
  customConfigPath?: string;
}

/**
 * Scans the user's `~/.cloudflared/` directory to auto-import existing Named Tunnel
 * settings (`config.yml` and `<tunnelId>.json`) in one click.
 */
export async function importLocalCloudflaredConfig(
  options: LocalImportOptions = {},
): Promise<LocalImportResult> {
  const homeDir = options.homeDir ?? os.homedir();
  const cfDir = path.join(homeDir, ".cloudflared");
  const candidates = options.customConfigPath
    ? [options.customConfigPath]
    : [path.join(cfDir, "config.yml"), path.join(cfDir, "config.yaml")];

  for (const candidate of candidates) {
    if (await fileExists(candidate)) {
      const content = await readFile(candidate, "utf8");
      const { detected, warnings } = parseCloudflaredYaml(content);

      // Auto-discover credentials JSON if YAML omitted credentials-file
      if (!detected.credentialsFile && detected.tunnelId) {
        const inferredCreds = path.join(path.dirname(candidate), `${detected.tunnelId}.json`);
        if (await fileExists(inferredCreds)) {
          detected.credentialsFile = inferredCreds;
        } else {
          warnings.push(`Credentials file not specified and ${inferredCreds} was not found.`);
        }
      }

      return {
        found: true,
        sourcePath: candidate,
        detected: {
          tunnelMode: "named",
          ...detected,
        },
        warnings,
      };
    }
  }

  // Fallback: scan ~/.cloudflared/*.json for tunnel credential files
  const warnings: string[] = [];
  try {
    const files = await readdir(cfDir);
    const jsonFiles = files.filter((f) => f.toLowerCase().endsWith(".json"));
    for (const file of jsonFiles) {
      const fullPath = path.join(cfDir, file);
      try {
        const raw = await readFile(fullPath, "utf8");
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (typeof parsed.TunnelID === "string" && typeof parsed.TunnelSecret === "string") {
          warnings.push(
            "Found tunnel credentials JSON without config.yml; please fill in your public hostname.",
          );
          return {
            found: true,
            sourcePath: fullPath,
            detected: {
              tunnelMode: "named",
              tunnelId: parsed.TunnelID,
              credentialsFile: fullPath,
            },
            warnings,
          };
        }
      } catch {
        // Ignore non-credential JSON files.
      }
    }
  } catch {
    // ~/.cloudflared directory does not exist.
  }

  return {
    found: false,
    sourcePath: null,
    detected: {},
    warnings: [`No cloudflared config.yml or tunnel credentials found in ${cfDir}`],
  };
}
