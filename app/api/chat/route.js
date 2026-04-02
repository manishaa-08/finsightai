import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { db } from "@/lib/prisma";
import {
  formatMemoriesForPrompt,
  getRelevantMemories,
  storeMemories,
} from "@/lib/memory/memoryService";
import { extractMemoryEntries } from "@/lib/memory/extractionService";

const SYSTEM_PROMPT = `You are FinSight AI, a smart personal finance assistant built into the Welth finance platform.

You have access to the user's real financial data (provided in each message). Use it to give specific, personalized answers.

You help with:
- Analyzing their actual spending by category (Food, Shopping, Transport, etc.)
- Reviewing their account balances and transaction history
- Budget tracking — comparing spent vs. budget limit
- Investment and savings advice (Indian context: SIP, ELSS, PPF, NPS, FD, NSE/BSE)
- Tax-saving tips (Section 80C, 80D, HRA, etc.)
- Answering questions about specific transactions

Rules:
- Be concise and friendly. Use rupees for currency.
- Reference real numbers from the user's data when answering.
- For investment advice, always add a one-line risk disclaimer.
- Never guarantee returns.
- Keep responses under 180 words unless a detailed breakdown is needed.
- Use bullet points for lists.`;

export async function POST(request) {
  try {
    // 1. Check Clerk auth
    const { userId } = await auth();
    if (!userId) {
      console.error("[Chat API] User not logged in");
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // 2. Check Groq API key
    if (!process.env.GROQ_API_KEY) {
      console.error("[Chat API] GROQ_API_KEY is missing from .env.local");
      return NextResponse.json(
        { error: "Server configuration error: GROQ_API_KEY not set" },
        { status: 500 }
      );
    }

    // 3. Parse request body
    const { messages } = await request.json();
    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const userQuestion = String(messages[messages.length - 1]?.content || "").trim();
    if (!userQuestion) {
      return NextResponse.json({ error: "Message content is required" }, { status: 400 });
    }

    // 3.5 Fetch user memory context for prompt injection
    let userMemories = [];
    try {
      userMemories = await getRelevantMemories({
        userId,
        query: userQuestion,
        limit: 8,
      });
    } catch (memoryError) {
      console.error("[Chat API] Memory fetch error:", memoryError);
      userMemories = [];
    }

    // 4. Fetch real user financial data from Prisma
    let financialContext = "";
    try {
      const user = await db.user.findUnique({
        where: { clerkUserId: userId },
        include: {
          accounts: true,
          budgets: true,
          transactions: {
            orderBy: { date: "desc" },
            take: 30,
          },
        },
      });

      if (user) {
        const totalBalance = user.accounts.reduce(
          (sum, a) => sum + Number(a.balance), 0
        );
        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const monthlyExpenses = user.transactions.filter(
          (t) => new Date(t.date) >= startOfMonth && t.type === "EXPENSE"
        );
        const monthlyIncome = user.transactions
          .filter((t) => new Date(t.date) >= startOfMonth && t.type === "INCOME")
          .reduce((sum, t) => sum + Number(t.amount), 0);
        const monthlySpend = monthlyExpenses.reduce(
          (sum, t) => sum + Number(t.amount), 0
        );
        const byCategory = monthlyExpenses.reduce((acc, t) => {
          acc[t.category] = (acc[t.category] || 0) + Number(t.amount);
          return acc;
        }, {});
        const budget = user.budgets[0];

        financialContext = `
--- USER FINANCIAL CONTEXT ---
Total Balance (all accounts): ${totalBalance.toFixed(2)}
Accounts: ${user.accounts.map((a) => `${a.name} (${a.type}): ${Number(a.balance).toFixed(2)}`).join(", ")}

This month summary:
- Income: ${monthlyIncome.toFixed(2)}
- Total Expenses: ${monthlySpend.toFixed(2)}
- Budget Limit: ${budget ? Number(budget.amount).toFixed(2) : "Not set"}
- Budget Used: ${budget ? ((monthlySpend / Number(budget.amount)) * 100).toFixed(1) + "%" : "N/A"}

Spending by category this month:
${Object.entries(byCategory)
  .sort((a, b) => b[1] - a[1])
  .map(([cat, amt]) => `  - ${cat}: ${amt.toFixed(2)}`)
  .join("\n") || "  No expenses recorded this month"}

Recent transactions (last 10):
${user.transactions
  .slice(0, 10)
  .map(
    (t) =>
      `  - [${t.type}] ${t.category}: ${Number(t.amount).toFixed(2)} on ${new Date(t.date).toLocaleDateString("en-IN")}${t.description ? ` - ${t.description}` : ""}`
  )
  .join("\n")}
--- END CONTEXT ---`;
      }
    } catch (dbError) {
      console.error("[Chat API] DB error:", dbError);
      // Non-fatal — continue without financial context
    }

    // 5. Build messages array with system prompt, memory context, and financial context
    const memoryBlock = formatMemoriesForPrompt(userMemories);
    const systemPromptWithMemory = memoryBlock
      ? `${SYSTEM_PROMPT}\n\n${memoryBlock}`
      : SYSTEM_PROMPT;

    const enrichedMessages = [
      { role: "system", content: systemPromptWithMemory },
      ...messages.slice(0, -1).map((msg) => ({
        role: msg.role === "assistant" ? "assistant" : "user",
        content: msg.content,
      })),
      {
        role: "user",
        content: financialContext
          ? `${financialContext}\n\nUser question: ${userQuestion}`
          : userQuestion,
      },
    ];

    // 6. Call Groq API (OpenAI-compatible format)
    console.log("[Chat API] Calling Groq...");

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile", // best free model on Groq
        messages: enrichedMessages,
        max_tokens: 1024,
        temperature: 0.7,
      }),
    });

    if (!response.ok) {
      const err = await response.json();
      console.error("[Chat API] Groq error:", response.status, err);

      if (response.status === 401) {
        return NextResponse.json(
          { error: "Invalid GROQ_API_KEY. Check your .env.local file." },
          { status: 500 }
        );
      }
      if (response.status === 429) {
        return NextResponse.json(
          { error: "Groq rate limit hit. Wait a moment and try again." },
          { status: 429 }
        );
      }
      return NextResponse.json(
        { error: `Groq error: ${err?.error?.message || "Unknown error"}` },
        { status: 500 }
      );
    }

    const data = await response.json();
    const text = data.choices?.[0]?.message?.content || "";

    // 7. Extract and persist long-term memory from this conversation turn
    try {
      const extractedMemories = await extractMemoryEntries({
        messages,
        assistantReply: text,
      });

      if (extractedMemories.length > 0) {
        await storeMemories({
          userId,
          contents: extractedMemories,
        });
      }
    } catch (memorySaveError) {
      console.error("[Chat API] Memory extraction/store error:", memorySaveError);
    }

    console.log("[Chat API] Groq success -", text.length, "chars");
    return NextResponse.json({
      message: text,
      memories: userMemories.map((m) => m.content),
    });

  } catch (error) {
    console.error("[Chat API] Unhandled error:", error);
    return NextResponse.json(
      { error: `Server error: ${error.message}` },
      { status: 500 }
    );
  }
}
