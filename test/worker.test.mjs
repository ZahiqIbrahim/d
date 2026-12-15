import assert from "node:assert/strict";
import test from "node:test";
import worker from "../worker/index.mjs";
import { bearer, passwordSignIn } from "../worker/password-auth.mjs";
import bcrypt from "bcrypt";
import { listLibraries } from "../src/services/libraryDirectory.js";
import { libraryUserId, readLike, setLike } from "../src/services/libraryLikes.js";
import { manageBook, objectId } from "../worker/library.mjs";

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

test("community searches library names literally and paginates a likes-first public listing", async () => {
  const collection = {
    aggregate(pipeline) {
      assert.deepEqual(pipeline[0].$match, { libraryName: { $regex: "A\\+B", $options: "i" } });
      assert.deepEqual(pipeline[2].$sort, { likes: -1, libraryName: 1, _id: 1 });
      assert.equal(pipeline[3].$skip, 20);
      assert.equal(pipeline[4].$limit, 21);
      assert.deepEqual(Object.keys(pipeline[5].$project), ["_id", "userId", "name", "likes", "totalBooks"]);
      return { toArray: async () => Array.from({ length: 21 }, (_, index) => ({
        userId: String(index), name: "A+B", likes: 21 - index, totalBooks: 1,
      })) };
    },
  };
  const result = await listLibraries(collection, " A+B ", "2");
  assert.equal(result.libraries.length, 20);
  assert.equal(result.libraries[0].likes, 21);
  assert.equal(result.hasMore, true);
  await assert.rejects(listLibraries(collection, "", "-1"), { statusCode: 400 });
});

test("liking twice or unliking twice changes the count only once per member", async () => {
  const owner = libraryUserId("67992dcf4f78a7bbbabff321");
  const first = libraryUserId("67992dcf4f78a7bbbabff322");
  const second = libraryUserId("67992dcf4f78a7bbbabff323");
  const shelf = { _id: libraryUserId("67992dcf4f78a7bbbabff324"), likeCount: 0 };
  const votes = new Set();
  const session = { withTransaction: callback => callback() };
  const client = { withSession: callback => callback(session) };
  const db = {
    collection(name) {
      if (name === "userlibraries") return {
        findOne: async () => ({ ...shelf }),
        findOneAndUpdate: async (_filter, update, options) => {
          assert.equal(options.session, session);
          shelf.likeCount += update.$inc.likeCount;
          return { ...shelf };
        },
      };
      assert.equal(name, "librarylikes");
      return {
        findOne: async ({ _id }) => votes.has(_id) ? { _id } : null,
        updateOne: async ({ _id }, _update, options) => {
          assert.equal(options.session, session);
          const added = !votes.has(_id);
          votes.add(_id);
          return { upsertedCount: Number(added) };
        },
        deleteOne: async ({ _id }, options) => {
          assert.equal(options.session, session);
          return { deletedCount: Number(votes.delete(_id)) };
        },
      };
    },
  };
  assert.deepEqual(await setLike(db, client, owner, first, true), { likes: 1, liked: true });
  assert.deepEqual(await setLike(db, client, owner, first, true), { likes: 1, liked: true });
  assert.deepEqual(await setLike(db, client, owner, second, true), { likes: 2, liked: true });
  assert.deepEqual(await setLike(db, client, owner, first, false), { likes: 1, liked: false });
  assert.deepEqual(await setLike(db, client, owner, first, false), { likes: 1, liked: false });
  assert.deepEqual(await readLike(db, owner, second), { likes: 1, liked: true });
});

test("only the owner can save a favorite and its quote", async () => {
  const user = objectId("67992dcf4f78a7bbbabff321");
  const bookId = "67992dcf4f78a7bbbabff322";
  const session = { withTransaction: callback => callback() };
  const client = { withSession: callback => callback(session) };
  let ownsBook = true;
  let saved;
  const db = { collection(name) {
    if (name === "userlibraries") return { findOne: async () => ownsBook ? { _id: user } : null };
    return { updateOne: async (_filter, update) => { saved = update.$set; return { matchedCount: 1 }; } };
  } };
  const body = { bookId, favorite: true, favoriteQuote: "A favorite passage" };
  await manageBook(db, client, user, "PATCH", "/books/favorite", body, "");
  assert.deepEqual(saved, { favorite: true, favoriteQuote: "A favorite passage" });
  ownsBook = false;
  await assert.rejects(manageBook(db, client, user, "PATCH", "/books/favorite", body, ""), { status: 404 });
});
