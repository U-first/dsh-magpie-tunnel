import { describe, expect, it } from "vitest";
import { LogBuffer } from "../../src/host/log-buffer.js";
import { redactSensitive } from "../../src/shared/redact.js";

describe("sensitive credential redaction and log buffer", () => {
  it("redacts Magpie keys, Bearer tokens, TunnelSecret, CLI tokens, and JWTs", () => {
    const sample = [
      "Authorization: Bearer abcdef1234567890",
      "key=sk-magpie-key-superSecretToken_99",
      '{"TunnelSecret":"base64VerySecretValue=="}',
      "cloudflared tunnel run --token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123456",
      "x-api-key: mySecretApiKey123",
    ].join(" | ");

    const redacted = redactSensitive(sample);
    expect(redacted).not.toContain("abcdef1234567890");
    expect(redacted).not.toContain("superSecretToken_99");
    expect(redacted).not.toContain("base64VerySecretValue");
    expect(redacted).not.toContain("signature123456");
    expect(redacted).not.toContain("mySecretApiKey123");

    expect(redacted).toContain("Bearer [REDACTED]");
    expect(redacted).toContain("sk-magpie-key-[REDACTED]");
    expect(redacted).toContain('"TunnelSecret":"[REDACTED]"');
    expect(redacted).toContain("--token [REDACTED]");
  });

  it("caps log buffer capacity, strips ANSI codes, and redacts lines automatically", () => {
    const buf = new LogBuffer(12);
    for (let i = 0; i < 20; i += 1) {
      buf.pushChunk("engine", `\x1b[31mERR line ${i} sk-magpie-key-secret${i}\x1b[0m\n`);
    }
    const entries = buf.list();
    expect(entries).toHaveLength(12);
    expect(entries[0]?.level).toBe("error");
    expect(entries[0]?.message).not.toContain("\x1b[");
    expect(entries[0]?.message).toContain("sk-magpie-key-[REDACTED]");
    expect(entries[entries.length - 1]?.message).toContain("line 19");
  });
});
