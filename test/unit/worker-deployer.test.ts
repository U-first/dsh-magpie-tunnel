import { describe, expect, it } from "vitest";
import {
  CloudflareWorkerDeployer,
  findMatchingZone,
  sanitizeScriptName,
} from "../../src/host/worker-deployer.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("CloudflareWorkerDeployer (zero-CLI REST API auto-deployer)", () => {
  it("validates script names and selects the longest matching Cloudflare zone", () => {
    expect(sanitizeScriptName(undefined)).toEqual({ ok: true, value: "dsh-magpie-tunnel" });
    expect(sanitizeScriptName("  My-Tunnel-1 ")).toEqual({ ok: true, value: "my-tunnel-1" });
    expect(sanitizeScriptName("-bad-start").ok).toBe(false);
    expect(sanitizeScriptName("bad_underscore").ok).toBe(false);

    const zones = [
      { id: "z-root", name: "example.com", status: "active" },
      { id: "z-sub", name: "ai.example.com", status: "active" },
    ];
    expect(findMatchingZone("magpie.ai.example.com", zones)?.id).toBe("z-sub");
    expect(findMatchingZone("magpie.example.com", zones)?.id).toBe("z-root");
    expect(findMatchingZone("example.com", zones)?.id).toBe("z-root");
    expect(findMatchingZone("evil-example.com", zones)).toBeNull();
  });

  it("inspects Cloudflare accounts, workers.dev subdomain, and active zones cleanly", async () => {
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/accounts?per_page=50")) {
        return jsonResponse({
          success: true,
          result: [{ id: "acc-123", name: "Personal Account" }],
        });
      }
      if (url.endsWith("/accounts/acc-123/workers/subdomain")) {
        return jsonResponse({
          success: true,
          result: { subdomain: "alice-dev" },
        });
      }
      if (url.includes("/zones?account.id=acc-123")) {
        return jsonResponse({
          success: true,
          result: [{ id: "zone-1", name: "ohmyai.de5.net", status: "active" }],
        });
      }
      return jsonResponse({ success: false, errors: [{ message: "unexpected" }] }, 404);
    };

    const deployer = new CloudflareWorkerDeployer({ fetchImpl: fetchMock });
    const res = await deployer.inspectAccount({ apiToken: "cf_token_super_secret_12345" });

    expect(res.ok).toBe(true);
    expect(res.selectedAccountId).toBe("acc-123");
    expect(res.workersSubdomain).toBe("alice-dev");
    expect(res.zones).toEqual([{ id: "zone-1", name: "ohmyai.de5.net", status: "active" }]);
  });

  it("uploads Worker + SQLite Durable Object + TUNNEL_SECRET and binds a Custom Domain", async () => {
    const recordedCalls: Array<{ method: string; url: string }> = [];
    let uploadedMetadata: Record<string, unknown> | null = null;
    let uploadedWorkerCode = "";
    let boundDomainBody: Record<string, unknown> | null = null;

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      recordedCalls.push({ method, url });

      if (url.endsWith("/accounts?per_page=50")) {
        return jsonResponse({ success: true, result: [{ id: "acc-1", name: "Main" }] });
      }
      if (url.endsWith("/accounts/acc-1/workers/scripts/dsh-magpie-tunnel/settings")) {
        return jsonResponse({ success: false, errors: [{ code: 10007, message: "not found" }] }, 404);
      }
      if (method === "PUT" && url.endsWith("/accounts/acc-1/workers/scripts/dsh-magpie-tunnel")) {
        const fd = init?.body as FormData;
        const metaPart = fd.get("metadata") as Blob;
        const workerPart = fd.get("worker.mjs") as Blob;
        uploadedMetadata = JSON.parse(await metaPart.text()) as Record<string, unknown>;
        uploadedWorkerCode = await workerPart.text();
        return jsonResponse({ success: true, result: { id: "dsh-magpie-tunnel" } });
      }
      if (url.includes("/zones?account.id=acc-1")) {
        return jsonResponse({
          success: true,
          result: [{ id: "zone-99", name: "ohmyai.de5.net", status: "active" }],
        });
      }
      if (method === "PUT" && url.endsWith("/accounts/acc-1/workers/domains")) {
        boundDomainBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return jsonResponse({
          success: true,
          result: { id: "dom-1", hostname: "magpie.ohmyai.de5.net" },
        });
      }
      if (url === "https://magpie.ohmyai.de5.net/_dmt/health") {
        return jsonResponse({ ok: true, protocol: 1, connected: false, activeStreams: 0 });
      }
      return jsonResponse({ success: false }, 404);
    };

    const deployer = new CloudflareWorkerDeployer({
      fetchImpl: fetchMock,
      workerSource: "export class TunnelDurableObject {}; export default { fetch() {} };",
      generateSecret: () => "generated_secret_token_xyz_987654",
    });

    const exec = await deployer.deployEdgeWorker(
      {
        apiToken: "cf_one_shot_token_abc",
        hostname: "https://Magpie.OhMyAI.de5.net/",
      },
      "",
    );

    expect(exec.result.ok).toBe(true);
    expect(exec.workerSecret).toBe("generated_secret_token_xyz_987654");
    expect(exec.result.workerUrl).toBe("https://magpie.ohmyai.de5.net");
    expect(exec.result.hostname).toBe("magpie.ohmyai.de5.net");
    expect(exec.result.routeKind).toBe("custom-domain");
    expect(exec.result.secretRotated).toBe(true);
    expect(exec.result.healthVerified).toBe(true);

    expect(uploadedMetadata).toMatchObject({
      main_module: "worker.mjs",
      migrations: {
        new_tag: "v1",
        new_sqlite_classes: ["TunnelDurableObject"],
      },
      bindings: [
        {
          type: "durable_object_namespace",
          name: "TUNNEL_DO",
          class_name: "TunnelDurableObject",
        },
        {
          type: "secret_text",
          name: "TUNNEL_SECRET",
          text: "generated_secret_token_xyz_987654",
        },
      ],
    });
    expect(uploadedWorkerCode).toContain("TunnelDurableObject");

    expect(boundDomainBody).toEqual({
      hostname: "magpie.ohmyai.de5.net",
      service: "dsh-magpie-tunnel",
      environment: "production",
      zone_id: "zone-99",
    });
    expect(recordedCalls.length).toBe(6);
  });

  it("deploys zero-domain free *.workers.dev endpoint when hostname is blank", async () => {
    let enabledSubdomain = false;
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/accounts?per_page=50")) {
        return jsonResponse({ success: true, result: [{ id: "acc-free", name: "Free" }] });
      }
      if (url.endsWith("/accounts/acc-free/workers/scripts/my-magpie/settings")) {
        return jsonResponse({ success: false }, 404);
      }
      if (method === "PUT" && url.endsWith("/accounts/acc-free/workers/scripts/my-magpie")) {
        return jsonResponse({ success: true, result: { id: "my-magpie" } });
      }
      if (method === "GET" && url.endsWith("/accounts/acc-free/workers/subdomain")) {
        return jsonResponse({ success: true, result: { subdomain: "myhandle" } });
      }
      if (method === "POST" && url.endsWith("/accounts/acc-free/workers/scripts/my-magpie/subdomain")) {
        const body = JSON.parse(String(init?.body)) as { enabled?: boolean };
        enabledSubdomain = Boolean(body.enabled);
        return jsonResponse({ success: true, result: { enabled: true } });
      }
      if (url === "https://my-magpie.myhandle.workers.dev/_dmt/health") {
        return jsonResponse({ ok: true, protocol: 1, connected: false, activeStreams: 0 });
      }
      return jsonResponse({ success: false }, 404);
    };

    const deployer = new CloudflareWorkerDeployer({
      fetchImpl: fetchMock,
      workerSource: "export default {};",
      generateSecret: () => "free_tier_secret_123456",
    });

    const exec = await deployer.deployEdgeWorker(
      { apiToken: "cf_free_token_999", scriptName: "my-magpie", hostname: "" },
      "",
    );

    expect(exec.result.ok).toBe(true);
    expect(enabledSubdomain).toBe(true);
    expect(exec.result.routeKind).toBe("workers-dev");
    expect(exec.result.workerUrl).toBe("https://my-magpie.myhandle.workers.dev");
    expect(exec.result.hostname).toBe("my-magpie.myhandle.workers.dev");
  });

  it("handles idempotent re-deploy by preserving existing secret and retrying without migrations on already-applied error", async () => {
    const uploadMetadataAttempts: Array<Record<string, unknown>> = [];

    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/accounts/acc-1/workers/scripts/dsh-magpie-tunnel/settings")) {
        return jsonResponse({ success: false, errors: [{ message: "forbidden" }] }, 403);
      }
      if (method === "PUT" && url.endsWith("/accounts/acc-1/workers/scripts/dsh-magpie-tunnel")) {
        const fd = init?.body as FormData;
        const meta = JSON.parse(await (fd.get("metadata") as Blob).text()) as Record<string, unknown>;
        uploadMetadataAttempts.push(meta);
        if (meta.migrations) {
          return jsonResponse(
            {
              success: false,
              errors: [{ code: 10066, message: "Migration tag 'v1' has already been applied" }],
            },
            400,
          );
        }
        return jsonResponse({ success: true, result: { id: "dsh-magpie-tunnel" } });
      }
      if (method === "GET" && url.endsWith("/accounts/acc-1/workers/subdomain")) {
        return jsonResponse({ success: true, result: { subdomain: "demo" } });
      }
      if (method === "POST" && url.endsWith("/accounts/acc-1/workers/scripts/dsh-magpie-tunnel/subdomain")) {
        return jsonResponse({ success: true, result: { enabled: true } });
      }
      if (url === "https://dsh-magpie-tunnel.demo.workers.dev/_dmt/health") {
        return jsonResponse({ ok: true, protocol: 1, connected: false, activeStreams: 0 });
      }
      return jsonResponse({ success: false }, 404);
    };

    const deployer = new CloudflareWorkerDeployer({
      fetchImpl: fetchMock,
      workerSource: "export default {};",
    });

    const exec = await deployer.deployEdgeWorker(
      { apiToken: "cf_redeploy_token_111", accountId: "acc-1" },
      "existing_preserved_secret_777",
    );

    expect(exec.result.ok).toBe(true);
    expect(exec.result.secretRotated).toBe(false);
    expect(exec.workerSecret).toBe("existing_preserved_secret_777");
    expect(uploadMetadataAttempts).toHaveLength(2);
    expect(uploadMetadataAttempts[0]?.migrations).toBeDefined();
    expect(uploadMetadataAttempts[1]?.migrations).toBeUndefined();
  });

  it("redacts one-shot apiToken from Cloudflare API error messages and logs", async () => {
    const rawToken = "cf_super_secret_token_never_leak_999";
    const logs: string[] = [];
    const fetchMock: typeof fetch = async () =>
      jsonResponse(
        {
          success: false,
          errors: [{ code: 9109, message: `Invalid token ${rawToken}` }],
        },
        401,
      );

    const deployer = new CloudflareWorkerDeployer({
      fetchImpl: fetchMock,
      workerSource: "export default {};",
    });

    const exec = await deployer.deployEdgeWorker({ apiToken: rawToken }, "", (_lvl, line) => {
      logs.push(line);
    });

    expect(exec.result.ok).toBe(false);
    expect(exec.result.error).toContain("[REDACTED]");
    expect(exec.result.error).not.toContain(rawToken);
    expect(logs.join("\n")).not.toContain(rawToken);
  });

  it("treats a backfilled *.workers.dev hostname as a free subdomain re-deploy without searching custom zones", async () => {
    let zoneCalled = false;
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.includes("/zones")) {
        zoneCalled = true;
      }
      if (url.endsWith("/accounts/acc-1/workers/scripts/dsh-magpie-tunnel/settings")) {
        return jsonResponse({ success: true, result: { id: "dsh-magpie-tunnel" } });
      }
      if (method === "PUT" && url.endsWith("/accounts/acc-1/workers/scripts/dsh-magpie-tunnel")) {
        return jsonResponse({ success: true, result: { id: "dsh-magpie-tunnel" } });
      }
      if (method === "GET" && url.endsWith("/accounts/acc-1/workers/subdomain")) {
        return jsonResponse({ success: true, result: { subdomain: "alice-dev" } });
      }
      if (method === "POST" && url.endsWith("/accounts/acc-1/workers/scripts/dsh-magpie-tunnel/subdomain")) {
        return jsonResponse({ success: true, result: { enabled: true } });
      }
      if (url === "https://dsh-magpie-tunnel.alice-dev.workers.dev/_dmt/health") {
        throw new Error("TLS propagation still pending");
      }
      return jsonResponse({ success: false }, 404);
    };

    const deployer = new CloudflareWorkerDeployer({
      fetchImpl: fetchMock,
      workerSource: "export default {};",
    });

    const exec = await deployer.deployEdgeWorker(
      {
        apiToken: "cf_redeploy_workers_dev_token",
        accountId: "acc-1",
        hostname: "dsh-magpie-tunnel.alice-dev.workers.dev",
      },
      "existing_secret_abc",
    );

    expect(zoneCalled).toBe(false);
    expect(exec.result.ok).toBe(true);
    expect(exec.result.routeKind).toBe("workers-dev");
    expect(exec.result.workerUrl).toBe("https://dsh-magpie-tunnel.alice-dev.workers.dev");
    const healthStep = exec.result.steps.find((s) => s.id === "health");
    expect(healthStep?.status).toBe("pending");
  });

  it("auto-registers workers.dev subdomain on [10063] and returns subdomainSetupUrl when forbidden", async () => {
    let putSubdomainCalled = false;
    const autoSuccessFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/accounts?per_page=50")) {
        return jsonResponse({ success: true, result: [{ id: "acc-new", name: "New" }] });
      }
      if (url.endsWith("/accounts/acc-new/workers/scripts/dsh-magpie-tunnel/settings")) {
        return jsonResponse({ success: false }, 404);
      }
      if (method === "PUT" && url.endsWith("/accounts/acc-new/workers/scripts/dsh-magpie-tunnel")) {
        if (!putSubdomainCalled) {
          return jsonResponse(
            {
              success: false,
              errors: [{ code: 10063, message: "You need a workers.dev subdomain in order to proceed" }],
            },
            403,
          );
        }
        return jsonResponse({ success: true, result: { id: "dsh-magpie-tunnel" } });
      }
      if (method === "PUT" && url.endsWith("/accounts/acc-new/workers/subdomain")) {
        putSubdomainCalled = true;
        return jsonResponse({ success: true, result: { subdomain: "dsh-auto" } });
      }
      if (method === "GET" && url.endsWith("/accounts/acc-new/workers/subdomain")) {
        if (!putSubdomainCalled) {
          return jsonResponse({ success: false, errors: [{ code: 10007, message: "not found" }] }, 404);
        }
        return jsonResponse({ success: true, result: { subdomain: "dsh-auto" } });
      }
      if (method === "POST" && url.endsWith("/accounts/acc-new/workers/scripts/dsh-magpie-tunnel/subdomain")) {
        return jsonResponse({ success: true, result: { enabled: true } });
      }
      if (url === "https://dsh-magpie-tunnel.dsh-auto.workers.dev/_dmt/health") {
        return jsonResponse({ ok: true, protocol: 1, connected: false, activeStreams: 0 });
      }
      return jsonResponse({ success: false }, 404);
    };

    const okDeployer = new CloudflareWorkerDeployer({
      fetchImpl: autoSuccessFetch,
      workerSource: "export default {};",
      generateSecret: () => "auto_sub_secret_123",
    });
    const okExec = await okDeployer.deployEdgeWorker({ apiToken: "cf_new_acc_token" }, "");
    expect(putSubdomainCalled).toBe(true);
    expect(okExec.result.ok).toBe(true);
    expect(okExec.result.workerUrl).toBe("https://dsh-magpie-tunnel.dsh-auto.workers.dev");

    // When PUT /workers/subdomain is forbidden, surface a direct Dashboard setup link
    const forbiddenFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/accounts?per_page=50")) {
        return jsonResponse({ success: true, result: [{ id: "acc-lock", name: "Locked" }] });
      }
      if (url.endsWith("/accounts/acc-lock/workers/scripts/dsh-magpie-tunnel/settings")) {
        return jsonResponse({ success: false }, 404);
      }
      if (method === "PUT" && url.endsWith("/accounts/acc-lock/workers/scripts/dsh-magpie-tunnel")) {
        return jsonResponse(
          {
            success: false,
            errors: [{ code: 10063, message: "You need a workers.dev subdomain in order to proceed" }],
          },
          403,
        );
      }
      if (method === "PUT" && url.endsWith("/accounts/acc-lock/workers/subdomain")) {
        return jsonResponse({ success: false, errors: [{ code: 10000, message: "Forbidden" }] }, 403);
      }
      return jsonResponse({ success: false }, 404);
    };

    const lockedDeployer = new CloudflareWorkerDeployer({
      fetchImpl: forbiddenFetch,
      workerSource: "export default {};",
    });
    const lockedExec = await lockedDeployer.deployEdgeWorker({ apiToken: "cf_locked_token" }, "");
    expect(lockedExec.result.ok).toBe(false);
    expect(lockedExec.result.subdomainSetupUrl).toBe(
      "https://dash.cloudflare.com/acc-lock/workers-and-pages",
    );
  });

  it("discovers existing Worker domains and avoids legacy occupied DNS hostnames on inspect", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/accounts?per_page=50")) {
        return jsonResponse({ success: true, result: [{ id: "acc-1", name: "Main" }] });
      }
      if (url.endsWith("/accounts/acc-1/workers/subdomain")) {
        return jsonResponse({ success: true, result: { subdomain: "demo" } });
      }
      if (url.includes("/zones?account.id=acc-1")) {
        return jsonResponse({
          success: true,
          result: [
            { id: "zone-1", name: "example.com", status: "active" },
            { id: "zone-2", name: "fresh.net", status: "active" },
          ],
        });
      }
      if (url.endsWith("/accounts/acc-1/workers/domains")) {
        return jsonResponse({
          success: true,
          result: [
            { hostname: "ws.example.com", service: "dsh-magpie-tunnel", zone_name: "example.com" },
          ],
        });
      }
      if (url.includes("/zones/zone-1/dns_records")) {
        return jsonResponse({
          success: true,
          result: [{ name: "magpie.example.com", type: "CNAME" }],
        });
      }
      if (url.includes("/zones/zone-2/dns_records")) {
        return jsonResponse({
          success: true,
          result: [{ name: "magpie.fresh.net", type: "CNAME" }],
        });
      }
      return jsonResponse({ success: false }, 404);
    };

    const deployer = new CloudflareWorkerDeployer({ fetchImpl: mockFetch });
    const inspected = await deployer.inspectAccount({ apiToken: "cf_tok" });
    expect(inspected.ok).toBe(true);
    expect(inspected.existingWorkerDomains).toEqual(["ws.example.com"]);
    // zone-1 reuses existing ws.example.com; zone-2 skips occupied magpie.fresh.net -> relay.fresh.net
    expect(inspected.recommendedHostnames).toEqual(["ws.example.com", "relay.fresh.net"]);
  });

  it("returns structured dnsConflict recovery info on HTTP 409 [100117]", async () => {
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/accounts?per_page=50")) {
        return jsonResponse({ success: true, result: [{ id: "acc-409", name: "Main" }] });
      }
      if (url.endsWith("/accounts/acc-409/workers/scripts/dsh-magpie-tunnel/settings")) {
        return jsonResponse({ success: true, result: {} });
      }
      if (method === "PUT" && url.endsWith("/accounts/acc-409/workers/scripts/dsh-magpie-tunnel")) {
        return jsonResponse({ success: true, result: { id: "dsh-magpie-tunnel" } });
      }
      if (url.includes("/zones?account.id=acc-409")) {
        return jsonResponse({
          success: true,
          result: [{ id: "zone-409", name: "ohmyai.de5.net", status: "active" }],
        });
      }
      if (method === "PUT" && url.endsWith("/accounts/acc-409/workers/domains")) {
        return jsonResponse(
          {
            success: false,
            errors: [
              {
                code: 100117,
                message:
                  "Hostname 'magpie.ohmyai.de5.net' already has externally managed DNS records (A, CNAME, etc).",
              },
            ],
          },
          409,
        );
      }
      if (method === "GET" && url.endsWith("/accounts/acc-409/workers/domains")) {
        return jsonResponse({
          success: true,
          result: [
            { hostname: "ws.ohmyai.de5.net", service: "dsh-magpie-tunnel", zone_name: "ohmyai.de5.net" },
          ],
        });
      }
      if (url.includes("/zones/zone-409/dns_records")) {
        return jsonResponse({
          success: true,
          result: [{ name: "magpie.ohmyai.de5.net", type: "CNAME" }],
        });
      }
      return jsonResponse({ success: false }, 404);
    };

    const deployer = new CloudflareWorkerDeployer({
      fetchImpl: mockFetch,
      workerSource: "export default {};",
      generateSecret: () => "sec_409",
    });
    const exec = await deployer.deployEdgeWorker(
      { apiToken: "cf_tok_409", hostname: "magpie.ohmyai.de5.net" },
      "",
    );
    expect(exec.result.ok).toBe(false);
    expect(exec.result.dnsConflict).toEqual({
      hostname: "magpie.ohmyai.de5.net",
      zoneName: "ohmyai.de5.net",
      suggestedHostname: "ws.ohmyai.de5.net",
      dnsManageUrl: "https://dash.cloudflare.com/acc-409/ohmyai.de5.net/dns/records",
    });
  });

  it("includes nested network error cause and redacts secrets when fetch fails", async () => {
    const failingFetch: typeof fetch = async () => {
      const err = new TypeError("fetch failed") as TypeError & {
        cause?: { code: string; message: string };
      };
      err.cause = {
        code: "ECONNRESET",
        message: "other side closed for token cf_secret_leak_999",
      };
      throw err;
    };

    const deployer = new CloudflareWorkerDeployer({
      fetchImpl: failingFetch,
      workerSource: "export default {};",
    });
    const inspected = await deployer.inspectAccount({ apiToken: "cf_secret_leak_999" });
    expect(inspected.ok).toBe(false);
    expect(inspected.error).toContain("ECONNRESET");
    expect(inspected.error).toContain("other side closed");
    expect(inspected.error).not.toContain("cf_secret_leak_999");
  });
});
