import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.mjs";
import { bearer, passwordSignIn } from "../worker/password-auth.mjs";
import bcrypt from "bcrypt";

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
  const preflight = await worker.fetch(new Request(url + "auth/login", { method: "OPTIONS", headers: origin }), env);
  assert.equal(preflight.status, 204);
  const blocked = await worker.fetch(new Request(url + "auth/login", { method: "POST", headers: origin }), env);
  assert.equal(blocked.status, 429);
  const result = await worker.fetch(new Request(url + "health/hello", { headers: origin }), env);
  assert.equal(result.headers.get("Access-Control-Allow-Origin"), origin.Origin);
  assert.deepEqual(await result.json(), { database: "connected" });
  const denied = await worker.fetch(new Request(url + "health/hello", { headers: { Origin: "https://other.example.com" } }), env);
  assert.equal(denied.status, 403);
});

test("the Worker accepts existing bcrypt passwords and keeps admin tokens separate", async () => {
  const password = "fixture-admin-password";
  const env = {
    ADMIN_EMAIL: "admin@example.test",
    ADMIN_PASSWORD_HASH: await bcrypt.hash(password, 4),
    JWT_SECRET: "member-fixture-" + "1".repeat(32),
    ADMIN_JWT_SECRET: "admin-fixture-" + "3".repeat(32),
  };
  const userId = "67992dcf4f78a7bbbabff321";
  const db = { collection: () => ({
    findOne: async () => ({ _id: { toHexString: () => userId }, passwordHash: env.ADMIN_PASSWORD_HASH }),
  }) };
  const body = { email: env.ADMIN_EMAIL, password };
  const admin = await passwordSignIn(db, null, env, body, { admin: true });
  const member = await passwordSignIn(db, null, env, body, { admin: false });
  const request = token => new Request("https://api.example.com", { headers: { Authorization: "Bearer " + token } });
  assert.equal(bearer(request(admin.token), env, true), env.ADMIN_EMAIL);
  assert.equal(bearer(request(member.token), env), userId);
  assert.throws(() => bearer(request(admin.token), env), { status: 401 });
  assert.throws(() => bearer(request(member.token), env, true), { status: 401 });
  await assert.rejects(passwordSignIn(db, null, env, { ...body, password: "wrong" }, { admin: true }), { status: 401 });
});
