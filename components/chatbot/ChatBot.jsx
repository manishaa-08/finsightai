"use client";

import { useState, useRef, useEffect } from "react";
import {
  Bot,
  X,
  Send,
  RotateCcw,
  Loader2,
  Sparkles,
  Maximize2,
  Minimize2,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";

const DEFAULT_PANEL_WIDTH = 560;
const MIN_PANEL_WIDTH = 360;
const MAX_PANEL_WIDTH = 700;
const SNAP_WIDTHS = [400, 520, 600];
const WIDTH_STORAGE_KEY = "chatbot-panel-width";
const HISTORY_STORAGE_KEY = "chatbot-history";

// ─── Quick prompt suggestions ────────────────────────────────────────────────
const QUICK_PROMPTS = [
  "How am I spending this month?",
  "Am I within my budget?",
  "Give me savings tips",
];

const WELCOME = {
  role: "assistant",
  content:
    "Hi! I'm **chatbot** ✨\n\nI can see your real account data, transactions, and budget — so my answers are specific to *you*.\n\nWhat would you like to know?",
};

// ─── Markdown-lite renderer ───────────────────────────────────────────────────
function renderContent(text) {
  return text
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.*?)\*/g, "<em>$1</em>")
    .replace(/^#{1,3} (.+)$/gm, "<strong>$1</strong>")
    .replace(/^[-•] (.+)$/gm, "<li>$1</li>")
    .replace(/(<li>[\s\S]*?<\/li>)/g, "<ul class='list-disc pl-4 my-1 space-y-0.5'>$1</ul>")
    .replace(/\n\n/g, "</p><p class='mt-2'>")
    .replace(/\n/g, "<br/>");
}

// ─── Single message bubble ────────────────────────────────────────────────────
function Message({ msg }) {
  const isUser = msg.role === "user";
  return (
    <div className={`group flex gap-3 items-end ${isUser ? "flex-row-reverse" : ""}`}>
      {/* Avatar */}
      <div
        className={`flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-sm font-medium shadow-sm
          ${isUser
            ? "bg-secondary text-muted-foreground border border-border"
            : "bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-sm"
          }`}
      >
        {isUser ? "You" : <Bot size={16} />}
      </div>

      {/* Bubble */}
      <div
        className={`max-w-[90%] px-5 py-4 rounded-2xl text-base sm:text-[1.03rem] leading-relaxed shadow-sm transition-transform duration-200 group-hover:scale-[1.01]
          ${isUser
            ? "bg-gradient-to-br from-zinc-950 to-zinc-800 text-zinc-50 rounded-tr-sm rounded-br-md"
            : msg.isError
              ? "bg-destructive/10 text-destructive border border-destructive/20 rounded-tl-sm rounded-bl-md"
              : "bg-gray-50 dark:bg-zinc-900/80 text-foreground border border-zinc-200 dark:border-zinc-800 rounded-tl-sm rounded-bl-md"
          }`}
        style={{ animation: "finsight-msg-in 240ms ease-out" }}
        dangerouslySetInnerHTML={{ __html: renderContent(msg.content) }}
      />
    </div>
  );
}

