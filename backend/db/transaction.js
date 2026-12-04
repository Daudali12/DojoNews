async function withMongoTransaction(model, operation) {
  const connection = model && model.db;
  if (!connection || typeof connection.startSession !== "function") {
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
