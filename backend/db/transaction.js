async function withMongoTransaction(
  model,
  operation,
  { required = process.env.NODE_ENV === "production" } = {}
) {
  const connection = model && model.db;
  if (!connection || typeof connection.startSession !== "function") {
    if (required) {
      const error = new Error("MongoDB transactions are required for production publishing and audit updates.");
      error.permanent = true;
      throw error;
    }
    return operation(undefined);
  }
  const session = await connection.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

async function createInSession(Model, document, session) {
  if (session) return Model.create([document], { session });
  return Model.create(document);
}

function queryInSession(query, session) {
  return session && query && typeof query.session === "function"
    ? query.session(session)
    : query;
}

module.exports = { withMongoTransaction, createInSession, queryInSession };
