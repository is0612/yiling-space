import assert from "node:assert/strict";
import http from "node:http";
import { probeDesktopWeb, waitDesktopWeb, desktopWebFailure } from "./desktop-web-readiness.mjs";
let status = 503, body = "Nuxt starting", type = "text/html";
const server = http.createServer((_req, response) => { response.writeHead(status, { "content-type": type }); response.end(body); });
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}`;
try {
  assert.deepEqual(await probeDesktopWeb(url), { ready: false, status: 503, reason: "http_error" });
  status = 500; type = "application/json"; body = JSON.stringify({ message: "private database password and stack" });
  const events = [];
  // 窗口要够长，让同一条失败真的被重复探测到（去重才有意义）；70ms 在慢机上连首次请求都可能跑不完。
  const failed = await waitDesktopWeb(url, { totalMs: 400, intervalMs: 10, onProbe: result => events.push(result) });
  assert.equal(failed.status, 500);
  assert.equal(failed.reason, "http_error", "必须在超时后仍返回最后一次真实观测，而不是被截短的探测结果");
  assert.equal(events.length, 1, "identical failures should not flood startup logs");
  const diagnostic = desktopWebFailure(failed, 400) + JSON.stringify(events);
  assert(diagnostic.includes("HTTP 500"));
  assert(!diagnostic.includes("private database"), "response body must not leak into diagnostics");
  status = 200; type = "text/html"; body = "Nuxt loading";
  assert.equal((await probeDesktopWeb(url)).reason, "unexpected_content");
  type = "application/json"; body = JSON.stringify({ ok: true, service: "another-service" });
  assert.equal((await probeDesktopWeb(url)).reason, "invalid_health");
  body = JSON.stringify({ ok: true, service: "yiling-space" });
  assert.equal((await waitDesktopWeb(url, { totalMs: 1000 })).ready, true);
} finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
// 端口关掉后必须是「真的连不上」，而不是被我们自己的超时伪装成的失败。
const closed = await probeDesktopWeb(url);
assert.equal(closed.reason, "request_failed");
assert.equal(closed.timedOut, false);
console.log("Desktop readiness passed: 503 startup, 500 diagnostics without secrets, HTML/wrong service rejection, real JSON readiness and closed port.");
