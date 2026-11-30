import http from "node:http";

const args = process.argv.slice(2);
const mode = process.env.FAKE_MODE || "normal";

let metricsAddr = "127.0.0.1:20241";
let quickUrlArg = "";
let hasConfigArg = false;

for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--metrics" && args[i + 1]) {
    metricsAddr = args[i + 1];
    i += 1;
  } else if (args[i] === "--url" && args[i + 1]) {
    quickUrlArg = args[i + 1];
    i += 1;
  } else if (args[i] === "--config" && args[i + 1]) {
    hasConfigArg = true;
    i += 1;
  }
}

const [host, portStr] = metricsAddr.split(":");
const port = Number(portStr || "20241");

if (mode === "crash_early") {
  console.error("ERR simulated startup failure with sk-magpie-key-earlyLeak123");
  process.exit(2);
}

// Token mode check: `tunnel run` without `--config` expects TUNNEL_TOKEN env var
if (!quickUrlArg && !hasConfigArg && args.includes("run") && !process.env.TUNNEL_TOKEN) {
  console.error("ERR missing TUNNEL_TOKEN in fake-cloudflared");
  process.exit(3);
}

const server = http.createServer((req, res) => {
  if (req.url === "/ready") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: 200, readyConnections: 4 }));
    return;
  }
  res.writeHead(404);
  res.end();
});

server.listen(port, host, () => {
  if (quickUrlArg) {
    console.error("INF Your quick Tunnel has been created! Visit it at:");
    console.error("INF |  https://demo-zero-install.trycloudflare.com  |");
  }
  if (process.env.TUNNEL_TOKEN) {
    console.log(`INF token mode started TUNNEL_TOKEN=${process.env.TUNNEL_TOKEN}`);
  }
  console.log(`INF fake-cloudflared ready on ${host}:${port} token=sk-magpie-key-shouldBeRedacted`);
  if (mode === "crash_later") {
    setTimeout(() => {
      console.error("ERR simulated unexpected sidecar crash");
      process.exit(1);
    }, 350);
  }
});

const shutdown = () => {
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 250).unref();
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