// ─── Typing indicator ─────────────────────────────────────────────────────────
function TypingIndicator() {
  return (
    <div className="flex gap-3">
      <div className="flex-shrink-0 w-9 h-9 rounded-full bg-gradient-to-br from-blue-600 to-cyan-500 flex items-center justify-center">
        <Bot size={16} className="text-white" />
      </div>
      <div className="bg-muted border border-border px-4 py-3 rounded-2xl rounded-tl-sm flex items-center gap-1.5">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="w-1.5 h-1.5 rounded-full bg-muted-foreground animate-bounce"
            style={{ animationDelay: `${i * 0.15}s` }}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Main ChatBot component ───────────────────────────────────────────────────
export default function ChatBot() {
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [panelWidth, setPanelWidth] = useState(DEFAULT_PANEL_WIDTH);
  const [isDragging, setIsDragging] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showQuick, setShowQuick] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [memoryContext, setMemoryContext] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const bottomRef = useRef(null);
  const inputRef = useRef(null);
  const previousWidthRef = useRef(DEFAULT_PANEL_WIDTH);

  const clampWidth = (value) => {
    const safeMax = Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, window.innerWidth - 48));
    return Math.min(Math.max(value, MIN_PANEL_WIDTH), safeMax);
  };

  const snapWidth = (value) => {
    const nearest = SNAP_WIDTHS.reduce((best, current) =>
      Math.abs(current - value) < Math.abs(best - value) ? current : best
    );
    return clampWidth(nearest);
  };

  const persistWidth = (width) => {
    localStorage.setItem(WIDTH_STORAGE_KEY, String(Math.round(width)));
  };

  // Scroll to bottom on new messages
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  // Focus input on open
  useEffect(() => {
    if (isOpen) setTimeout(() => inputRef.current?.focus(), 150);
  }, [isOpen]);

  // Initialize width and mobile state
  useEffect(() => {
    const updateViewportState = () => {
      const mobile = window.innerWidth < 640;
      setIsMobile(mobile);
      if (!mobile) {
        setPanelWidth((current) => clampWidth(current));
      }
    };

    const saved = Number(localStorage.getItem(WIDTH_STORAGE_KEY));
    if (Number.isFinite(saved) && saved >= MIN_PANEL_WIDTH && saved <= MAX_PANEL_WIDTH) {
      setPanelWidth(saved);
      setIsExpanded(saved >= MAX_PANEL_WIDTH - 2);
    }

    updateViewportState();
    window.addEventListener("resize", updateViewportState);
    return () => window.removeEventListener("resize", updateViewportState);
  }, []);

  // Restore chat history from local storage on first load
  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) {
        setHistoryLoaded(true);
        return;
      }

      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        setHistoryLoaded(true);
        return;
      }

      const restoredMessages = parsed.filter(
        (item) => item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string"
      );

      setMessages(restoredMessages);
      setShowQuick(restoredMessages.length === 0);
      setHistoryLoaded(true);
    } catch {
      setHistoryLoaded(true);
    }
  }, []);

  // Persist chat history whenever messages change after initial restore
  useEffect(() => {
    if (!historyLoaded) return;
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(messages));
  }, [messages, historyLoaded]);

  // Real-time drag resize handling
  useEffect(() => {
    if (!isDragging) return undefined;

    const onMouseMove = (event) => {
      const rawWidth = window.innerWidth - event.clientX;
      const nextWidth = clampWidth(rawWidth);
      setPanelWidth(nextWidth);
      setIsExpanded(nextWidth >= MAX_PANEL_WIDTH - 2);
    };

    const onMouseUp = () => {
      setIsDragging(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setPanelWidth((current) => {
        const snapped = snapWidth(current);
        persistWidth(snapped);
        setIsExpanded(snapped >= MAX_PANEL_WIDTH - 2);
        return snapped;
      });
    };

    document.body.style.cursor = "ew-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);

    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isDragging]);

  const sendMessage = async (text) => {
    if (!text.trim() || isLoading) return;
    const userMsg = { role: "user", content: text.trim() };
    const updated = [...messages, userMsg];
    setMessages(updated);
    setInput("");
    setShowQuick(false);
    setErrorMessage("");
    setIsLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: updated }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong");
      setMemoryContext(Array.isArray(data.memories) ? data.memories.slice(0, 5) : []);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: data.message },
      ]);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Sorry, I couldn't respond. Please try again.";
      setErrorMessage(message);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: message,
          isError: true,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(input);
    }
  };

  const clearChat = () => {
    setMessages([]);
    setShowQuick(true);
    localStorage.removeItem(HISTORY_STORAGE_KEY);
  };

  const toggleExpand = () => {
    if (isMobile) return;

    if (isExpanded) {
      const restored = clampWidth(previousWidthRef.current || DEFAULT_PANEL_WIDTH);
      setPanelWidth(restored);
      persistWidth(restored);
      setIsExpanded(false);
      return;
    }

    previousWidthRef.current = panelWidth;
    const expanded = clampWidth(MAX_PANEL_WIDTH);
    setPanelWidth(expanded);
    persistWidth(expanded);
    setIsExpanded(true);
  };

  const handleResizeStart = () => {
    if (isMobile) return;
    setIsDragging(true);
  };

  const resetWidth = () => {
    if (isMobile) return;
    const reset = clampWidth(DEFAULT_PANEL_WIDTH);
    setPanelWidth(reset);
    persistWidth(reset);
    setIsExpanded(false);
  };

  const allMessages = [WELCOME, ...messages];

  return (
    <>
      {/* Large side trigger when the panel is closed */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          aria-label="Open chatbot"
          className="fixed right-0 top-1/2 -translate-y-1/2 z-50 h-44 px-4 rounded-l-3xl border border-r-0 border-border bg-background/95 backdrop-blur-xl shadow-2xl flex flex-col items-center justify-center gap-3 text-foreground hover:bg-background hover:pr-5 transition-all duration-200"
        >
          <Sparkles size={20} className="text-blue-500" />
          <span className="text-sm font-semibold tracking-wide [writing-mode:vertical-rl] [text-orientation:mixed]">
            chatbot
          </span>
        </button>
      )}

      {/* Dim overlay when panel is open */}
      <button
        type="button"
        aria-label="Close chatbot"
        onClick={() => setIsOpen(false)}
        className={`fixed inset-0 z-40 bg-black/30 transition-opacity duration-300 ${isOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`}
      />

      {/* Right assistant panel */}
      <div
        className={`
          fixed top-0 right-0 z-50 h-screen
          w-full
          flex flex-col
          border-l border-border
          bg-gradient-to-b from-background/95 via-background/92 to-background/95
          backdrop-blur-xl shadow-2xl sm:rounded-l-2xl overflow-hidden
          ${isDragging ? "transition-none" : "transition-all duration-300 ease-out"}
          ${isOpen
            ? "translate-x-0 opacity-100 pointer-events-auto"
            : "translate-x-full opacity-0 pointer-events-none"
          }
        `}
        style={{ width: isMobile ? "100vw" : `${panelWidth}px` }}
      >
        {!isMobile && (
          <button
            type="button"
            aria-label="Resize panel"
            onMouseDown={handleResizeStart}
            onDoubleClick={resetWidth}
            className="absolute left-0 top-0 h-full w-2 -translate-x-1/2 cursor-ew-resize group z-30"
            title="Drag to resize. Double click to reset."
          >
            <span className="absolute left-1/2 top-1/2 h-20 w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-border/80 group-hover:bg-blue-400/70 transition-colors" />
          </button>
        )}

        {/* Header */}
        <div className="sticky top-0 z-20 flex items-center justify-between px-6 py-5 border-b border-border bg-background/85 backdrop-blur-xl flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-500/90 to-cyan-500/90 flex items-center justify-center shadow-lg shadow-blue-500/20">
              <Sparkles size={16} className="text-white" />
            </div>
            <div>
              <p className="text-lg font-semibold text-foreground leading-tight">chatbot</p>
              <p className="text-sm text-muted-foreground flex items-center gap-1.5 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-green-500 inline-block" />
                Knows your finances
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {messages.length > 0 && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                onClick={clearChat}
                title="Clear chat"
              >
                <RotateCcw size={14} />
              </Button>
            )}

            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground hidden sm:inline-flex"
              onClick={toggleExpand}
              title={isExpanded ? "Minimize panel" : "Expand panel"}
            >
              {isExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              title="Assistant settings"
            >
              <Settings2 size={16} />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              onClick={() => setIsOpen(false)}
              title="Close panel"
            >
              <X size={16} />
            </Button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-6 py-6 sm:px-6 sm:py-7 space-y-6 scroll-smooth">
          {memoryContext.length > 0 && (
            <div className="rounded-2xl border border-border bg-background/85 px-4 py-3 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Memory context</p>
              <ul className="mt-2 space-y-1.5">
                {memoryContext.map((item, index) => (
                  <li key={`${item}-${index}`} className="text-sm text-foreground/90 leading-relaxed">
                    - {item}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {allMessages.map((msg, i) => (
            <Message key={i} msg={msg} />
          ))}

          {/* Quick prompts after welcome */}
          {showQuick && messages.length === 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {QUICK_PROMPTS.map((p) => (
                <button
                  key={p}
                  onClick={() => sendMessage(p)}
                  className="text-sm px-4 py-2.5 rounded-full border border-border bg-background/90 text-foreground/90 hover:bg-blue-50 dark:hover:bg-blue-950/25 hover:border-blue-300 dark:hover:border-blue-700 transition-colors"
                >
                  {p}
                </button>
              ))}
            </div>
          )}

          {isLoading && <TypingIndicator />}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div className="sticky bottom-0 z-20 p-5 sm:p-6 border-t border-border bg-background/90 backdrop-blur-xl flex gap-3 items-end flex-shrink-0">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px";
            }}
            onKeyDown={handleKeyDown}
            placeholder="Ask about your finances..."
            disabled={isLoading}
            rows={1}
            className="flex-1 resize-none bg-background border border-border rounded-2xl px-4 py-3.5 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-400/60 dark:focus:ring-blue-500/40 disabled:opacity-50 leading-relaxed overflow-hidden shadow-sm"
            style={{ minHeight: 48, maxHeight: 120 }}
          />
          <Button
            onClick={() => sendMessage(input)}
            disabled={!input.trim() || isLoading}
            size="icon"
            className="h-12 w-12 rounded-2xl flex-shrink-0 disabled:opacity-40 text-white bg-gradient-to-br from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 shadow-lg shadow-blue-500/25"
            title={errorMessage || "Send message"}
          >
            {isLoading ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Send size={16} />
            )}
          </Button>
        </div>
      </div>
    </>
  );
}
