const express = require("express");

function getBlogFields(body) {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const content = typeof body.body === "string" ? body.body : "";
  const author = typeof body.author === "string" ? body.author.trim() : "";

  if (!title || !content.trim() || !author) {
    return null;
  }

  return { title, body: content, author };
}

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
    const blogs = await Blog.find().sort({ createdAt: -1 });
    res.json(blogs.map(serializeBlog));
  });

  router.get("/:id", async (req, res) => {
    const blog = await Blog.findById(req.params.id);
    if (!blog) {
      return res.status(404).json({ error: "Blog not found." });
    }

    res.json(serializeBlog(blog));
  });

  router.post("/", async (req, res) => {
    const fields = getBlogFields(req.body || {});
    if (!fields) {
      return res.status(400).json({
        error: "Title, body, and author are required.",
      });
    }

    const blog = new Blog(fields);
    await blog.save();
    res.status(201).json(serializeBlog(blog));
  });

  router.put("/:id", async (req, res) => {
    const fields = getBlogFields(req.body || {});
    if (!fields) {
      return res.status(400).json({
        error: "Title, body, and author are required.",
      });
    }

    const blog = await Blog.findByIdAndUpdate(req.params.id, fields, {
      new: true,
      runValidators: true,
    });
    if (!blog) {
      return res.status(404).json({ error: "Blog not found." });
    }

    res.json(serializeBlog(blog));
  });

  router.delete("/:id", async (req, res) => {
    const blog = await Blog.findByIdAndDelete(req.params.id);
    if (!blog) {
      return res.status(404).json({ error: "Blog not found." });
    }

    res.status(204).end();
  });

  return router;
}

module.exports = createBlogRouter;
