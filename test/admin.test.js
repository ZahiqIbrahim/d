const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const bcrypt = require("bcrypt");
const express = require("express");
const UserLibrary = require("../src/models/UserLibrary");
const adminRoutes = require("../src/routes/adminRoutes");
const errorMiddleware = require("../src/middleware/errorMiddleware");
const { generateToken, verifyToken } = require("../src/services/auth/jwtService");

test("only the configured administrator can open library statistics", async (t) => {
  const email = "admin@example.test";
  const password = "fixture-only-password";
  process.env.ADMIN_EMAIL = email;
  process.env.ADMIN_PASSWORD_HASH = await bcrypt.hash(password, 4);
  process.env.ADMIN_JWT_SECRET = "fixture-admin-signing-key-at-least-32-characters";
  process.env.JWT_SECRET = "fixture-member-signing-key";

  const aggregate = t.mock.method(UserLibrary, "aggregate", async () => [{
    totals: [{ totalLibraries: 26, totalBooks: 4, booksRead: 3 }],
    libraries: [{ id: "library-26", userId: "shelf-owner", name: "Example library", totalBooks: 2, booksRead: 1, likes: 3 }],
  }]);
  const app = express();
  app.use(express.json());
  app.use("/admin", adminRoutes);
  app.use(errorMiddleware);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}/admin`;

  function login(credentials) {
    return fetch(`${origin}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials),
    });
  }

  assert.equal((await fetch(`${origin}/stats`)).status, 401);
  const memberToken = generateToken({ _id: email });
  assert.equal((await fetch(`${origin}/stats`, {
    headers: { Authorization: `Bearer ${memberToken}` },
  })).status, 401);
  assert.equal((await login({ email, password: "wrong-password" })).status, 401);
  assert.equal((await login({ email: "other@example.test", password })).status, 401);
  assert.equal(aggregate.mock.callCount(), 0);

  const response = await login({ email, password });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const { data: { token, expiresIn } } = await response.json();
  assert.equal(expiresIn, 1800);
  assert.throws(() => verifyToken(token), /invalid signature/);

  const headers = { Authorization: `Bearer ${token}` };
  assert.equal((await fetch(`${origin}/stats?page=0`, { headers })).status, 400);
  const stats = await fetch(`${origin}/stats?page=2`, { headers });
  assert.equal(stats.status, 200);
  const { data } = await stats.json();
  assert.deepEqual(data.summary, { totalLibraries: 26, totalBooks: 4, booksRead: 3, unreadBooks: 1 });
  assert.equal(data.libraries[0].name, "Example library");
  assert.equal(data.libraries[0].userId, "shelf-owner");
  assert.equal(data.libraries[0].likes, 3);
  assert.equal(data.totalPages, 2);
  assert.equal(aggregate.mock.calls[0].arguments[0].at(-1).$facet.libraries[1].$skip, 25);
});
