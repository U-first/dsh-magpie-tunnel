import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../src/shared/defaults.js";
import { renderCloudflaredConfigYaml } from "../../src/host/engines/cloudflared/config-gen.js";

describe("cloudflared runtime config.yml generator", () => {
  it("generates valid YAML preserving Windows paths and http2 protocol", () => {
    const yaml = renderCloudflaredConfigYaml({
      ...DEFAULT_CONFIG,
      tunnelId: "87aabbd3-b2bb-4978-a966-a7f91ecd8e64",
      credentialsFile: "C:\\Users\\28051\\.cloudflared\\87aabbd3-b2bb-4978-a966-a7f91ecd8e64.json",
      hostname: "magpie.ohmyai.de5.net",
      originUrl: "http://127.0.0.1:3425",
      protocol: "http2",
      noTlsVerify: true,
    });

    expect(yaml).toContain("tunnel: '87aabbd3-b2bb-4978-a966-a7f91ecd8e64'");
    expect(yaml).toContain(
      "credentials-file: 'C:\\Users\\28051\\.cloudflared\\87aabbd3-b2bb-4978-a966-a7f91ecd8e64.json'",
    );
    expect(yaml).toContain("protocol: http2");
    expect(yaml).toContain("- hostname: 'magpie.ohmyai.de5.net'");
    expect(yaml).toContain("service: 'http://127.0.0.1:3425'");
    expect(yaml).toContain("noTLSVerify: true");
    expect(yaml).toContain("- service: http_status:404");
  });

  it("omits protocol when set to auto", () => {
    const yaml = renderCloudflaredConfigYaml({
      ...DEFAULT_CONFIG,
      tunnelId: "demo-tunnel",
      credentialsFile: "/tmp/demo.json",
      hostname: "demo.example.com",
      protocol: "auto",
    });
    expect(yaml).not.toContain("protocol:");
  });
});
