require("dotenv").config();

const mongoose = require("mongoose");
const VectorChunk = require("../models/VectorChunk");

async function main() {
  if (!process.env.MONGODB_URI) {
    throw new Error("Set MONGODB_URI before creating the agent vector index.");
  }
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
  });
  const result = await VectorChunk.collection.createSearchIndex({
    name: "agent_vector_index",
    type: "vectorSearch",
    definition: {
      fields: [
        { type: "vector", path: "embedding", numDimensions: 768, similarity: "cosine" },
        { type: "filter", path: "workspaceId" },
        { type: "filter", path: "visibility" },
      ],
    },
  });
  console.log(`Created Atlas Vector Search index: ${result}`);
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(`Could not create the agent vector index: ${error.message}`);
      process.exitCode = 1;
    })
    .finally(async () => {
      await mongoose.disconnect();
    });
}

module.exports = main;
