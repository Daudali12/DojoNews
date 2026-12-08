const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");
const express = require("express");
const { ipKeyGenerator, rateLimit } = require("express-rate-limit");
const User = require("../models/User");
const { requireCsrf, serializeUser } = require("../auth");

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const rateLimitWindowMs = 15 * 60 * 1000;
const rateLimitMessage = "Too many attempts. Try again later.";
const rateLimitOptions = {
  windowMs: rateLimitWindowMs,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: rateLimitMessage },
};

function loginRateLimitKey(req) {
  return ipKeyGenerator(req.ip);
}

function getLoginAttemptLimit(environment = process.env.NODE_ENV) {
  return environment === "production" ? 5 : 100;
}

function isLoopbackAddress(address) {
  const normalized = String(address || "").toLowerCase().replace(/^::ffff:/, "");
  return normalized === "127.0.0.1" || normalized === "::1";
}

function getRetryAfterSeconds(resetTime) {
  if (!(resetTime instanceof Date)) {
    return Math.ceil(rateLimitWindowMs / 1000);
  }
  return Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000));
}

async function sendPasswordResetEmail({ email, token }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const appUrl = (process.env.PUBLIC_APP_URL || process.env.CLIENT_URL || "").replace(/\/+$/, "");
  if (!apiKey || !from || !appUrl) {
    throw new Error("Password reset email is not configured.");
  }
  const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "Reset your Dojo News password",
      text: `Use this link within 30 minutes to reset your password: ${resetUrl}`,
      html: `<p>Use the link below within 30 minutes to reset your password.</p><p><a href="${resetUrl}">Reset password</a></p><p>If you did not request this, you can ignore this email.</p>`,
    }),
  });
  if (!response.ok) throw new Error(`Password reset email provider returned ${response.status}.`);
}

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
}

