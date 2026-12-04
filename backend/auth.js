const crypto = require("node:crypto");
const User = require("./models/User");

function serializeUser(user) {
  return {
    id: user._id.toString(),
    email: user.email,
    role: user.role,
  };
}

async function requireAuth(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ error: "Sign in to continue." });
  }

  const UserModel = req.app.locals.UserModel || User;
  const user = await UserModel.findById(req.session.userId);
  if (!user || !user.active) {
    req.session.destroy(() => {});
    return res.status(401).json({ error: "Sign in to continue." });
  }

  req.user = user;
  return next();
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ error: "Administrator access is required." });
  }
  return next();
}

function requireCsrf(req, res, next) {
  const expected = req.session && req.session.csrfToken;
  const supplied = req.get("x-csrf-token");

  if (
    typeof expected !== "string" ||
    typeof supplied !== "string" ||
    expected.length !== supplied.length ||
    !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))
  ) {
    return res.status(403).json({ error: "Request verification failed. Refresh and try again." });
  }

  return next();
}

module.exports = {
  requireAuth,
  requireAdmin,
  requireCsrf,
  serializeUser,
};
