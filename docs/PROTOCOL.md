# DMT v1 Binary Multiplexing Wire Protocol (`dmt.v1`)

`dsh-magpie-tunnel` implements a zero-dependency, 6-frame binary multiplexing protocol shared identically between the local Node.js Host engine (`src/host/engines/worker-ws/`) and the Cloudflare Edge Worker + Hibernatable Durable Object (`src/edge/`).

Single source of truth: [`src/protocol/frames.ts`](../src/protocol/frames.ts) and [`src/protocol/flow-control.ts`](../src/protocol/flow-control.ts).

---

## 1. Handshake & Authentication

The Host opens a single outbound WebSocket connection to the Cloudflare Edge Worker:

- **Endpoint**: `wss://<worker-host>/_dmt/connect`
- **Subprotocol header**: `Sec-WebSocket-Protocol: dmt.v1, dmt.auth.<TUNNEL_SECRET>`
  - Chosen because standard WHATWG `globalThis.WebSocket` (Node 22+) supports subprotocols natively without placing secrets in URL query strings (which leak into access logs).
  - Non-browser / custom clients may alternatively pass `Authorization: Bearer <TUNNEL_SECRET>` alongside `Sec-WebSocket-Protocol: dmt.v1`.
- **Edge verification**: The Durable Object compares the presented secret against its `TUNNEL_SECRET` binding using constant-time byte comparison (`timingSafeEqual` equivalent over fixed-length XOR loop).
- **Negotiated response**: `101 Switching Protocols` with `Sec-WebSocket-Protocol: dmt.v1` and `x-dmt-protocol: 1`.
- **Single active control socket**: Accepting a new authenticated control socket atomically replaces any stale socket (`close(4001, "Replaced by newer tunnel connection")`) and fails obsolete in-flight streams with `502`.

---

## 2. Frame Layout

Every multiplexed message on the control WebSocket is a **binary** frame:

```text
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|   Type (u8)   |               Stream ID (u32 BE, bytes 1..4)  |
+-+-+-+-+-+-+-+-+                                               +
|               |                 Payload (0..N bytes) ...      |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

- `Type` (1 byte, unsigned): Frame type code (`1..6`). Unknown codes trigger `close(1002, "Protocol error")`.
- `Stream ID` (4 bytes, big-endian `uint32`): Monotonically allocated by the Edge (`>= 1`). `0` is rejected.
- `Payload` (variable): Encoded per frame type below.

### Frame Types

| Code | Name | Direction | Payload Format | Size Limit | Semantics |
| ---: | :--- | :--- | :--- | :--- | :--- |
| `1` | `OPEN` | Edge → Host | UTF-8 JSON `{ method, path, headers: [k,v][], hasBody }` | `256 KiB` | Opens a new HTTP stream toward local Magpie. |
| `2` | `HEAD` | Host → Edge | UTF-8 JSON `{ status, headers: [k,v][], hasBody }` | `256 KiB` | Delivers response status & filtered headers immediately on response arrival. |
| `3` | `DATA` | Bidirectional | Raw bytes | `64 KiB` | Body chunk. Always bounded well below Cloudflare's 1 MiB WebSocket message limit. |
| `4` | `END` | Bidirectional | Empty (`0` bytes) | `0` | Clean half-close of the sender's body stream. |
| `5` | `RESET` | Bidirectional | UTF-8 reason string (encoder truncates to 512 UTF-16 code units) | `≤ 256 KiB` (bounded by control-frame limit) | Aborts the stream immediately and tears down the peer's HTTP socket/controller. |
| `6` | `WINDOW` | Bidirectional | `uint32 BE` `grantBytes` (`>= 1`) | `4` bytes | Grants additional receive-window credit to the peer for `streamId`. |

---

## 3. Streaming SSE & Instant Cancel Propagation

AI inference responses (`text/event-stream`) must stream token-by-token without buffering and abort local generation immediately when a user clicks **Stop** on their client:

```mermaid
sequenceDiagram
    participant Client as Remote AI Client
    participant Edge as Cloudflare Worker / DO
    participant Host as Local DSH Host (worker-ws)
    participant Magpie as Local Magpie (:3425)

    Client->>Edge: POST /v1/chat/completions (stream: true)
    Edge->>Host: OPEN(sid=1, POST, headers, hasBody=true)
    Edge->>Host: DATA(sid=1, JSON body) + END(sid=1)
    Host->>Magpie: http.request(POST /v1/chat/completions)
    Magpie-->>Host: 200 OK (text/event-stream)
    Host->>Edge: HEAD(sid=1, 200, headers, hasBody=true)
    Edge-->>Client: 200 OK (ReadableStream)

    loop Each SSE token chunk
        Magpie-->>Host: data: {"choices":[...]}
        Host->>Edge: DATA(sid=1, chunk)
        Edge-->>Client: controller.enqueue(chunk)
    end

    Note over Client,Magpie: User clicks Stop Generating
    Client--xEdge: Abort / Cancel ReadableStream
    Edge->>Host: RESET(sid=1, "client_aborted")
    Host--xMagpie: req.destroy() (stops local LLM generation)
