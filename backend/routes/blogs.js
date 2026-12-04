const express = require("express");

function serializeBlog(blog) {
  return {
    id: blog._id.toString(),
    title: blog.title,
    body: blog.body,
    author: blog.author,
  };
}

function createBlogRouter(Blog) {
  const router = express.Router();

  router.get("/", async (req, res) => {
    const blogs = await Blog.find({
      $or: [{ status: "published" }, { status: { $exists: false } }],
    }).sort({ publishedAt: -1, createdAt: -1 });
    res.json(blogs.map(serializeBlog));
  });

  router.get("/:id", async (req, res) => {
    const blog = await Blog.findOne({
      $or: [{ slug: req.params.id }, { _id: req.params.id }],
    });
    if (!blog || (blog.status && blog.status !== "published")) {
      return res.status(404).json({ error: "Blog not found." });
    }

    res.json(serializeBlog(blog));
  });

  router.post("/", (req, res) =>
    res.status(410).json({ error: "Use the authenticated writer dashboard." })
  );
  router.put("/:id", (req, res) =>
    res.status(410).json({ error: "Use the authenticated writer dashboard." })
  );
  router.delete("/:id", (req, res) =>
    res.status(410).json({ error: "Use the authenticated writer dashboard." })
  );

  return router;
}

module.exports = createBlogRouter;
