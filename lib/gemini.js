export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.0-flash";

class GeminiServiceError extends Error {
  constructor(message, { status = 500, retryAfterMs = 0 } = {}) {
    super(message);
    this.name = "GeminiServiceError";
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

function extractMessage(error) {
  if (!error) return "Unknown Gemini error";
  if (typeof error === "string") return error;
  return error.message || "Unknown Gemini error";
}

function parseRetryAfterMs(message) {
  const retryInMatch = message.match(/retry in\s+([\d.]+)s/i);
  if (retryInMatch) {
    return Math.ceil(Number(retryInMatch[1]) * 1000);
  }

  const retryDelayMatch = message.match(/"retryDelay":"(\d+)s"/i);
  if (retryDelayMatch) {
    return Number(retryDelayMatch[1]) * 1000;
  }

  return 1500;
}

function parseGeminiError(error) {
  const message = extractMessage(error);
  const is429 = /\[429\s+Too\s+Many\s+Requests\]/i.test(message);
  const isQuotaExceeded = /quota exceeded/i.test(message);
  const hasNoQuotaConfigured = /limit:\s*0/i.test(message);

  if (is429 && (isQuotaExceeded || hasNoQuotaConfigured)) {
    return {
      status: 429,
      retryAfterMs: parseRetryAfterMs(message),
      shouldRetry: false,
      userMessage:
        "AI requests are currently unavailable because Gemini API quota is exhausted or not enabled for this project. Enable billing or use an API key/project with available quota, then try again.",
    };
  }

  if (is429) {
    return {
      status: 429,
      retryAfterMs: parseRetryAfterMs(message),
      shouldRetry: true,
      userMessage:
        "AI is rate-limited right now. Please retry in a few seconds.",
    };
  }

  return {
    status: 500,
    retryAfterMs: 0,
    shouldRetry: false,
    userMessage: message,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runGeminiRequest(operation, { maxRetries = 2 } = {}) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      const parsed = parseGeminiError(error);

      if (parsed.shouldRetry && attempt < maxRetries) {
        await sleep(parsed.retryAfterMs);
        continue;
      }

      throw new GeminiServiceError(parsed.userMessage, {
        status: parsed.status,
        retryAfterMs: parsed.retryAfterMs,
      });
    }
  }

  throw new GeminiServiceError("Gemini request failed", { status: 500 });
}
