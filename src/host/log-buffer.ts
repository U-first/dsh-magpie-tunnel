import { MAX_LOG_ENTRIES } from "../shared/defaults.js";
import { redactSensitive } from "../shared/redact.js";
import type { LogEntry, LogLevel, LogSource } from "../shared/types.js";

const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g;

function inferLevel(line: string, fallback: LogLevel): LogLevel {
  const upper = line.toUpperCase();
  if (upper.includes(" ERR ") || upper.startsWith("ERR ") || upper.includes("FATAL")) {
    return "error";
  }
  if (upper.includes(" WRN ") || upper.startsWith("WRN ") || upper.includes("WARN")) {
    return "warn";
  }
  if (upper.includes(" DBG ") || upper.startsWith("DBG ")) {
    return "debug";
  }
  return fallback;
}

/**
 * Fixed-capacity ring buffer for runtime logs.
 * Every entry is stripped of ANSI escapes and scrubbed of sensitive credentials before retention.
 */
export class LogBuffer {
  private readonly capacity: number;
  private entries: LogEntry[] = [];
  private nextId = 1;

  constructor(capacity: number = MAX_LOG_ENTRIES) {
    this.capacity = Math.max(10, capacity);
  }

  push(level: LogLevel, source: LogSource, rawMessage: string): LogEntry {
    const cleaned = redactSensitive(rawMessage.replace(ANSI_RE, "").trimEnd());
    const entry: LogEntry = {
      id: this.nextId++,
      timestamp: Date.now(),
      level,
      source,
      message: cleaned,
    };
    this.entries.push(entry);
    if (this.entries.length > this.capacity) {
      this.entries.splice(0, this.entries.length - this.capacity);
    }
    return entry;
  }

  pushChunk(source: LogSource, chunk: string | Buffer, defaultLevel: LogLevel = "info"): void {
    const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
    const lines = text.split(/\r?\n/);
    for (const raw of lines) {
      const trimmed = raw.replace(ANSI_RE, "").trim();
      if (!trimmed) continue;
      this.push(inferLevel(trimmed, defaultLevel), source, trimmed);
    }
  }

  list(limit?: number): LogEntry[] {
    if (limit !== undefined && limit > 0 && limit < this.entries.length) {
      return this.entries.slice(this.entries.length - limit);
    }
    return this.entries.slice();
  }

  size(): number {
    return this.entries.length;
  }

  clear(): void {
    this.entries = [];
  }
}
