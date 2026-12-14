import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.mjs";

test("the Worker forwards requests to Express and applies Pages CORS", async t => {
  const env = {
    API_ORIGIN: "https://api.example.com",
    APP_URL: "https://site.example.com/d/",
    PROXY_SECRET: "test-only",
  };
  const body = JSON.stringify({ bookId: "existing-book" });
  const upstream = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url.href, env.API_ORIGIN + "/api/v1/books/remove-book?test=1");
    assert.equal(init.method, "DELETE");
    assert.equal(init.redirect, "manual");
    assert.equal(init.headers.get("Authorization"), "Bearer existing-token");
    assert.equal(init.headers.get("X-Bookshelf-Proxy-Secret"), env.PROXY_SECRET);
    assert.equal(init.headers.get("X-Bookshelf-Client-IP"), "192.0.2.1");
    assert.equal(init.headers.has("Cookie"), false);
    assert.equal(await new Response(init.body).text(), body);
    return Response.json({ success: true }, { status: 200 });
  });
  const url = "https://gateway.example.com/api/v1/books/remove-book?test=1";
  const preflight = await worker.fetch(new Request(url, {
    method: "OPTIONS",
    headers: { Origin: "https://site.example.com" },
  }), env);
  assert.equal(preflight.status, 204);
  const denied = await worker.fetch(new Request(url, {
    headers: { Origin: "https://other.example.com" },
  }), env);
  assert.equal(denied.status, 403);
  assert.equal(upstream.mock.callCount(), 0);

  const response = await worker.fetch(new Request(url, {
    method: "DELETE",
    headers: {
      Origin: "https://site.example.com",
      Authorization: "Bearer existing-token",
      Cookie: "test=1",
      "Content-Type": "application/json",
      "CF-Connecting-IP": "192.0.2.1",
      "X-Bookshelf-Client-IP": "192.0.2.2",
    },
    body,
  }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://site.example.com");
  assert.deepEqual(await response.json(), { success: true });
  assert.equal(upstream.mock.callCount(), 1);
});