function createAuthRouter({ UserModel = User, sendResetEmail = sendPasswordResetEmail } = {}) {
  const router = express.Router();
  const registerLimiter = rateLimit(rateLimitOptions);
  const loginAttemptLimit = getLoginAttemptLimit();
  const loginLimiter = rateLimit({
    ...rateLimitOptions,
    keyGenerator: loginRateLimitKey,
    limit: loginAttemptLimit,
    skipSuccessfulRequests: true,
    handler: (req, res) => {
      const retryAfterSeconds = getRetryAfterSeconds(req.rateLimit?.resetTime);
      res.set("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({
        error: rateLimitMessage,
        retryAfterSeconds,
      });
    },
  });
  const resetLimiter = rateLimit(rateLimitOptions);

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.get("/csrf-token", (req, res) => {
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
    res.json({ csrfToken: req.session.csrfToken });
  });

  if (process.env.NODE_ENV !== "production") {
    router.post("/dev/unlock-login", requireCsrf, async (req, res) => {
      if (!isLoopbackAddress(req.socket?.remoteAddress)) {
        return res.status(404).json({ error: "Not found." });
      }

      const body = req.body && typeof req.body === "object" ? req.body : {};
      const email =
        typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!emailPattern.test(email) || email.length > 254) {
        return res.status(400).json({ error: "Enter a valid email address." });
      }

      const loginKeys = new Set(
        [req.ip, "127.0.0.1", "::1"].map((ip) => ipKeyGenerator(ip))
      );
      await Promise.all(
        Array.from(loginKeys, (key) => loginLimiter.resetKey(key))
      );
      const user = await UserModel.findOne({ email }).select("_id");
      if (user && UserModel.collection?.updateOne) {
        await UserModel.collection.updateOne(
          { _id: user._id },
          { $unset: { loginAttempts: "", lockUntil: "" } }
        );
      }
      return res.json({ message: "Local login lockout cleared." });
    });
  }

  router.get("/me", async (req, res) => {
    if (!req.session.userId) {
      return res.json({ user: null });
    }

    const user = await UserModel.findById(req.session.userId);
    if (!user || !user.active) {
      return res.json({ user: null });
    }

    return res.json({ user: serializeUser(user) });
  });

  router.post("/register", registerLimiter, requireCsrf, async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!emailPattern.test(email) || email.length > 254) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }
    if (password.length < 12 || password.length > 128) {
      return res.status(400).json({
        error: "Password must be between 12 and 128 characters.",
      });
    }

    let user;
    try {
      user = await UserModel.create({
        email,
        passwordHash: await bcrypt.hash(password, 12),
        role: "writer",
      });
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({ error: "An account with that email already exists." });
      }
      throw error;
    }

    await regenerateSession(req);
    req.session.userId = user._id.toString();
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
    res.status(201).json({
      user: serializeUser(user),
      csrfToken: req.session.csrfToken,
    });
  });

  router.post("/login", loginLimiter, requireCsrf, async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!emailPattern.test(email) || password.length > 128) {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }

    const user = await UserModel.findOne({ email }).select("+passwordHash");
    if (!user || !user.active || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: "Email or password is incorrect." });
    }

    await regenerateSession(req);
    req.session.userId = user._id.toString();
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
    res.json({
      user: serializeUser(user),
      csrfToken: req.session.csrfToken,
    });
  });

  router.post("/logout", requireCsrf, (req, res, next) => {
    if (!req.session.userId) {
      return res.status(204).end();
    }

    req.session.destroy((error) => {
      if (error) {
        return next(error);
      }
      res.clearCookie("dojo.sid", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
        path: "/",
      });
      return res.status(204).end();
    });
  });

  router.post("/password-reset/request", resetLimiter, requireCsrf, async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (emailPattern.test(email)) {
      const user = await UserModel.findOne({ email }).select("+passwordResetHash +passwordResetExpiresAt");
      if (user && user.active) {
        const resetToken = crypto.randomBytes(32).toString("hex");
        user.passwordResetHash = crypto
          .createHash("sha256")
          .update(resetToken)
          .digest("hex");
        user.passwordResetExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
        await user.save();
        if (process.env.NODE_ENV !== "production") {
          return res.json({
            message: "If an account exists, password reset instructions have been sent.",
            developmentResetToken: resetToken,
          });
        }
        try {
          await sendResetEmail({ email: user.email, token: resetToken });
        } catch (error) {
          console.error("Password reset email delivery failed:", error.message);
          user.passwordResetHash = null;
          user.passwordResetExpiresAt = null;
          await user.save();
          return res.status(503).json({ error: "Password reset email is temporarily unavailable. Try again later." });
        }
      }
    }
    return res.json({
      message: "If an account exists, password reset instructions have been sent.",
    });
  });

  router.post("/password-reset/confirm", resetLimiter, requireCsrf, async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const token = typeof body.token === "string" ? body.token.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!/^[a-f0-9]{64}$/.test(token)) {
      return res.status(400).json({ error: "The reset link is invalid or expired." });
    }
    if (password.length < 12 || password.length > 128) {
      return res.status(400).json({
        error: "Password must be between 12 and 128 characters.",
      });
    }
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const user = await UserModel.findOne({
      passwordResetHash: tokenHash,
      passwordResetExpiresAt: { $gt: new Date() },
      active: true,
    }).select("+passwordHash +passwordResetHash +passwordResetExpiresAt");
    if (!user) {
      return res.status(400).json({ error: "The reset link is invalid or expired." });
    }
    user.passwordHash = await bcrypt.hash(password, 12);
    user.passwordResetHash = null;
    user.passwordResetExpiresAt = null;
    await user.save();
    await regenerateSession(req);
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
    return res.json({
      message: "Password updated. Sign in with your new password.",
      csrfToken: req.session.csrfToken,
    });
  });

  return router;
}

module.exports = createAuthRouter;
module.exports.sendPasswordResetEmail = sendPasswordResetEmail;
module.exports.getRetryAfterSeconds = getRetryAfterSeconds;
module.exports.getLoginAttemptLimit = getLoginAttemptLimit;
