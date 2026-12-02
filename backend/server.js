require("dotenv").config();

const mongoose = require("mongoose");
const createApp = require("./app");

async function startServer() {
  const mongoUri = process.env.MONGODB_URI && process.env.MONGODB_URI.trim();
  if (!mongoUri) {
    throw new Error("Set MONGODB_URI in backend/.env before starting the API.");
  }

  await mongoose.connect(mongoUri);

  const port = Number(process.env.PORT) || 8000;
  const server = createApp().listen(port, () => {
    console.log(`DojoBlog API listening on http://localhost:${port}`);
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

module.exports = startServer;
