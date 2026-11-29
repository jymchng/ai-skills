"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Loader2, MessageCircle, Send, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Markdown } from "@/components/markdown";
import { LATEST_DOC_VERSION, isKnownVersion } from "@/lib/docs-versions";
import { SITE } from "@/site.config";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}
interface Source {
  slug: string;
  title: string;
}

const MAX_INPUT = 2000;

/**
 * Floating "Ask the docs" assistant. Renders NOTHING unless the server reports
 * `enabled: true` (i.e. OPENROUTER_FREE_API_KEY is set there); on static hosts
 * `/api/chat` does not exist, the probe fails, and the widget stays hidden.
 * The model is chosen on the server; this component never sends one.
 */
export function ChatWidget() {
  const pathname = usePathname();
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [version, setVersion] = useState(LATEST_DOC_VERSION);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/chat", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { enabled: false }))
      .then((j: { enabled?: boolean }) => alive && setEnabled(j.enabled === true))
      .catch(() => alive && setEnabled(false));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, open]);

  if (!enabled) return null;

  const browsing = (() => {
    const segment = /^\/docs\/([^/]+)/.exec(pathname)?.[1] ?? "";
    return isKnownVersion(segment) ? segment : LATEST_DOC_VERSION;
  })();

  async function send() {
    const question = input.trim();
    if (!question || busy) return;
    const next: ChatMessage[] = [...messages, { role: "user", content: question }];
    setMessages([...next, { role: "assistant", content: "" }]);
    setInput("");
    setError(null);
    setBusy(true);
    setVersion(browsing);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-12), version: browsing }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      try {
        setSources(JSON.parse(decodeURIComponent(res.headers.get("X-Chat-Sources") ?? "[]")));
      } catch {
        setSources([]);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let answer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue; // SSE comments / keep-alives
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          try {
            const delta = JSON.parse(data).choices?.[0]?.delta?.content;
            if (typeof delta === "string") {
              answer += delta;
              setMessages([...next, { role: "assistant", content: answer }]);
            }
          } catch {
            /* partial JSON line: wait for more */
          }
        }
      }
      if (!answer) setError("The model returned an empty answer. Try rephrasing.");
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          size="lg"
          className="fixed right-4 bottom-4 z-40 gap-2 rounded-full shadow-lg"
          aria-label="Ask the docs"
        >
          <MessageCircle className="size-5" />
          <span className="hidden sm:inline">Ask the docs</span>
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle>Ask the {SITE.name} docs</SheetTitle>
          <SheetDescription>
            AI answers from the v{browsing} documentation and can be wrong. Your question is
            sent to a third-party model provider (OpenRouter).
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-4 py-4">
          {messages.length === 0 && (
            <p className="text-muted-foreground text-sm">
              Ask how to install, configure or use {SITE.name}. Answers cite the docs pages
              they came from.
            </p>
          )}
          {messages.map((m, i) => (
            <div
              key={i}
              className={
                m.role === "user"
                  ? "bg-primary text-primary-foreground ml-8 rounded-lg px-3 py-2 text-sm break-words"
                  : "bg-muted mr-4 min-w-0 rounded-lg px-3 py-2 text-sm break-words"
              }
            >
              {m.role === "user" ? (
                m.content
              ) : m.content ? (
                <Markdown content={m.content} />
              ) : (
                <Loader2 className="size-4 animate-spin" />
              )}
            </div>
          ))}
          {sources.length > 0 && !busy && messages.length > 0 && (
            <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
              Sources:
              {sources.map((s) => (
                <Link
                  key={s.slug}
                  href={s.slug === "index" ? `/docs/${version}` : `/docs/${version}/${s.slug}`}
                  className="text-foreground rounded border px-1.5 py-0.5 underline-offset-4 hover:underline"
                  onClick={() => setOpen(false)}
                >
                  {s.title}
                </Link>
              ))}
            </div>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <div ref={endRef} />
        </div>

        <form
          className="flex gap-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, MAX_INPUT))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder="Ask a question…"
            aria-label="Your question"
            rows={2}
            className="min-h-0 min-w-0 flex-1 resize-none text-base sm:text-sm"
          />
          {busy ? (
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Stop"
              onClick={() => abort.current?.abort()}
            >
              <Square className="size-4" />
            </Button>
          ) : (
            <Button type="submit" size="icon" aria-label="Send question" disabled={!input.trim()}>
              <Send className="size-4" />
            </Button>
          )}
        </form>
      </SheetContent>
    </Sheet>
  );
}