```

- **Deep-thinking model tolerance**: `EdgeTunnelRelay` defaults `headTimeoutMs` to **300,000 ms (5 minutes)** so slow reasoning models that delay the first response header are not prematurely cut off.

---

## 4. Sliding-Window Backpressure

Each stream maintains independent `SendWindow` and `ReceiveWindow` trackers in both directions:

| Parameter | Default | Purpose |
| :--- | ---: | :--- |
| `MAX_DATA_CHUNK_BYTES` | `64 KiB` | Ensures every WebSocket frame stays far under Cloudflare's 1 MiB message limit. |
| `DEFAULT_INITIAL_WINDOW_BYTES` | `256 KiB` | Initial in-flight credit per stream before requiring a `WINDOW` grant. |
| `WINDOW_REFILL_RATIO` | `0.5` | Receiver emits a `WINDOW` frame once >= 50% of its current window has been drained downstream. |
| `MAX_STREAM_WINDOW_BYTES` | `4 MiB` | Adaptive ceiling: if a full window drains in `< 1s` with zero backlog, the receiver doubles its window up to 4 MiB for fast multimodal uploads/downloads. |
| `DEFAULT_MAX_TOTAL_PENDING_BYTES` | `96 MiB` | Global pending response buffer ceiling across all concurrent streams inside a single Durable Object isolate (`503` + `RESET(sid, "global_buffer_exceeded")` on breach). |

Violation of per-stream window credit (`inFlight + bytes > currentWindow`) triggers an immediate `RESET(sid, "window_exceeded")`, and exceeding the global pending buffer cap triggers `RESET(sid, "global_buffer_exceeded")`, protecting Cloudflare Worker's 128 MiB memory ceiling from runaway or fan-out streams.

---

## 5. Durable Object Hibernation & Zero-Wake Heartbeats

All **text** WebSocket messages are reserved exclusively for heartbeats:

- Host sends `"dmt:ping"` every `15s` (configurable).
- Durable Object configures `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("dmt:ping", "dmt:pong"))`.
- Cloudflare responds `"dmt:pong"` directly at the edge network layer **without waking the hibernated Durable Object**, keeping idle connections effectively free on Cloudflare's free tier.
- On the Host, live tunnel health probes (`probeHealth`) measure actual round-trip latency using `"dmt:ping"` → `"dmt:pong"`.

---

## 6. Edge Security Guards

Before forwarding any request across the WebSocket, the Edge enforces:

1. **Sensitive path deny-list** (`isSensitiveBlockedPath`): Rejects `/.env*`, `/.git*`, `..` traversal segments, and `/node_modules/` with `403 Forbidden` (explicitly allowing `/.well-known/*`).
2. **Hop-by-hop header stripping** (`filterForwardedHeaders`): Strips `connection`, `keep-alive`, `proxy-*`, `te`, `trailer`, `transfer-encoding`, `upgrade`, `host`, and Cloudflare internal `cf-*` headers before proxying.
3. **Origin auth preservation**: Never strips `Authorization` or `x-api-key`, so local Magpie's `401 Unauthorized` authentication gate remains strictly enforced end-to-end.
4. **Health endpoint**: `GET /_dmt/health` returns `{ ok: true, connected: boolean, activeStreams: number, protocol: 1 }` with `Cache-Control: no-store` without exposing secrets.
