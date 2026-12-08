const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const createApp = require("../app");
const {
  getLoginAttemptLimit,
} = require("../routes/auth");
const bcrypt = require("bcryptjs");

const users = new Map();
const posts = new Map();
const revisions = new Map();
const sources = new Map();
const jobs = new Map();
const newsItems = new Map();
const auditEvents = [];
let nextUserId = 1;
let nextPostId = 1;
let nextRevisionId = 1;
let nextSourceId = 1;
let nextJobId = 1;

class FakeUser {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = String(nextUserId++);
    this.active = true;
  }

  async save() {
    users.set(this._id, this);
  }

  static async create(fields) {
    if (Array.from(users.values()).some((user) => user.email === fields.email)) {
      const error = new Error("Duplicate email");
      error.code = 11000;
      throw error;
    }
    const user = new FakeUser(fields);
    await user.save();
    return user;
  }

  static findOne(query) {
    const email = query.email;
    const passwordResetHash = query.passwordResetHash;
    return {
      select: async () =>
        Array.from(users.values()).find((user) => {
          if (email !== undefined) {
            return user.email === email;
          }
          if (passwordResetHash !== undefined) {
            return user.passwordResetHash === passwordResetHash &&
              user.passwordResetExpiresAt?.getTime() > Date.now();
          }
          return false;
        }) || null,
    };
  }

  static async findById(id) {
    return users.get(String(id)) || null;
  }
}

FakeUser.collection = {
  async updateOne(filter, update) {
    const user = Array.from(users.values()).find(
      (candidate) => String(candidate._id) === String(filter._id)
    );
    if (!user) return { matchedCount: 0 };
    for (const field of Object.keys(update.$unset || {})) {
      delete user[field];
    }
    return { matchedCount: 1 };
  },
};

function matches(post, query) {
  if (!query || Object.keys(query).length === 0) {
    return true;
  }
  if (query.$or) {
    return query.$or.some((condition) => matches(post, condition));
  }
  if (query.$and) {
    return query.$and.every((condition) => matches(post, condition));
  }
  return Object.entries(query).every(([key, value]) => {
    if (value && typeof value === "object" && "$exists" in value) {
      return value.$exists ? post[key] !== undefined : post[key] === undefined;
    }
    if (value && typeof value === "object" && "$regex" in value) {
      return new RegExp(value.$regex, value.$options).test(post[key] || "");
    }
    return String(post[key]) === String(value);
  });
}

class FakeQuery {
  constructor(values) {
    this.values = values;
  }

  sort() {
    return this;
  }

  skip(count) {
    this.values = this.values.slice(count);
    return this;
  }

  limit(count) {
    this.values = this.values.slice(0, count);
    return this;
  }

  then(resolve, reject) {
    return Promise.resolve(this.values).then(resolve, reject);
  }
}

class FakeBlog {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = String(nextPostId++).padStart(24, "0");
    this.revisionCounter = 0;
  }

  async save() {
    this.updatedAt = new Date();
    posts.set(this._id, this);
  }

  static find(query) {
    return new FakeQuery(Array.from(posts.values()).filter((post) => matches(post, query)));
  }

  static async findOne(query) {
    return Array.from(posts.values()).find((post) => matches(post, query)) || null;
  }

  static async findById(id) {
    return posts.get(String(id)) || null;
  }

  static async countDocuments(query) {
    return Array.from(posts.values()).filter((post) => matches(post, query)).length;
  }

  static async distinct(field, query) {
    return Array.from(
      new Set(
        Array.from(posts.values())
          .filter((post) => matches(post, query))
          .map((post) => post[field])
          .filter(Boolean)
      )
    );
  }
}

class FakeRevision {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = String(nextRevisionId++);
    this.createdAt = new Date();
  }

  async save() {
    revisions.set(this._id, this);
  }

  static async findById(id) {
    return revisions.get(String(id)) || null;
  }
}

class FakeListQuery {
  constructor(values) {
    this.values = values;
  }

  sort() {
    return this;
  }

  skip(count) {
    this.values = this.values.slice(count);
    return this;
  }

  limit(count) {
    this.values = this.values.slice(0, count);
    return this;
  }

  then(resolve, reject) {
    return Promise.resolve(this.values).then(resolve, reject);
  }
}

