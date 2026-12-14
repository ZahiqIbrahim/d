import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";
import { requireValue, text } from "./http.mjs";

const ttlMs = 10 * 60 * 1000;
const retryMs = 60 * 1000;
const adminAudience = "bookshelf-admin";

function configured(env, admin) {
  const secret = admin ? env.ADMIN_JWT_SECRET : env.JWT_SECRET;
  requireValue(secret?.length >= 32 && env.OTP_SECRET?.length >= 32 &&
    env.OTP_SECRET !== secret &&
    (!admin || env.ADMIN_EMAIL && secret !== env.JWT_SECRET), 503, "Sign-in is unavailable");
  return secret;
}

function challengeDigest(env, key, nonce, code) {
  return createHmac("sha256", env.OTP_SECRET).update([key, nonce, code].join(":")).digest("hex");
}

export function bearer(request, env, admin = false) {
  const secret = configured(env, admin);
  try {
    const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    const options = { algorithms: ["HS256"] };
    if (admin) Object.assign(options, { audience: adminAudience, issuer: "bookshelf", subject: env.ADMIN_EMAIL.trim().toLowerCase() });
    const payload = jwt.verify(token, secret, options);
    if (!admin && payload.aud) throw new Error("Unexpected audience");
    return payload.sub;
  } catch {
    requireValue(false, 401, "Please sign in again");
  }
}

export async function emailCode(db, env, body, { admin, verify }) {
  const secret = configured(env, admin);
  const email = text(body.email, 254, "email address").trim().toLowerCase();
  requireValue(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), 400, "Enter a valid email address");
  const key = (admin ? "admin:" : "member:") + email;
  const codes = db.collection("bookshelflogincodes");
  const users = db.collection("users");
  const libraries = db.collection("userlibraries");

  if (!verify) {
    const sent = { message: "If this address can sign in, a code will arrive shortly." };
    requireValue(env.RESEND_API_KEY && env.RESEND_FROM_EMAIL, 503, "Email sign-in is unavailable");
    const userName = admin || body.userName === undefined ? "" : text(body.userName, 100, "display name").trim();
    const maySignIn = admin ? email === env.ADMIN_EMAIL.trim().toLowerCase()
      : userName || await users.findOne({ email }, { projection: { _id: 1 } });
    if (!maySignIn) return sent;
    const now = new Date();
    const nonce = randomUUID();
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    try {
      await codes.updateOne({ _id: key, $or: [
        { nextSend: { $lte: now } }, { nextSend: { $exists: false } },
      ] }, { $set: {
        nonce, digest: challengeDigest(env, key, nonce, code), userName, attempts: 0,
        expiresAt: new Date(+now + ttlMs), nextSend: new Date(+now + retryMs),
      } }, { upsert: true });
    } catch (error) {
      if (error.code === 11000) return sent;
      throw error;
    }
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: env.RESEND_FROM_EMAIL, to: [email], subject: "Your Bookshelf sign-in code",
          text: "Your Bookshelf sign-in code is " + code + ". It expires in 10 minutes.",
        }),
      });
      await response.body?.cancel();
      if (!response.ok) console.error("Resend rejected a sign-in email", response.status);
    } catch {
      console.error("Resend sign-in email request failed");
    }
    return sent;
  }

  const code = text(body.code, 6, "sign-in code");
  requireValue(/^\d{6}$/.test(code), 400, "Enter the six-digit code");
  const active = { _id: key, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 }, digest: { $exists: true } };
  const challenge = await codes.findOneAndUpdate(active, { $inc: { attempts: 1 } });
  if (challenge) {
    const expected = Buffer.from(challenge.digest, "hex");
    const actual = Buffer.from(challengeDigest(env, key, challenge.nonce, code), "hex");
    if (!timingSafeEqual(expected, actual)) requireValue(false, 401, "Invalid or expired code");
  }
  requireValue(challenge, 401, "Invalid or expired code");
  const used = await codes.updateOne(
    { _id: key, nonce: challenge.nonce, digest: challenge.digest, expiresAt: { $gt: new Date() } },
    { $unset: { digest: "" }, $set: { attempts: 5 } },
  );
  requireValue(used.modifiedCount, 401, "Invalid or expired code");
  if (admin) {
    requireValue(email === env.ADMIN_EMAIL.trim().toLowerCase(), 401, "Invalid or expired code");
    const expiresIn = 1800;
    return { token: jwt.sign({}, secret, {
      algorithm: "HS256", audience: adminAudience, issuer: "bookshelf", subject: email, expiresIn,
    }), expiresIn };
  }

  let user = await users.findOne({ email }, { projection: { userName: 1 } });
  if (!user && challenge.userName) {
    const now = new Date();
    try {
      user = await users.findOneAndUpdate({ email }, { $setOnInsert: {
        userName: challenge.userName, createdAt: now, updatedAt: now,
      } }, { upsert: true, returnDocument: "after", projection: { userName: 1 } });
    } catch (error) {
      if (error.code !== 11000) throw error;
      user = await users.findOne({ email }, { projection: { userName: 1 } });
    }
  }
  requireValue(user, 401, "Invalid or expired code");
  await libraries.updateOne({ user: user._id }, { $setOnInsert: {
    libraryName: user.userName + "'s library", caption: "", books: [],
  } }, { upsert: true });
  const id = user._id.toHexString();
  return { user: { id, email }, token: jwt.sign({}, secret, {
    algorithm: "HS256", subject: id, expiresIn: env.JWT_EXPIRES_IN || "1h",
  }) };
}
