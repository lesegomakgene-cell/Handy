import { useEffect, useRef, useState } from "react";
import { Bot, Loader2, Send } from "lucide-react";
import { useStore } from "../store";
import type { Consultation } from "../lib/types";

export const QUICK_ASKS = [
  "Check the note for anything missing or unsafe, and fix it.",
  "Write a sick note for the days the patient discussed.",
  "Draft a referral letter for this patient.",
  "Write the prescription as a script I can sign.",
  "Summarise this consultation in three lines for the patient file.",
  "What did the patient say about their medication and allergies?",
];

export default function AgentPanel({ c }: { c: Consultation }) {
  const { askAgent, agentBusy, settings, online } = useStore();
  const [msg, setMsg] = useState("");
  const busy = !!agentBusy[c.id];
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [c.agentChat.length, busy]);

  function send(text: string) {
    if (!text.trim() || busy) return;
    void askAgent(c.id, text.trim());
    setMsg("");
  }

  const ready = online && !!settings.anthropicApiKey;

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-4">
        {c.agentChat.length === 0 && (
          <div className="rounded-xl bg-brand-soft p-4 text-sm">
            <p className="flex items-center gap-2 font-semibold text-brand">
              <Bot size={16} /> Your admin assistant
            </p>
            <p className="mt-1 text-muted">
              It has read this consultation. Ask it to fix the note, write sick
              notes, referral letters and scripts, or translate something for
              the patient. What it writes lands in the Note and Documents tabs.
            </p>
            {!ready && (
              <p className="mt-2 text-ochre">
                {online
                  ? "Add your Anthropic API key in Settings to use it."
                  : "Needs the internet."}
              </p>
            )}
          </div>
        )}
        {c.agentChat.map((m, i) => (
          <div
            key={i}
            className={`flex ${m.role === "user" ? "justify-end" : ""}`}
          >
            <div
              className={`max-w-[90%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap ${m.role === "user" ? "bg-ink text-white" : "card"}`}
            >
              {m.text}
            </div>
          </div>
        ))}
        {busy && (
          <p className="flex items-center gap-2 text-sm text-muted">
            <Loader2 size={14} className="animate-spin" /> Working on it…
          </p>
        )}
        <div ref={end} />
      </div>
      <div className="border-t border-line p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {QUICK_ASKS.map((q) => (
            <button
              key={q}
              className="chip border border-line bg-card px-2.5 py-1 text-xs text-ink hover:border-brand"
              disabled={busy || !ready}
              onClick={() => send(q)}
            >
              {q}
            </button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send(msg);
          }}
        >
          <input
            className="input"
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            placeholder="Ask the assistant…"
            disabled={!ready}
            data-testid="agent-input"
          />
          <button
            className="btn-primary"
            disabled={busy || !msg.trim() || !ready}
            aria-label="Send to assistant"
          >
            <Send size={16} />
          </button>
        </form>
      </div>
    </div>
  );
}