class FakeSource {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = String(nextSourceId++).padStart(24, "0");
  }

  async save() {
    sources.set(this._id, this);
  }

  static find() {
    return new FakeListQuery(Array.from(sources.values()));
  }

  static async findById(id) {
    return sources.get(String(id)) || null;
  }
}

class FakeJob {
  constructor(fields) {
    Object.assign(this, fields);
    this._id = String(nextJobId++).padStart(24, "0");
  }

  async save() {
    jobs.set(this._id, this);
  }

  static async exists({ entityId, status }) {
    return (
      Array.from(jobs.values()).some(
        (job) => job.entityId === entityId && status.$in.includes(job.status)
      ) || null
    );
  }

}

class FakeNewsItem {
  static find(query) {
    const values = Array.from(newsItems.values()).filter((item) =>
      item.publishedAt >= query.publishedAt.$gte &&
      item.publishedAt <= query.publishedAt.$lte &&
      (!query.category || item.category === query.category)
    );
    return new FakeListQuery(values);
  }

  static async countDocuments(query) {
    return Array.from(newsItems.values()).filter((item) =>
      item.publishedAt >= query.publishedAt.$gte &&
      item.publishedAt <= query.publishedAt.$lte &&
      (!query.category || item.category === query.category)
    ).length;
  }
}

class FakeStoryForNews {
  static async find() {
    return [];
  }
}

class FakeAuditEvent {
  static async create(event) {
    auditEvents.push(event);
    return event;
  }
}

const server = createApp({
  BlogModel: FakeBlog,
  SourceModel: FakeSource,
  JobModel: FakeJob,
  RevisionModel: FakeRevision,
  UserModel: FakeUser,
  NewsItemModel: FakeNewsItem,
  StoryModel: FakeStoryForNews,
  AuditEventModel: FakeAuditEvent,
  verifyFeedUrl: async (url) => new URL(url).toString(),
}).listen(0);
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

test("public headline endpoint serves only fresh ingested items and supports category filters", async () => {
  newsItems.clear();
  const now = Date.now();
  newsItems.set("fresh-ai", {
    _id: "fresh-ai", headline: "New AI research announced", excerpt: "A source summary.",
    publisher: "Example Press", sourceUrl: "https://example.com/ai", category: "ai",
    publishedAt: new Date(now - 60 * 60 * 1000), storyId: null,
  });
  newsItems.set("old-market", {
    _id: "old-market", headline: "Old market report", excerpt: "Old summary.",
    publisher: "Market Press", sourceUrl: "https://example.com/old", category: "markets",
    publishedAt: new Date(now - 25 * 60 * 60 * 1000), storyId: null,
  });
  const response = await fetch(`${baseUrl}/api/news?category=ai`);
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.total, 1);
  assert.equal(result.articles[0].title, "New AI research announced");
  assert.equal(result.articles[0].link, "https://example.com/ai");
  assert.equal(result.articles[0].category, "ai");
  const invalid = await fetch(`${baseUrl}/api/news?category=pakistan`);
  assert.equal(invalid.status, 400);
});

async function getCsrf(cookie = "") {
  const response = await fetch(`${baseUrl}/api/auth/csrf-token`, {
    headers: cookie ? { Cookie: cookie } : {},
  });
  const body = await response.json();
  const setCookie = response.headers.get("set-cookie");
  return {
    token: body.csrfToken,
    cookie: setCookie ? setCookie.split(";")[0] : cookie,
  };
}

async function postJson(path, payload, cookie, csrfToken, method = "POST") {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      Origin: "http://localhost:3000",
      "X-CSRF-Token": csrfToken,
    },
    body: JSON.stringify(payload),
  });
}

