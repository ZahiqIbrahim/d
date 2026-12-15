const express = require("express");
const rateLimit = require("express-rate-limit");
const rateLimitKey = require("../middleware/rateLimitKey");
const admin = require("../services/adminService");
const UserLibrary = require("../models/UserLibrary");
const { deleteUser } = require("../services/deleteUser");
const { libraryUserId } = require("../services/libraryLikes");
const { loginValidation, validateRequest } = require("../validators/authValidators");

const router = express.Router();
const loginLimiter = rateLimit({
  keyGenerator: rateLimitKey,
  windowMs: 15 * 60 * 1000,
  limit: 8,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
});

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

function requireAdmin(req, res, next) {
  const token = req.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) {
    return res.status(401).json({ success: false, message: "Admin sign-in is required." });
  }
  try {
    admin.verifySession(token);
  } catch (error) {
    if (error.statusCode === 503) return next(error);
    return res.status(401).json({ success: false, message: "Please sign in again." });
  }
  next();
}

router.post("/login", loginLimiter, loginValidation, validateRequest, async (req, res) => {
  const data = await admin.login(req.body.email, req.body.password);
  res.json({ success: true, data });
});

router.delete("/users/:userId", requireAdmin, async (req, res) => {
  const data = await deleteUser(UserLibrary.db.db, UserLibrary.db.getClient(), libraryUserId(req.params.userId));
  res.json({ success: true, data });
});

router.get("/stats", requireAdmin, async (req, res) => {
  const value = req.query.page ?? "1";
  const page = typeof value === "string" ? Number(value) : NaN;
  if (!Number.isSafeInteger(page) || page < 1 || page > Math.floor(Number.MAX_SAFE_INTEGER / admin.PAGE_SIZE)) {
    return res.status(400).json({ success: false, message: "Enter a valid page number." });
  }
  res.json({ success: true, data: await admin.stats(page) });
});

module.exports = router;
