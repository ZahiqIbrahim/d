const express = require("express");
const rateLimit = require("express-rate-limit");
const rateLimitKey = require("../middleware/rateLimitKey");

const authController = require("../controllers/auth/authController");

const {
  signupValidation,
  loginValidation,
  validateRequest,
  resetPasswordValidation,
  resetValidation,
} = require("../validators/authValidators");

const router = express.Router();

const authLimiter = rateLimit({
  keyGenerator: rateLimitKey,
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post(
  "/signup",
  authLimiter,
  signupValidation,
  validateRequest,
  authController.signup,
);

router.post(
  "/login",
  authLimiter,
  loginValidation,
  validateRequest,
  authController.login,
);

router.post(
  "/reset-password-request",
  authLimiter,
  resetPasswordValidation,
  validateRequest,
  authController.resetPasswordRequest,
);

router.post(
  "/reset-password",
  authLimiter,
  resetValidation,
  validateRequest,
  authController.resetPassword,
);

module.exports = router;
