const { embedText } = require("./embeddings");

function tokens(value) {
  return Array.from(new Set(
    String(value || "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]{2,}/gu) || []
  ));
}

function scoreText(queryTokens, value) {
  const content = new Set(tokens(value));
  return queryTokens.reduce((score, token) => score + (content.has(token) ? 1 : 0), 0);
}

function contentFromPost(post) {
  const content = post.status === "published" ? (post.publishedContent || post) : post;
  return {
    id: String(post._id),
    title: content.title || "",
    status: post.status,
    category: content.category || "",
    excerpt: content.excerpt || "",
    authorId: post.authorId || null,
  };
}

async function retrieveAgentContext({
  prompt,
  ownerId,
  itemIds = [],
  WorkspaceItemModel,
  BlogModel,
  NewsItemModel,
  VectorChunkModel,
  logger = console,
}) {
  const itemsQuery = { ownerId, ...(itemIds.length ? { _id: { $in: itemIds } } : { status: { $in: ["open", "in_progress"] } }) };
  const [items, ownPosts, publicPosts, newsItems] = await Promise.all([
    WorkspaceItemModel.find(itemsQuery).sort({ updatedAt: -1 }).limit(20),
    BlogModel.find({ authorId: ownerId, status: { $in: ["draft", "published"] } })
      .sort({ updatedAt: -1 }).limit(30),
    BlogModel.find({ status: "published" }).sort({ publishedAt: -1 }).limit(40),
    NewsItemModel.find({ publishedAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } })
      .sort({ publishedAt: -1 }).limit(20),
  ]);
  const uniquePosts = new Map();
  for (const post of [...ownPosts, ...publicPosts]) {
    uniquePosts.set(String(post._id), contentFromPost(post));
  }
  const queryTokens = tokens(prompt);
  const candidatePosts = Array.from(uniquePosts.values())
    .map((post) => ({
      ...post,
      score: scoreText(queryTokens, `${post.title} ${post.excerpt} ${post.category}`),
    }))
    .sort((left, right) => right.score - left.score)
    .slice(0, 30)
    .map(({ score, ...post }) => post);
  const candidateItems = items.map((item) => ({
    id: String(item._id),
    title: item.title,
    description: item.description,
    status: item.status,
    tags: item.tags,
    dueAt: item.dueAt,
    relatedPostIds: item.relatedPostIds,
  }));
  const candidateNewsItems = newsItems.map((item) => ({
    id: String(item._id),
    title: item.headline,
    publisher: item.publisher,
    category: item.category,
    publishedAt: item.publishedAt,
    excerpt: String(item.excerpt || "").slice(0, 500),
  }));

  let orderedItems = candidateItems;
  let orderedPosts = candidatePosts;
  let orderedNewsItems = candidateNewsItems;
  let retrievalMode = "lexical";
  if (
    VectorChunkModel &&
    process.env.GEMINI_API_KEY &&
    (process.env.AI_PROVIDER || "stub") === "gemini" &&
    typeof VectorChunkModel.aggregate === "function"
  ) {
    try {
      const { embedding } = await embedText(prompt);
      const matches = await VectorChunkModel.aggregate([
        {
          $vectorSearch: {
            index: "agent_vector_index",
            path: "embedding",
            queryVector: embedding,
            numCandidates: 100,
            limit: 20,
            filter: {
              $or: [
                { workspaceId: ownerId, visibility: "private" },
                { workspaceId: "public", visibility: "public" },
              ],
            },
          },
        },
        { $project: { sourceType: 1, sourceId: 1 } },
      ]);
      const rank = new Map(
        matches.map((match, index) => [`${match.sourceType}:${match.sourceId}`, index])
      );
      const rankSources = (values, sourceType) => values
        .map((value, index) => ({
          value,
          index,
          rank: rank.get(`${sourceType}:${value.id}`),
        }))
        .sort((left, right) => {
          if (left.rank === undefined) return right.rank === undefined ? left.index - right.index : 1;
          if (right.rank === undefined) return -1;
          return left.rank - right.rank;
        })
        .map(({ value }) => value);
      orderedItems = rankSources(candidateItems, "workspace_item");
      orderedPosts = rankSources(candidatePosts, "blog");
      orderedNewsItems = rankSources(candidateNewsItems, "news_item");
      if (matches.length) retrievalMode = "vector";
    } catch (error) {
      logger.warn(`Agent vector retrieval unavailable; using tenant-scoped lexical retrieval (${error.name}).`);
    }
  }

  return {
    items: orderedItems,
    posts: orderedPosts,
    newsItems: orderedNewsItems,
    retrievalMode,
  };
}

module.exports = { contentFromPost, retrieveAgentContext, scoreText, tokens };
