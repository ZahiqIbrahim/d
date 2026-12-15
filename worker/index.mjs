import { MongoClient } from "mongodb";
import { PAGE_SIZE, stats } from "../src/services/libraryStats.js";
import { listLibraries } from "../src/services/libraryDirectory.js";
import { readLike, setLike } from "../src/services/libraryLikes.js";
import { deleteUser } from "../src/services/deleteUser.js";
import { bearer, passwordSignIn } from "./password-auth.mjs";
import { jsonBody, requireValue } from "./http.mjs";
import { manageBook, objectId, readLibrary, search } from "./library.mjs";

const authRoutes = new Map([
  ["/auth/login", { admin: false, signup: false }],
  ["/auth/signup", { admin: false, signup: true }],
  ["/admin/login", { admin: true, signup: false }],
]);

function fail(error, headers) {
  const status = error.status || error.statusCode || 500;
  if (status >= 500) console.error("Bookshelf request failed", error.name, error.code);
  return Response.json({
    success: false, message: status < 500 || error.status ? error.message : "Service unavailable",
  }, { status, headers });
}

export class BookshelfDatabase {
  constructor(_state, env) {
    this.env = env;
  }

  async fetch(request) {
    const env = this.env;
    try {
      requireValue(env.MONGODB_URL, 503, "MongoDB is not configured");
      this.client ??= new MongoClient(env.MONGODB_URL, {
        maxPoolSize: 4, minPoolSize: 0, serverSelectionTimeoutMS: 8000,
      });
      await this.client.connect();
      const db = this.client.db(env.MONGODB_DB_NAME || undefined);
      const { pathname, searchParams } = new URL(request.url);
      const method = request.method;
      const path = pathname.slice("/api/v1".length);
      const likePath = path.match(/^\/community\/libraries\/([a-f\d]{24})\/like$/i);
      const adminUserPath = path.match(/^\/admin\/users\/([a-f\d]{24})$/i);
      let result;
      if (method === "GET" && path === "/health/hello") {
        await db.command({ ping: 1 });
        result = { message: "Hello world!", database: "connected", auth: "password" };
      } else if (method === "GET" && pathname.startsWith("/library/")) {
        result = await readLibrary(db, objectId(pathname.slice("/library/".length).replace(/\/$/, "")));
      } else if (method === "GET" && path === "/community/libraries") {
        result = { data: await listLibraries(db.collection("userlibraries"),
          searchParams.get("q") ?? undefined, searchParams.get("page") ?? undefined) };
      } else if (likePath && ["GET", "PUT", "DELETE"].includes(method)) {
        const viewer = objectId(bearer(request, env));
        requireValue(await db.collection("users").findOne({ _id: viewer }, { projection: { _id: 1 } }), 401, "Please sign in again");
        const user = objectId(likePath[1]);
        result = { data: method === "GET" ? await readLike(db, user, viewer)
          : await setLike(db, this.client, user, viewer, method === "PUT") };
      } else if (method === "POST" && authRoutes.has(path)) {
        result = { data: await passwordSignIn(db, this.client, env, await jsonBody(request), authRoutes.get(path)) };
      } else if (method === "GET" && path === "/admin/stats") {
        bearer(request, env, true);
        const page = Number(searchParams.get("page") ?? 1);
        requireValue(Number.isSafeInteger(page) && page >= 1 && page <= Math.floor(Number.MAX_SAFE_INTEGER / PAGE_SIZE), 400, "Invalid page");
        result = { data: await stats(db.collection("userlibraries"), "userbooks", page) };
      } else if (method === "DELETE" && adminUserPath) {
        bearer(request, env, true);
        result = { data: await deleteUser(db, this.client, objectId(adminUserPath[1])) };
      } else if (path === "/users/me" || path.startsWith("/books/")) {
        const id = objectId(bearer(request, env));
        if (method === "GET" && path === "/users/me") {
          const user = await db.collection("users").findOne({ _id: id }, { projection: { email: 1, createdAt: 1 } });
          requireValue(user, 404, "User not found");
          result = { data: { id: user._id, email: user.email, createdAt: user.createdAt } };
        } else {
          result = await manageBook(db, this.client, id, method, path, await jsonBody(request), env.APP_URL);
        }
      } else requireValue(false, 404, "Route not found");
      return Response.json({ success: true, ...result });
    } catch (error) {
      return fail(error);
    }
  }
}

export default {
  async fetch(request, env) {
    const headers = new Headers({ Vary: "Origin", "Cache-Control": "no-store" });
    try {
      const origin = request.headers.get("Origin");
      requireValue(env.APP_URL, 503, "Frontend URL is not configured");
      const allowedOrigin = new URL(env.APP_URL).origin;
      if (origin) {
        requireValue(origin === allowedOrigin, 403, "Origin denied");
        headers.set("Access-Control-Allow-Origin", allowedOrigin);
        headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
        headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      }
      const method = request.method;
      const path = new URL(request.url).pathname;
      requireValue(path.startsWith("/api/v1/") || /^\/library\/[\da-f]{24}\/?$/i.test(path), 404, "Route not found");
      requireValue(["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].includes(method), 405, "Method not allowed");
      if (method === "OPTIONS") return new Response(null, { status: 204, headers });
      const apiPath = path.slice("/api/v1".length);
      if (method === "POST" && authRoutes.has(apiPath)) {
        const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
        requireValue((await env.AUTH_LIMIT.limit({ key })).success, 429, "Try again later");
      }
      if (method === "POST" && ["/books/name", "/books/id"].includes(apiPath)) {
        return Response.json({ success: true, ...await search(apiPath, await jsonBody(request)) }, { headers });
      }
      const response = await env.DATABASE.getByName("bookshelf-admin-delete").fetch(request);
      headers.set("Content-Type", "application/json");
      return new Response(response.body, { status: response.status, headers });
    } catch (error) {
      return fail(error, headers);
    }
  },
};
