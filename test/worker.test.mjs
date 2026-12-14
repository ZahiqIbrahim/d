import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.mjs";
import { bearer, emailCode } from "../worker/email-auth.mjs";

test("direct Worker handles Pages CORS, authentication rate limits and MongoDB routing", async () => {
  const env = {
    APP_URL: "https://site.example.com/",
    AUTH_LIMIT: { limit: async () => ({ success: false }) },
    DATABASE: {
      getByName: () => ({ fetch: async () => Response.json({ database: "connected" }) }),
    },
  };
  const url = "https://api.example.com/api/v1/";
  const origin = { Origin: "https://site.example.com" };
  const preflight = await worker.fetch(new Request(url + "auth/code", { method: "OPTIONS", headers: origin }), env);
  assert.equal(preflight.status, 204);
  const blocked = await worker.fetch(new Request(url + "auth/code", { method: "POST", headers: origin }), env);
  assert.equal(blocked.status, 429);
  const result = await worker.fetch(new Request(url + "health/hello", { headers: origin }), env);
  assert.equal(result.headers.get("Access-Control-Allow-Origin"), origin.Origin);
  assert.deepEqual(await result.json(), { database: "connected" });
  const denied = await worker.fetch(new Request(url + "health/hello", { headers: { Origin: "https://other.example.com" } }), env);
  assert.equal(denied.status, 403);
});

test("admin email codes are single-use and cannot authenticate a regular session", async t => {
  const env = {
    ADMIN_EMAIL: "admin@example.test", RESEND_API_KEY: "fixture", RESEND_FROM_EMAIL: "sender@example.test",
    JWT_SECRET: "member-fixture-" + "1".repeat(32),
    OTP_SECRET: "code-fixture-" + "2".repeat(32),
    ADMIN_JWT_SECRET: "admin-fixture-" + "3".repeat(32),
  };
  let challenge;
  let code;
  t.mock.method(globalThis, "fetch", async (_url, request) => {
    code = JSON.parse(request.body).text.match(/\b\d{6}\b/)[0];
    return new Response(null, { status: 200 });
  });
  const db = {
    collection(name) {
      assert.equal(name === "bookshelflogincodes" || name === "users" || name === "userlibraries", true);
      return {
        async updateOne(filter, update) {
          if (update.$set?.nonce) challenge = { _id: filter._id, ...update.$set };
          else if (challenge?.digest && filter.digest === challenge.digest) {
            challenge.attempts = update.$set.attempts;
            delete challenge.digest;
            return { modifiedCount: 1 };
          }
          return { modifiedCount: 0 };
        },
        async findOneAndUpdate(filter) {
          if (!challenge?.digest || challenge._id !== filter._id || challenge.attempts >= filter.attempts.$lt)
            return null;
          challenge.attempts++;
          return { ...challenge };
        },
      };
    },
  };
  const body = { email: env.ADMIN_EMAIL };
  await emailCode(db, env, body, { admin: true, verify: false });
  assert.match(code, /^\d{6}$/);
  assert.doesNotMatch(JSON.stringify(challenge), new RegExp('"'+ code +'"'));
  const admin = await emailCode(db, env, { ...body, code }, { admin: true, verify: true });
  const request = new Request("https://api.example.com", { headers: { Authorization: "Bearer " + admin.token } });
  assert.equal(bearer(request, env, true), env.ADMIN_EMAIL);
  assert.throws(() => bearer(request, env), { status: 401 });
  await assert.rejects(emailCode(db, env, { ...body, code }, { admin: true, verify: true }), { status: 401 });
});
