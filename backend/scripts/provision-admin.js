require("dotenv").config();

const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const User = require("../models/User");

const args = Object.fromEntries(
  process.argv.slice(2).flatMap((argument) => {
    const match = argument.match(/^--([^=]+)=(.*)$/);
    return match ? [[match[1], match[2]]] : [];
  })
);

async function provisionAdmin() {
  const email = String(args.email || process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = String(args.password || process.env.ADMIN_PASSWORD || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Provide a valid --email or ADMIN_EMAIL.");
  }
  if (password.length < 12 || password.length > 128) {
    throw new Error("Provide an admin --password of at least 12 characters.");
  }
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error("Set MONGODB_URI before provisioning an admin.");
  }

  await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
  });
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await User.findOneAndUpdate(
    { email },
    { $set: { passwordHash, role: "admin", active: true } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  console.log(`Admin account provisioned: ${user.email}`);
  await mongoose.disconnect();
}

provisionAdmin().catch(async (error) => {
  console.error(error.message);
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