test("login rate limits failures, returns cooldown, and supports a local development unlock", async () => {
  users.clear();
  assert.equal(getLoginAttemptLimit("production"), 5);
  assert.equal(getLoginAttemptLimit("development"), 100);

  const user = await FakeUser.create({
    email: "unlock@example.com",
    passwordHash: "unused",
  });
  user.loginAttempts = 6;
  user.lockUntil = new Date();

  const csrf = await getCsrf();
  let limitedResponse;
  for (let attempt = 0; attempt <= getLoginAttemptLimit(); attempt += 1) {
    limitedResponse = await postJson(
      "/api/auth/login",
      { email: "missing@example.com", password: "incorrect" },
      csrf.cookie,
      csrf.token
    );
    if (limitedResponse.status === 429) break;
    assert.equal(limitedResponse.status, 401);
  }

  assert.equal(limitedResponse.status, 429);
  const limitedResult = await limitedResponse.json();
  assert.equal(limitedResult.error, "Too many attempts. Try again later.");
  assert.ok(limitedResult.retryAfterSeconds > 0);
  assert.equal(
    limitedResponse.headers.get("retry-after"),
    String(limitedResult.retryAfterSeconds)
  );

  const unlockResponse = await postJson(
    "/api/auth/dev/unlock-login",
    { email: user.email },
    csrf.cookie,
    csrf.token
  );
  assert.equal(unlockResponse.status, 200);
  assert.equal(user.loginAttempts, undefined);
  assert.equal(user.lockUntil, undefined);

  const loginAfterUnlock = await postJson(
    "/api/auth/login",
    { email: "missing@example.com", password: "incorrect" },
    csrf.cookie,
    csrf.token
  );
  assert.equal(loginAfterUnlock.status, 401);
});

test("signup assigns writer role, protects the session, and allows sign-out", async () => {
  users.clear();
  let { token, cookie } = await getCsrf();
  const registerResponse = await postJson(
    "/api/auth/register",
    {
      email: "  Writer@Example.com ",
      password: "a-secure-password-123",
      role: "admin",
    },
    cookie,
    token
  );
  assert.equal(registerResponse.status, 201);
  const registered = await registerResponse.json();
  assert.equal(registered.user.email, "writer@example.com");
  assert.equal(registered.user.role, "writer");
  assert.equal("passwordHash" in registered.user, false);
  cookie = registerResponse.headers.get("set-cookie").split(";")[0];
  token = registered.csrfToken;

  const sessionResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: cookie },
  });
  assert.equal((await sessionResponse.json()).user.id, registered.user.id);

  const invalidCsrfResponse = await postJson(
    "/api/auth/logout",
    {},
    cookie,
    "invalid-token"
  );
  assert.equal(invalidCsrfResponse.status, 403);

  const logoutResponse = await postJson("/api/auth/logout", {}, cookie, token);
  assert.equal(logoutResponse.status, 204);
  const signedOutResponse = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Cookie: cookie },
  });
  assert.equal((await signedOutResponse.json()).user, null);
});

test("password reset request and confirmation replace the password securely", async () => {
  const storedUser = Array.from(users.values())[0];
  let { token, cookie } = await getCsrf();
  const requestResponse = await postJson(
    "/api/auth/password-reset/request",
    { email: storedUser.email },
    cookie,
    token
  );
  assert.equal(requestResponse.status, 200);
  const requestResult = await requestResponse.json();
  const resetToken = requestResult.developmentResetToken;
  assert.equal(resetToken.length, 64);

  const csrfResult = await getCsrf();
  cookie = csrfResult.cookie;
  token = csrfResult.token;
  const confirmResponse = await postJson(
    "/api/auth/password-reset/confirm",
    { token: resetToken, password: "a-new-secure-password-456" },
    cookie,
    token
  );
  assert.equal(confirmResponse.status, 200);

  const loginCsrf = await getCsrf();
  const loginResponse = await postJson(
    "/api/auth/login",
    { email: storedUser.email, password: "a-new-secure-password-456" },
    loginCsrf.cookie,
    loginCsrf.token
  );
  assert.equal(loginResponse.status, 200);
  storedUser.passwordHash = await bcrypt.hash("a-secure-password-123", 4);
});

