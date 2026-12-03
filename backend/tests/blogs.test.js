const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const createApp = require("../app");

const blogs = new Map();
let nextId = 1;

class FakeBlog {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = String(nextId++);
  }

  async save() {
    blogs.set(this._id, this);
  }

  static find() {
    return {
      sort: async () => Array.from(blogs.values()),
    };
  }

  static async findById(id) {
    return blogs.get(id) || null;
  }

  static async findByIdAndUpdate(id, fields) {
    const blog = blogs.get(id);
    if (!blog) {
      return null;
    }

    Object.assign(blog, fields);
    return blog;
  }

  static async findByIdAndDelete(id) {
    const blog = blogs.get(id);
    blogs.delete(id);
    return blog || null;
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

test("blog API validates input and supports create, read, update, and delete", async () => {
  blogs.clear();
  nextId = 1;

  const invalidResponse = await fetch(`${baseUrl}/blogs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Missing fields" }),
  });
  assert.equal(invalidResponse.status, 400);

  const createResponse = await fetch(`${baseUrl}/blogs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "First post", body: "Hello", author: "mario" }),
  });
  assert.equal(createResponse.status, 201);
  const createdBlog = await createResponse.json();
  assert.equal(createdBlog.id, "1");

  const listResponse = await fetch(`${baseUrl}/blogs`);
  assert.equal(listResponse.status, 200);
  assert.deepEqual(await listResponse.json(), [createdBlog]);

  const updateResponse = await fetch(`${baseUrl}/blogs/${createdBlog.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Updated post", body: "Updated", author: "yoshi" }),
  });
  assert.equal(updateResponse.status, 200);
  assert.equal((await updateResponse.json()).title, "Updated post");

  const deleteResponse = await fetch(`${baseUrl}/blogs/${createdBlog.id}`, {
    method: "DELETE",
  });
  assert.equal(deleteResponse.status, 204);

  const missingResponse = await fetch(`${baseUrl}/blogs/${createdBlog.id}`);
  assert.equal(missingResponse.status, 404);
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
