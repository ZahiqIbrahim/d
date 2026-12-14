const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const UserBook = require("../models/UserBook");
const UserLibrary = require("../models/UserLibrary");

const { stats: libraryStats, PAGE_SIZE } = require("./libraryStats");
const SESSION_SECONDS = 30 * 60;
const audience = "bookshelf-admin";
const issuer = "bookshelf";

function adminConfig() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const hash = process.env.ADMIN_PASSWORD_HASH;
  const secret = process.env.ADMIN_JWT_SECRET;
  if (!email || !hash || !secret || secret.length < 32 || secret === process.env.JWT_SECRET) {
    throw Object.assign(new Error("Admin sign-in is not configured."), { statusCode: 503 });
  }
  return { email, hash, secret };
}

async function login(email, password) {
  const admin = adminConfig();
  const passwordMatches = Buffer.byteLength(password) <= 72 && await bcrypt.compare(password, admin.hash);
  if (!passwordMatches || email.trim().toLowerCase() !== admin.email) {
    throw Object.assign(new Error("Invalid admin email or password."), { statusCode: 401 });
  }
  const token = jwt.sign({}, admin.secret, {
    algorithm: "HS256",
    subject: admin.email,
    audience,
    issuer,
    expiresIn: SESSION_SECONDS,
  });
  return { token, expiresIn: SESSION_SECONDS };
}

function verifySession(token) {
  const admin = adminConfig();
  return jwt.verify(token, admin.secret, {
    algorithms: ["HS256"],
    subject: admin.email,
    audience,
    issuer,
  });
}

const stats = (page) => libraryStats(UserLibrary, UserBook.collection.name, page);

module.exports = { login, verifySession, stats, PAGE_SIZE };
