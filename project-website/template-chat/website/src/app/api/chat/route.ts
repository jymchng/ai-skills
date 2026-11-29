import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { LATEST_DOC_VERSION, resolveVersion } from "@/lib/docs-server";
import {
  CHAT_MODEL,
  MAX_MESSAGES,
  MAX_MESSAGE_CHARS,
  MAX_REPLY_TOKENS,
  OPENROUTER_URL,
  chatApiKey,
  chatEnabled,
  rateLimited,
  retrieve,
  systemPrompt,
} from "@/lib/chat";
import { SITE } from "@/site.config";

/**
 * Docs chat: a thin, docs-grounded proxy to OpenRouter's `openrouter/free`
 * router. Disabled (503 / `{ enabled: false }`) unless OPENROUTER_FREE_API_KEY
 * is set in the server environment. The browser never sees the key and never
 * chooses the model: the request schema has no `model` field.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BODY_LIMIT_BYTES = 64 * 1024;

const requestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(MAX_MESSAGE_CHARS),
      })
    )
    .min(1)
    .max(MAX_MESSAGES),
  version: z.string().max(40).optional(),
});

/** Lets the widget decide whether to render at all. Never reveals the key. */
export async function GET() {
  return NextResponse.json(
    { enabled: chatEnabled(), model: chatEnabled() ? CHAT_MODEL : null },
    { headers: { "Cache-Control": "no-store" } }
  );
}

function clientId(request: NextRequest): string {
  return (
    request.headers.get("x-nf-client-connection-ip") ??
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

export async function POST(request: NextRequest) {
  if (!chatEnabled()) {
    return NextResponse.json(
      { error: "Chat is not enabled on this deployment." },
      { status: 503 }
    );
  }
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > BODY_LIMIT_BYTES) {
    return NextResponse.json({ error: "Request too large." }, { status: 413 });
  }
  if (rateLimited(clientId(request))) {
    return NextResponse.json(
      { error: "Too many questions. Please wait a few minutes and try again." },
      { status: 429 }
    );
  }

  let parsed;
  try {
    parsed = requestSchema.safeParse(await request.json());
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid chat request." }, { status: 400 });
  }
  const { messages } = parsed.data;
  const version = resolveVersion(parsed.data.version) ?? LATEST_DOC_VERSION;
  if (messages[messages.length - 1].role !== "user") {
    return NextResponse.json({ error: "The last message must be from the user." }, { status: 400 });
  }

  const question = [...messages].reverse().find((m) => m.role === "user")!.content;
  const pages = retrieve(question, version);

  const headers: Record<string, string> = {
    Authorization: `Bearer ${chatApiKey()}`,
    "Content-Type": "application/json",
    "X-Title": `${SITE.name} docs chat`,
  };
  const referer: string = SITE.siteUrl;
  if (referer) headers["HTTP-Referer"] = referer;

  let upstream: Response;
  try {
    upstream = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: CHAT_MODEL,
        stream: true,
        max_tokens: MAX_REPLY_TOKENS,
        temperature: 0.2,
        messages: [{ role: "system", content: systemPrompt(version, pages) }, ...messages],
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    return NextResponse.json({ error: "The model did not respond in time." }, { status: 504 });
  }

  if (!upstream.ok || !upstream.body) {
    const status = upstream.status === 429 ? 429 : 502;
    return NextResponse.json(
      {
        error:
          upstream.status === 429
            ? "The free model is rate limited right now. Try again in a minute."
            : "The model provider returned an error.",
      },
      { status }
    );
  }

  const sources = pages.map((p) => ({ slug: p.slug, title: p.title }));
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Chat-Version": version,
      "X-Chat-Sources": encodeURIComponent(JSON.stringify(sources)),
    },
  });
}
