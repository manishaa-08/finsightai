import { db } from "@/lib/prisma";
import { cosineSimilarity, generateEmbedding } from "@/lib/memory/embeddingService";

const MAX_MEMORIES_PER_USER = 100;
const DEFAULT_FETCH_LIMIT = 8;

function sanitizeContent(value) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, 260);
}

function normalizedKey(value) {
  return sanitizeContent(value)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenSet(value) {
  const tokens = normalizedKey(value)
    .split(" ")
    .filter((w) => w.length > 2);
  return new Set(tokens);
}

function textSimilarity(a, b) {
  const setA = tokenSet(a);
  const setB = tokenSet(b);
  if (!setA.size || !setB.size) return 0;

  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection++;
  }

  const union = setA.size + setB.size - intersection;
  if (!union) return 0;
  return intersection / union;
}

function isNearDuplicate(candidate, existingContent) {
  const exact = normalizedKey(candidate) === normalizedKey(existingContent);
  if (exact) return true;
  return textSimilarity(candidate, existingContent) >= 0.8;
}

async function pruneMemoryOverflow(userId) {
  const count = await db.memory.count({ where: { userId } });
  if (count <= MAX_MEMORIES_PER_USER) return;

  const overflow = count - MAX_MEMORIES_PER_USER;
  const oldest = await db.memory.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    take: overflow,
    select: { id: true },
  });

  if (oldest.length) {
    await db.memory.deleteMany({
      where: { id: { in: oldest.map((m) => m.id) } },
    });
  }
}

export async function storeMemory({ userId, content, embedding = null }) {
  const cleaned = sanitizeContent(content);
  if (!cleaned || cleaned.length < 10) return null;

  const latest = await db.memory.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, content: true },
  });

  const duplicate = latest.some((m) => isNearDuplicate(cleaned, m.content));
  if (duplicate) return null;

  const created = await db.memory.create({
    data: {
      userId,
      content: cleaned,
      embedding: Array.isArray(embedding) ? embedding : null,
    },
  });

  await pruneMemoryOverflow(userId);
  return created;
}

export async function storeMemories({ userId, contents }) {
  const lines = Array.isArray(contents) ? contents : [];
  if (!lines.length) return [];

  const inserted = [];
  for (const line of lines) {
    const cleaned = sanitizeContent(line);
    if (!cleaned) continue;

    const embedding = await generateEmbedding(cleaned);
    const item = await storeMemory({ userId, content: cleaned, embedding });
    if (item) inserted.push(item);
  }

  return inserted;
}

export async function getLatestMemories({ userId, limit = DEFAULT_FETCH_LIMIT }) {
  const safeLimit = Math.min(Math.max(Number(limit) || DEFAULT_FETCH_LIMIT, 1), 10);
  return db.memory.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: safeLimit,
  });
}

export async function getRelevantMemories({ userId, query, limit = DEFAULT_FETCH_LIMIT }) {
  const cleanedQuery = sanitizeContent(query);
  const safeLimit = Math.min(Math.max(Number(limit) || DEFAULT_FETCH_LIMIT, 1), 10);

  if (!cleanedQuery) {
    return getLatestMemories({ userId, limit: safeLimit });
  }

  const queryEmbedding = await generateEmbedding(cleanedQuery);
  if (queryEmbedding) {
    const candidates = await db.memory.findMany({
      where: {
        userId,
        embedding: { not: null },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    const scored = candidates
      .map((item) => ({
        item,
        score: cosineSimilarity(queryEmbedding, item.embedding || []),
      }))
      .filter((x) => x.score > 0.2)
      .sort((a, b) => b.score - a.score)
      .slice(0, safeLimit)
      .map((x) => x.item);

    if (scored.length) {
      return scored;
    }
  }

  return getLatestMemories({ userId, limit: safeLimit });
}

export function formatMemoriesForPrompt(memories) {
  const list = Array.isArray(memories) ? memories : [];
  if (!list.length) return "";

  const items = list
    .map((m) => sanitizeContent(m.content))
    .filter(Boolean)
    .map((line) => `- ${line}`)
    .join("\n");

  return `User Memory:\n${items}\n\nUse this context while answering.`;
}
