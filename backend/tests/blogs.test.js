const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const createApp = require("../app");

const blogs = new Map([
  [
    "published-1",
    { _id: "published-1", title: "Public story", body: "Visible", author: "writer" },
  ],
  [
    "draft-1",
    {
      _id: "draft-1",
      title: "Private draft",
      body: "Not visible",
      author: "writer",
      status: "draft",
    },
  ],
]);

class FakeBlog {
  static find(query) {
    const publicPosts = Array.from(blogs.values()).filter(
      (blog) => !blog.status || blog.status === "published"
    );
    return {
      sort: async () => publicPosts,
    };
  }

  static async findOne(query) {
    const requestedId = query.$or.find((condition) => condition._id)?._id;
    const requestedSlug = query.$or.find((condition) => condition.slug)?.slug;
    return (
      Array.from(blogs.values()).find(
        (blog) => blog._id === requestedId || blog.slug === requestedSlug
      ) || null
    );
  }
}

const server = createApp({ BlogModel: FakeBlog }).listen(0);
let baseUrl;

before(async () => {
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test("legacy blog reads expose published stories but hide drafts", async () => {
  const listResponse = await fetch(`${baseUrl}/blogs`);
  assert.equal(listResponse.status, 200);
  assert.deepEqual(await listResponse.json(), [
    {
      id: "published-1",
      title: "Public story",
      body: "Visible",
      author: "writer",
    },
  ]);

  const publishedResponse = await fetch(`${baseUrl}/blogs/published-1`);
  assert.equal(publishedResponse.status, 200);

  const draftResponse = await fetch(`${baseUrl}/blogs/draft-1`);
  assert.equal(draftResponse.status, 404);
});

test("legacy blog writes are disabled to prevent unauthenticated changes", async () => {
  const response = await fetch(`${baseUrl}/blogs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "No longer allowed", body: "Text", author: "writer" }),
  });
  assert.equal(response.status, 410);
});

test("runs request middleware before API routes", async () => {
  let middlewareRan = false;
  const app = createApp({
    BlogModel: FakeBlog,
    beforeRoutes: (req, res, next) => {
      middlewareRan = true;
      next();
    },
  });
  const middlewareServer = app.listen(0);

  await new Promise((resolve) => middlewareServer.once("listening", resolve));
  const middlewareUrl = `http://127.0.0.1:${middlewareServer.address().port}/health`;

  try {
    const response = await fetch(middlewareUrl);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      status: "degraded",
      database: "disconnected",
      authentication: "configured",
    });
    assert.equal(middlewareRan, true);
  } finally {
    await new Promise((resolve, reject) => {
      middlewareServer.close((error) =>
        error ? reject(error) : resolve()
      );
    });
  }
});
