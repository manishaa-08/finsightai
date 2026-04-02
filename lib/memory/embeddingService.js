const EMBEDDING_MODEL = process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small";

function normalizeEmbedding(value) {
  if (!Array.isArray(value)) return null;
  if (value.length === 0) return null;
  const vector = value.map((n) => Number(n));
  if (vector.some((n) => Number.isNaN(n))) return null;
  return vector;
}

export async function generateEmbedding(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return null;

  if (!process.env.OPENAI_EMBEDDING_API_KEY) {
    return null;
  }

  const response = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.OPENAI_EMBEDDING_API_KEY}`,
    },
    body: JSON.stringify({
      model: EMBEDDING_MODEL,
      input: trimmed,
    }),
  });

  if (!response.ok) {
    return null;
  }

  const data = await response.json();
  return normalizeEmbedding(data?.data?.[0]?.embedding);
}

export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return 0;
  if (a.length === 0 || a.length !== b.length) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }

  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
