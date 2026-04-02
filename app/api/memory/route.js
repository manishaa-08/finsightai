import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import {
  getLatestMemories,
  getRelevantMemories,
  storeMemories,
} from "@/lib/memory/memoryService";

export async function GET(request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const query = searchParams.get("q") || "";
    const limit = Number(searchParams.get("limit") || 8);

    const memories = query
      ? await getRelevantMemories({ userId, query, limit })
      : await getLatestMemories({ userId, limit });

    return NextResponse.json({
      memories: memories.map((m) => ({
        id: m.id,
        content: m.content,
        createdAt: m.createdAt,
      })),
    });
  } catch (error) {
    return NextResponse.json(
      { error: `Failed to fetch memory: ${error.message}` },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const content = typeof body?.content === "string" ? body.content : "";
    const contents = Array.isArray(body?.contents) ? body.contents : [];

    const payload = contents.length ? contents : content ? [content] : [];
    if (!payload.length) {
      return NextResponse.json({ error: "No memory content provided" }, { status: 400 });
    }

    const inserted = await storeMemories({ userId, contents: payload });

    return NextResponse.json({
      saved: inserted.length,
      memories: inserted.map((m) => ({
        id: m.id,
        content: m.content,
        createdAt: m.createdAt,
      })),
    });
  } catch (error) {
    return NextResponse.json(
      { error: `Failed to save memory: ${error.message}` },
      { status: 500 }
    );
  }
}
