import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { requireValue, text } from "./http.mjs";

const adminAudience = "bookshelf-admin";
const dummyHash = "$2b$12$04K1RMKvuuPn6EhRrXl6puhlC15PBOEwPoTWgJL5QRfIXVbaHBcCq";
const supportedHash = /^\$2[aby]\$(?:0[4-9]|1[0-5])\$[./A-Za-z0-9]{53}$/;

function signingSecret(env, admin) {
  const secret = admin ? env.ADMIN_JWT_SECRET : env.JWT_SECRET;
  requireValue(secret?.length >= 32 &&
    (!admin || env.ADMIN_EMAIL?.trim() && secret !== env.JWT_SECRET), 503, "Sign-in is unavailable");
  return secret;
}

export function bearer(request, env, admin = false) {
  const secret = signingSecret(env, admin);
  try {
    const token = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    const options = { algorithms: ["HS256"] };
    if (admin) Object.assign(options, {
      audience: adminAudience, issuer: "bookshelf", subject: env.ADMIN_EMAIL.trim().toLowerCase(),
    });
    const payload = jwt.verify(token, secret, options);
    if (!admin && payload.aud) throw new Error("Unexpected audience");
    return payload.sub;
  } catch {
    requireValue(false, 401, "Please sign in again");
  }
}

export async function passwordSignIn(db, client, env, body, { admin, signup }) {
  const secret = signingSecret(env, admin);
  const email = text(body.email, 254, "email address").trim().toLowerCase();
  requireValue(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), 400, "Enter a valid email address");
  const password = text(body.password, 72, "password");
  requireValue(password.length && !bcrypt.truncates(password), 400, "Enter a password of at most 72 bytes");

  if (admin) {
    const adminEmail = env.ADMIN_EMAIL.trim().toLowerCase();
    const hash = env.ADMIN_PASSWORD_HASH?.trim();
    requireValue(supportedHash.test(hash), 503, "Admin sign-in is not configured");
    const valid = await bcrypt.compare(password, hash);
    requireValue(valid && email === adminEmail, 401, "Invalid email or password");
    const expiresIn = 1800;
    return { token: jwt.sign({}, secret, {
      algorithm: "HS256", audience: adminAudience, issuer: "bookshelf", subject: adminEmail, expiresIn,
    }), expiresIn };
  }

  const users = db.collection("users");
  let user;
  if (signup) {
    requireValue(password.length >= 8, 400, "Use at least eight characters");
    const userName = text(body.userName, 100, "display name").trim();
    requireValue(userName, 400, "Enter a display name");
    const passwordHash = await bcrypt.hash(password, 12);
    const now = new Date();
    try {
      user = await client.withSession(session => session.withTransaction(async () => {
        requireValue(!await users.findOne({ email }, { session, projection: { _id: 1 } }), 409, "Account already exists");
        const result = await users.insertOne({ email, userName, passwordHash, createdAt: now, updatedAt: now }, { session });
        await db.collection("userlibraries").insertOne({
          user: result.insertedId, libraryName: userName + "'s library", caption: "", books: [],
        }, { session });
        return { _id: result.insertedId };
      }));
    } catch (error) {
      if (error.code === 11000) requireValue(false, 409, "Account already exists");
      throw error;
    }
  } else {
    user = await users.findOne({ email }, { projection: { passwordHash: 1 } });
    const useRealHash = supportedHash.test(user?.passwordHash);
    const valid = await bcrypt.compare(password, useRealHash ? user.passwordHash : dummyHash);
    requireValue(useRealHash && valid, 401, "Invalid email or password");
  }

  const id = user._id.toHexString();
  return { user: { id, email }, token: jwt.sign({}, secret, {
    algorithm: "HS256", subject: id, expiresIn: env.JWT_EXPIRES_IN || "1h",
  }) };
}
