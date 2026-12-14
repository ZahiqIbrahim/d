const allowedMethods = ["GET", "POST", "PATCH", "DELETE", "OPTIONS"];

function httpsUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Expected an HTTPS URL");
  }
  return url;
}

function jsonError(status, message, headers) {
  return Response.json({ success: false, message }, { status, headers });
}

export default {
  async fetch(request, env) {
    const headers = new Headers({ Vary: "Origin", "Cache-Control": "no-store" });
    const url = new URL(request.url);
    let origin;
    let frontend;
    try {
      origin = httpsUrl(env.API_ORIGIN);
      frontend = httpsUrl(env.APP_URL);
      if (origin.href !== origin.origin + "/" || origin.origin === url.origin || !env.PROXY_SECRET) {
        throw new Error("Invalid origin configuration");
      }
    } catch {
      return jsonError(503, "API gateway is not configured", headers);
    }

    const requestOrigin = request.headers.get("Origin");
    if (requestOrigin) {
      if (requestOrigin !== frontend.origin) return jsonError(403, "Origin denied", headers);
      headers.set("Access-Control-Allow-Origin", requestOrigin);
      headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
      headers.set("Access-Control-Allow-Methods", allowedMethods.join(", "));
    }

    if (!url.pathname.startsWith("/api/v1/") && !/^\/library\/[a-f\d]{24}\/?$/i.test(url.pathname)) {
      return jsonError(404, "Route not found", headers);
    }
    if (!allowedMethods.includes(request.method)) {
      return jsonError(405, "Method not allowed", headers);
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });

    origin.pathname = url.pathname;
    origin.search = url.search;
    const upstreamHeaders = new Headers({
      Accept: "application/json",
      "X-Bookshelf-Proxy-Secret": env.PROXY_SECRET,
    });
    for (const name of ["Authorization", "Content-Type"]) {
      const value = request.headers.get(name);
      if (value) upstreamHeaders.set(name, value);
    }
    const ip = request.headers.get("CF-Connecting-IP");
    if (ip) upstreamHeaders.set("X-Bookshelf-Client-IP", ip);

    let response;
    try {
      response = await fetch(origin, {
        method: request.method,
        headers: upstreamHeaders,
        body: request.body,
        redirect: "manual",
        cache: "no-store",
      });
    } catch {
      return jsonError(502, "API origin is unavailable", headers);
    }

    if (response.status >= 300 && response.status < 400 ||
        !response.headers.get("Content-Type")?.includes("application/json")) {
      await response.body?.cancel();
      return jsonError(502, "API origin did not return JSON", headers);
    }
    for (const name of ["Content-Type", "Retry-After", "RateLimit", "RateLimit-Policy"]) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(response.body, { status: response.status, headers });
  },
};
