const EXTRACTION_SYSTEM_PROMPT = `You extract durable long-term user preferences from a finance chat.

Return ONLY valid JSON in this exact shape:
{
  "memories": ["..."]
}

Rules:
- Keep each memory concise: max 1-2 lines.
- Include only stable user facts/preferences/goals/risk profile.
- Do not include temporary one-off requests.
- Do not include sensitive IDs, account numbers, passwords, or secrets.
- Output at most 3 memories.
- If nothing important, return {"memories": []}.`;

function cleanModelJson(text) {
  const raw = String(text || "").trim();
  if (!raw) return "";

  const fenced = raw.match(/```json\s*([\s\S]*?)```/i) || raw.match(/```\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();

  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) return raw.slice(start, end + 1);
  return raw;
}

function normalizeMemoryLine(line) {
  return String(line || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-*•]+\s*/, "")
    .slice(0, 220);
}

export async function extractMemoryEntries({ messages, assistantReply }) {
  if (!process.env.GROQ_API_KEY) {
    return [];
  }

  const safeMessages = Array.isArray(messages) ? messages.slice(-12) : [];
  if (!safeMessages.length && !assistantReply) {
    return [];
  }

  const transcript = safeMessages
    .map((m) => `${m?.role === "assistant" ? "Assistant" : "User"}: ${String(m?.content || "").trim()}`)
    .join("\n");

  const extractionInput = `Transcript:\n${transcript}\n\nAssistant latest response:\n${String(assistantReply || "").trim()}`;

  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        temperature: 0.1,
        max_tokens: 220,
        messages: [
          { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
          { role: "user", content: extractionInput },
        ],
      }),
    });

    if (!response.ok) {
      return [];
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content || "";
    const payload = JSON.parse(cleanModelJson(content));
    const lines = Array.isArray(payload?.memories) ? payload.memories : [];

    const unique = [];
    const seen = new Set();

    for (const line of lines) {
      const normalized = normalizeMemoryLine(line);
      if (!normalized || normalized.length < 10) continue;
      const key = normalized.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(normalized);
      if (unique.length >= 3) break;
    }

    return unique;
  } catch {
    return [];
  }
}
