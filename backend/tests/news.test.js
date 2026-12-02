const assert = require("node:assert/strict");
const { test } = require("node:test");
const createApp = require("../app");

async function startServer(app) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
  };
}

test("news endpoint reports missing API configuration without calling the provider", async () => {
  let providerCalled = false;
  const app = createApp({
    newsApiKey: "",
    newsFetch: async () => {
      providerCalled = true;
    },
  });
  const { server, baseUrl } = await startServer(app);

  try {
    const response = await fetch(`${baseUrl}/api/news?section=top`);
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /NEWSDATA_API_KEY/);
    assert.equal(providerCalled, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("news endpoint returns normalized articles and caches successful responses", async () => {
  let providerCalls = 0;
  let requestUrl;
  const app = createApp({
    newsApiKey: "test-key",
    newsFetch: async (url) => {
      providerCalls += 1;
      requestUrl = new URL(url);
      return {
        ok: true,
        json: async () => ({
          status: "success",
          results: [
            {
              article_id: "article-1",
              title: "AI update",
              description: "A short summary",
              link: "https://news.example/article-1",
              source_id: "example",
              language: "en",
            },
            {
              title: "Unsafe URL",
              link: "javascript:alert(1)",
            },
          ],
        }),
      };
    },
  });
  const { server, baseUrl } = await startServer(app);

  try {
    const firstResponse = await fetch(
      `${baseUrl}/api/news?section=ai&language=en,ur`
    );
    assert.equal(firstResponse.status, 200);
    const firstResult = await firstResponse.json();
    assert.equal(firstResult.articles.length, 1);
    assert.equal(firstResult.articles[0].id, "article-1");
    assert.equal(requestUrl.searchParams.get("language"), "en,ur");
    assert.equal(requestUrl.searchParams.get("apikey"), "test-key");

    const cachedResponse = await fetch(
      `${baseUrl}/api/news?section=ai&language=en,ur`
    );
    assert.equal(cachedResponse.status, 200);
    assert.equal(providerCalls, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
