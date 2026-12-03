require("dotenv").config();

const mongoose = require("mongoose");
const createApp = require("./app");

let connectionPromise;

function connectToDatabase() {
  const mongoUri = process.env.MONGODB_URI && process.env.MONGODB_URI.trim();
  if (!mongoUri) {
    return Promise.reject(
      new Error("Set MONGODB_URI in backend/.env before starting the API.")
    );
  }

  if (mongoose.connection.readyState === 1) {
    return Promise.resolve();
  }

  if (!connectionPromise) {
    connectionPromise = mongoose
      .connect(mongoUri, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
      })
      .then(() => undefined)
      .finally(() => {
        connectionPromise = null;
      });
  }

  return connectionPromise;
}

async function ensureDatabaseConnection(req, res, next) {
  if (
    req.path === "/health" ||
    req.path === "/api/news" ||
    req.path.startsWith("/api/news/")
  ) {
    return next();
  }

  try {
    await connectToDatabase();
  } catch (error) {
    console.error("Database connection failed:", error.name);
    return res.status(503).json({ error: "Database unavailable." });
  }

  return next();
}

const app = createApp({ beforeRoutes: ensureDatabaseConnection });

async function startServer() {
  const port = Number(process.env.PORT) || 8000;
  const server = app.listen(port, () => {
    console.log(`DojoBlog API listening on http://localhost:${port}`);
  });

  connectToDatabase().catch((error) => {
    console.error("Initial database connection failed:", error.name);
  });

  const shutdown = () => {
    server.close(() => {
      mongoose
        .disconnect()
        .then(() => process.exit(0))
        .catch((error) => {
          console.error("Database shutdown failed:", error.name);
          process.exitCode = 1;
        });
    });
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return server;
}

if (require.main === module) {
  startServer().catch((error) => {
    console.error("Backend startup failed:", error.message);
    process.exitCode = 1;
  });
}

module.exports = app;
