const crypto = require("node:crypto");
const { fetchGdeltItems } = require("./adapters/gdelt");
const { fetchRssItems } = require("./adapters/rss");
const {
  canonicalizeUrl,
  headlineSimilarity,
  isFreshPublication,
  normalizeHeadline,
} = require("./normalization");

const adapterByType = {
  gdelt: fetchGdeltItems,
  rss: fetchRssItems,
};

function storyDedupeKey(category, normalizedTopic) {
  const digest = crypto
    .createHash("sha256")
    .update(`${category}:${normalizedTopic}`)
    .digest("hex");
  return digest;
}

function sourceReference(source, item) {
  return {
    sourceId: source._id,
    providerId: item.providerId || "",
    sourceUrl: item.sourceUrl,
    publisher: item.publisher || "",
    excerpt: item.excerpt || "",
  };
}

async function attachItemToStory({
  NewsItemModel,
  StoryModel,
  AuditEventModel,
  item,
  category,
  publishedAt,
  now,
}) {
  const existingStories = await StoryModel.find({
    category,
    freshnessAt: { $gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
  })
    .sort({ freshnessAt: -1 })
    .limit(500);
  const matches = existingStories
    .map((story) => ({
      story,
      score: headlineSimilarity(item.headline, story.normalizedTopic),
    }))
    .filter((match) => match.score >= 0.5)
    .sort((left, right) => right.score - left.score);
  const best = matches[0];
  const hasAmbiguousMatch =
    best &&
    (best.score < 0.72 ||
      (matches[1] && best.score - matches[1].score < 0.05));
  const normalizedTopic = normalizeHeadline(item.headline);
  const dedupeKey = storyDedupeKey(category, normalizedTopic);

  if (best && best.score >= 0.72 && !hasAmbiguousMatch) {
    await StoryModel.updateOne(
      { _id: best.story._id },
      {
        $addToSet: { newsItemIds: item._id },
        $max: { freshnessAt: publishedAt },
      }
    );
    await NewsItemModel.updateOne({ _id: item._id }, { $set: { storyId: best.story._id } });
    if (AuditEventModel) {
      try {
        await AuditEventModel.create({
          actor: "system",
          action: "ingestion.item.duplicate",
          targetType: "news-item",
          targetId: item._id.toString(),
          state: {
            headline: item.headline,
            category,
            matchedStoryId: best.story._id.toString(),
            similarityScore: Math.round(best.score * 100) / 100,
          },
        });
      } catch {}
    }
    return { status: "duplicate", storyId: best.story._id };
  }

  if (hasAmbiguousMatch) {
    await StoryModel.updateOne(
      { _id: best.story._id },
      {
        $addToSet: { newsItemIds: item._id },
        $max: { freshnessAt: publishedAt },
        $set: {
          selectionStatus: "ambiguous",
          deduplicationReason: "Similar headlines could not be grouped confidently.",
        },
      }
    );
    await NewsItemModel.updateOne({ _id: item._id }, { $set: { storyId: best.story._id } });
    if (AuditEventModel) {
      try {
        await AuditEventModel.create({
          actor: "system",
          action: "ingestion.item.ambiguous",
          targetType: "news-item",
          targetId: item._id.toString(),
          state: {
            headline: item.headline,
            category,
            matchedStoryId: best.story._id.toString(),
            similarityScore: Math.round(best.score * 100) / 100,
            reason: "Similar headlines could not be grouped confidently.",
          },
        });
      } catch {}
    }
    return { status: "ambiguous", storyId: best.story._id };
  }

  let story;
  try {
    story = await StoryModel.findOneAndUpdate(
      { dedupeKey },
      {
        $setOnInsert: {
          normalizedTopic,
          dedupeKey,
          category,
          freshnessAt: publishedAt,
          selectionStatus: "candidate",
        },
        $addToSet: { newsItemIds: item._id },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) {
      throw error;
    }
    story = await StoryModel.findOne({ dedupeKey });
    if (!story) {
      throw error;
    }
    await StoryModel.updateOne(
      { _id: story._id },
      {
        $addToSet: { newsItemIds: item._id },
        $max: { freshnessAt: publishedAt },
      }
    );
  }

  await NewsItemModel.updateOne({ _id: item._id }, { $set: { storyId: story._id } });
  if (AuditEventModel) {
    try {
      await AuditEventModel.create({
        actor: "system",
        action: "ingestion.item.candidate",
        targetType: "news-item",
        targetId: item._id.toString(),
        state: {
          headline: item.headline,
          category,
          storyId: story._id.toString(),
          similarityScore: best ? Math.round(best.score * 100) / 100 : null,
        },
      });
    } catch {}
  }
  return { status: "candidate", storyId: story._id };
}

async function storeSourceItem({
  source,
  candidate,
  NewsItemModel,
  StoryModel,
  AuditEventModel,
  now,
}) {
  const canonicalUrl = canonicalizeUrl(candidate.canonicalUrl || candidate.sourceUrl);
  const publishedAt = new Date(candidate.publishedAt);
  if (!candidate.headline) {
    if (AuditEventModel) {
      try {
        await AuditEventModel.create({
          actor: "system",
          action: "ingestion.item.skipped",
          targetType: "news-item",
          targetId: candidate.sourceUrl,
          state: { headline: candidate.headline, category: candidate.category, reason: "Missing headline" },
        });
      } catch {}
    }
    return { status: "skipped" };
  }
  if (!isFreshPublication(publishedAt, now)) {
    if (AuditEventModel) {
      try {
        await AuditEventModel.create({
          actor: "system",
          action: "ingestion.item.skipped",
          targetType: "news-item",
          targetId: candidate.sourceUrl,
          state: { headline: candidate.headline, category: candidate.category, reason: "Outside 24-hour freshness window" },
        });
      } catch {}
    }
    return { status: "skipped" };
  }
  if (!source.categories.includes(candidate.category)) {
    if (AuditEventModel) {
      try {
        await AuditEventModel.create({
          actor: "system",
          action: "ingestion.item.skipped",
          targetType: "news-item",
          targetId: candidate.sourceUrl,
          state: { headline: candidate.headline, category: candidate.category, sourceCategories: source.categories, reason: "Category not in source's configured categories" },
        });
      } catch {}
    }
    return { status: "skipped" };
  }

  const sourceId = source._id;
  const reference = sourceReference(source, candidate);
  const referenceUpdate = {
    $addToSet: {
      sourceIds: sourceId,
      supportingSources: reference,
    },
  };
  const insertUpdate = {
    $setOnInsert: {
      sourceId,
      providerId: candidate.providerId || "",
      canonicalUrl,
      sourceUrl: candidate.sourceUrl,
      headline: candidate.headline,
      publisher: candidate.publisher || "",
      publishedAt,
      ingestedAt: now,
      excerpt: candidate.excerpt || "",
      category: candidate.category,
    },
    ...referenceUpdate,
  };

  let isNew = false;
  let item = await NewsItemModel.findOne({ canonicalUrl });
  if (!item && candidate.providerId) {
    item = await NewsItemModel.findOne({
      sourceId,
      providerId: candidate.providerId,
    });
  }

  if (item) {
    await NewsItemModel.updateOne({ _id: item._id }, referenceUpdate);
  } else {
    try {
      const result = await NewsItemModel.updateOne(
        { canonicalUrl },
        insertUpdate,
        { upsert: true }
      );
      isNew = Boolean(result.upsertedCount);
    } catch (error) {
      if (error.code !== 11000) {
        throw error;
      }
      item =
        (candidate.providerId &&
          (await NewsItemModel.findOne({ sourceId, providerId: candidate.providerId }))) ||
        (await NewsItemModel.findOne({ canonicalUrl }));
      if (!item) {
        throw error;
      }
      await NewsItemModel.updateOne({ _id: item._id }, referenceUpdate);
    }
  }

  item = item || (await NewsItemModel.findOne({ canonicalUrl }));
  if (!item) {
    throw new Error("Stored news item could not be retrieved.");
  }
  if (item.storyId) {
    return { status: "duplicate", storyId: item.storyId };
  }

  const story = await attachItemToStory({
    NewsItemModel,
    StoryModel,
    AuditEventModel,
    item,
    category: item.category,
    publishedAt: item.publishedAt,
    now,
  });
  return { ...story, isNew };
}

async function ingestSource(
  source,
  {
    NewsItemModel,
    StoryModel,
    AuditEventModel,
    safeFetch,
    now = new Date(),
  }
) {
  const adapter = adapterByType[source.type];
  if (!adapter) {
    throw new Error(`Unsupported source type: ${source.type}`);
  }

  const adapterOptions = { now };
  if (safeFetch) {
    adapterOptions.safeFetch = safeFetch;
  }
  const result = await adapter(source, adapterOptions);
  const envelope = Array.isArray(result) ? { items: result, warnings: [] } : result;
  const summary = {
    discovered: envelope.items.length,
    newItems: 0,
    duplicates: 0,
    ambiguous: 0,
    skipped: 0,
    warnings: envelope.warnings || [],
  };

  for (const candidate of envelope.items) {
    const outcome = await storeSourceItem({
      source,
      candidate,
      NewsItemModel,
      StoryModel,
      AuditEventModel,
      now,
    });
    if (outcome.status === "candidate" && outcome.isNew) {
      summary.newItems += 1;
    } else if (outcome.status === "duplicate") {
      summary.duplicates += 1;
    } else if (outcome.status === "ambiguous") {
      summary.ambiguous += 1;
    } else {
      summary.skipped += 1;
    }
  }

  return summary;
}

module.exports = {
  attachItemToStory,
  ingestSource,
  storeSourceItem,
  storyDedupeKey,
};