test("writers can save private drafts, publish, revise, and unpublish their posts", async () => {
  posts.clear();
  revisions.clear();
  const storedUser = Array.from(users.values())[0];
  let { token, cookie } = await getCsrf();
  const loginResponse = await postJson(
    "/api/auth/login",
    { email: storedUser.email, password: "a-secure-password-123" },
    cookie,
    token
  );
  assert.equal(loginResponse.status, 200);
  const login = await loginResponse.json();
  cookie = loginResponse.headers.get("set-cookie").split(";")[0];
  token = login.csrfToken;

  const unauthorizedResponse = await fetch(
    `${baseUrl}/api/dashboard/posts`
  );
  assert.equal(unauthorizedResponse.status, 401);
  const writerAdminResponse = await fetch(`${baseUrl}/api/admin/sources`, {
    headers: { Cookie: cookie },
  });
  assert.equal(writerAdminResponse.status, 403);

  const draftResponse = await postJson(
    "/api/dashboard/posts",
    {
      title: "First published story",
      excerpt: "An excerpt",
      body: "A private draft body.",
      category: "politics",
      tags: ["world"],
    },
    cookie,
    token
  );
  assert.equal(draftResponse.status, 201);
  const draft = await draftResponse.json();

  const privateListResponse = await fetch(`${baseUrl}/api/posts`);
  assert.equal((await privateListResponse.json()).total, 0);
  const privateDetailResponse = await fetch(
    `${baseUrl}/api/posts/${encodeURIComponent(draft.slug)}`
  );
  assert.equal(privateDetailResponse.status, 404);

  let otherWriterSession = await getCsrf();
  const otherWriterResponse = await postJson(
    "/api/auth/register",
    { email: "other@example.com", password: "another-secure-password" },
    otherWriterSession.cookie,
    otherWriterSession.token
  );
  assert.equal(otherWriterResponse.status, 201);
  const otherWriter = await otherWriterResponse.json();
  otherWriterSession = {
    cookie: otherWriterResponse.headers.get("set-cookie").split(";")[0],
    token: otherWriter.csrfToken,
  };
  const otherWriterPosts = await fetch(`${baseUrl}/api/dashboard/posts`, {
    headers: { Cookie: otherWriterSession.cookie },
  });
  assert.deepEqual(await otherWriterPosts.json(), []);
  const otherWriterUpdate = await postJson(
    `/api/dashboard/posts/${draft.id}`,
    { title: "Taken over" },
    otherWriterSession.cookie,
    otherWriterSession.token,
    "PATCH"
  );
  assert.equal(otherWriterUpdate.status, 404);

  users.get(otherWriter.user.id).role = "admin";
  const sourcesResponse = await fetch(`${baseUrl}/api/admin/sources`, {
    headers: { Cookie: otherWriterSession.cookie },
  });
  assert.equal(sourcesResponse.status, 200);
  assert.deepEqual(await sourcesResponse.json(), []);

  const invalidSourceResponse = await postJson(
    "/api/admin/sources",
    {
      name: "Invalid feed",
      feedUrl: "https://feed.example/news.xml",
      categories: ["politics", "politics"],
    },
    otherWriterSession.cookie,
    otherWriterSession.token
  );
  assert.equal(invalidSourceResponse.status, 400);

  const createSourceResponse = await postJson(
    "/api/admin/sources",
    {
      name: "Example Politics Feed",
      feedUrl: "https://feed.example/news.xml",
      categories: ["politics"],
    },
    otherWriterSession.cookie,
    otherWriterSession.token
  );
  assert.equal(createSourceResponse.status, 201);
  const createdSource = await createSourceResponse.json();
  assert.equal(createdSource.type, "rss");
  assert.equal(createdSource.enabled, true);

  const disableSourceResponse = await postJson(
    `/api/admin/sources/${createdSource.id}`,
    { enabled: false },
    otherWriterSession.cookie,
    otherWriterSession.token,
    "PATCH"
  );
  assert.equal(disableSourceResponse.status, 200);
  const disabledSource = await disableSourceResponse.json();
  assert.equal(disabledSource.enabled, false);
  const disabledRunResponse = await postJson(
    `/api/admin/sources/${createdSource.id}/run`,
    {},
    otherWriterSession.cookie,
    otherWriterSession.token
  );
  assert.equal(disabledRunResponse.status, 409);

  await postJson(
    `/api/admin/sources/${createdSource.id}`,
    { enabled: true },
    otherWriterSession.cookie,
    otherWriterSession.token,
    "PATCH"
  );
  const queuedRunResponse = await postJson(
    `/api/admin/sources/${createdSource.id}/run`,
    {},
    otherWriterSession.cookie,
    otherWriterSession.token
  );
  assert.equal(queuedRunResponse.status, 202);
  const duplicateRunResponse = await postJson(
    `/api/admin/sources/${createdSource.id}/run`,
    {},
    otherWriterSession.cookie,
    otherWriterSession.token
  );
  assert.equal(duplicateRunResponse.status, 409);

  const emptyBodyResponse = await postJson(
    `/api/dashboard/posts/${draft.id}`,
    { body: "" },
    cookie,
    token,
    "PATCH"
  );
  assert.equal(emptyBodyResponse.status, 200);

  const missingBodyPublishResponse = await postJson(
    `/api/dashboard/posts/${draft.id}/publish`,
    {},
    cookie,
    token
  );
  assert.equal(missingBodyPublishResponse.status, 400);
  assert.equal((await missingBodyPublishResponse.json()).error, "Add story text before publishing.");

  const restoreBodyResponse = await postJson(
    `/api/dashboard/posts/${draft.id}`,
    { body: "A private draft body." },
    cookie,
    token,
    "PATCH"
  );
  assert.equal(restoreBodyResponse.status, 200);

  const draftRevisionId = posts.get(draft.id).draftRevisionId;
  const savedRevision = revisions.get(draftRevisionId);
  const mongooseLikeRevision = Object.create(savedRevision);
  mongooseLikeRevision.toObject = () => ({ ...savedRevision });
  revisions.set(draftRevisionId, mongooseLikeRevision);

  const publishResponse = await postJson(
    `/api/dashboard/posts/${draft.id}/publish`,
    {},
    cookie,
    token
  );
  assert.equal(publishResponse.status, 200);
  const published = await publishResponse.json();

  const publicListResponse = await fetch(`${baseUrl}/api/posts?q=First`);
  const publicList = await publicListResponse.json();
  assert.equal(publicList.total, 1);
  assert.equal(publicList.posts[0].slug, published.slug);
  const categoriesResponse = await fetch(`${baseUrl}/api/categories`);
  assert.deepEqual(await categoriesResponse.json(), ["politics"]);

  const updateResponse = await postJson(
    `/api/dashboard/posts/${draft.id}`,
    { body: "A new private revision." },
    cookie,
    token,
    "PATCH"
  );
  assert.equal(updateResponse.status, 200);

  const stillPublicResponse = await fetch(
    `${baseUrl}/api/posts/${published.slug}`
  );
  assert.equal((await stillPublicResponse.json()).body, "A private draft body.");

  const revisionPublishResponse = await postJson(
    `/api/dashboard/posts/${draft.id}/publish`,
    {},
    cookie,
    token
  );
  assert.equal(revisionPublishResponse.status, 200);
  const updatedPublicResponse = await fetch(
    `${baseUrl}/api/posts/${published.slug}`
  );
  assert.equal(
    (await updatedPublicResponse.json()).body,
    "A new private revision."
  );

  const unpublishResponse = await postJson(
    `/api/dashboard/posts/${draft.id}/unpublish`,
    {},
    cookie,
    token
  );
  assert.equal(unpublishResponse.status, 200);
  const hiddenResponse = await fetch(`${baseUrl}/api/posts/${published.slug}`);
  assert.equal(hiddenResponse.status, 404);

  // Admin can archive and edit posts, while writers cannot edit/unpublish archived posts.
  const republishResponse = await postJson(
    `/api/dashboard/posts/${draft.id}/publish`,
    {},
    cookie,
    token
  );
  assert.equal(republishResponse.status, 200);

  const adminPatchResponse = await postJson(
    `/api/admin/posts/${draft.id}`,
    { title: "Admin edited headline", category: "ai", tags: ["updated-tag"] },
    otherWriterSession.cookie,
    otherWriterSession.token,
    "PATCH"
  );
  assert.equal(adminPatchResponse.status, 200);

  const searchEditedResponse = await fetch(`${baseUrl}/api/posts?q=Admin%20edited&category=ai`);
  const searchEdited = await searchEditedResponse.json();
  assert.equal(searchEdited.total, 1);
  assert.equal(searchEdited.posts[0].title, "Admin edited headline");

  const archiveResponse = await postJson(
    `/api/admin/posts/${draft.id}/archive`,
    {},
    otherWriterSession.cookie,
    otherWriterSession.token
  );
  assert.equal(archiveResponse.status, 200);
  assert.equal((await archiveResponse.json()).status, "archived");

  const writerEditArchived = await postJson(
    `/api/dashboard/posts/${draft.id}`,
    { title: "Should fail" },
    cookie,
    token,
    "PATCH"
  );
  assert.equal(writerEditArchived.status, 409);

  const writerUnpublishArchived = await postJson(
    `/api/dashboard/posts/${draft.id}/unpublish`,
    {},
    cookie,
    token
  );
  assert.equal(writerUnpublishArchived.status, 409);

  const restoreResponse = await postJson(
    `/api/admin/posts/${draft.id}/restore`,
    {},
    otherWriterSession.cookie,
    otherWriterSession.token
  );
  assert.equal(restoreResponse.status, 200);
  assert.equal((await restoreResponse.json()).status, "draft");
});
