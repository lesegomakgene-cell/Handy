import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Bot,
  ClipboardList,
  Files,
  MessagesSquare,
  MonitorPlay,
  Quote,
  Square,
} from "lucide-react";
import { broadcast, useStore } from "../store";
import { LANGUAGES, lang, type LangCode } from "../lib/languages";
import { patientLine } from "../lib/export";
import { setActiveConsult } from "../lib/hosted";
import type { Speaker } from "../lib/types";
import Conversation from "./Conversation";
import CaptureBar from "./CaptureBar";
import NotePanel from "./NotePanel";
import AgentPanel from "./AgentPanel";
import DocumentsPanel from "./DocumentsPanel";
import QuickPhrases from "./QuickPhrases";

type Tab = "conversation" | "note" | "phrases" | "assistant" | "documents";

export default function Consult({ id }: { id: string }) {
  // The website counts each consultation once against the doctor's limit.
  useEffect(() => {
    setActiveConsult(id);
    return () => setActiveConsult("");
  }, [id]);
  const { consultations, go, endConsultation, updateConsultation, settings } =
    useStore();
  const c = consultations[id];
  const [tab, setTab] = useState<Tab>("conversation");
  const [interim, setInterim] = useState<{
    speaker: Speaker;
    text: string;
  } | null>(null);
  const [now, setNow] = useState(Date.now());
  const onInterim = useCallback(
    (v: { speaker: Speaker; text: string } | null) => setInterim(v),
    [],
  );

  useEffect(() => {
    if (c?.status !== "active") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [c?.status]);

  useEffect(() => {
    if (c?.status === "active")
      broadcast({
        type: "session",
        patientLang: c.patientLang,
        doctorName: settings.doctorName,
      });
  }, [c?.status, c?.patientLang, settings.doctorName]);

  if (!c) {
    return (
      <div className="p-8">
        <p>This consultation no longer exists.</p>
        <button
          className="btn-outline mt-3"
          onClick={() => go({ name: "home" })}
        >
          Back
        </button>
      </div>
    );
  }

  const secs = Math.floor(((c.endedAt ?? now) - c.createdAt) / 1000);
  const timer = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
  const active = c.status === "active";

  function openPatientScreen() {
    const w = window.open(
      "./?view=patient",
      "dmn-patient",
      "width=1000,height=640",
    );
    if (!w)
      useStore
        .getState()
        .toast("Allow pop-ups to open the patient screen.", "error");
    else
      setTimeout(
        () =>
          broadcast({
            type: "session",
            patientLang: c.patientLang,
            doctorName: settings.doctorName,
          }),
        800,
      );
  }

  const tabs: {
    id: Tab;
    label: string;
    Icon: typeof Quote;
    mobileOnly?: boolean;
  }[] = [
    {
      id: "conversation",
      label: "Conversation",
      Icon: MessagesSquare,
      mobileOnly: true,
    },
    { id: "note", label: "Note", Icon: ClipboardList },
    { id: "phrases", label: "Phrases", Icon: Quote },
    { id: "assistant", label: "Assistant", Icon: Bot },
    {
      id: "documents",
      label: `Documents${c.documents.length ? ` (${c.documents.length})` : ""}`,
      Icon: Files,
    },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-line bg-card px-3 py-2">
        <button
          className="btn-ghost px-2"
          onClick={() => go({ name: "home" })}
          aria-label="Back to consultations"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate text-sm font-semibold" title={patientLine(c)}>
            {patientLine(c)}
          </p>
          <p className="text-xs text-muted">
            {c.reason && `${c.reason} · `}
            {active ? (
              <span className="font-mono text-brand">● {timer}</span>
            ) : (
              `Completed · ${timer}`
            )}
          </p>
        </div>
        <label className="ml-2 flex items-center gap-1.5 text-xs text-muted">
          Patient speaks
          <select
            className="input w-auto py-1 text-sm font-medium text-ink"
            value={c.patientLang}
            disabled={!active}
            onChange={(e) =>
              updateConsultation(
                c.id,
                (x) => void (x.patientLang = e.target.value as LangCode),
              )
            }
            data-testid="consult-language"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <div className="ml-auto flex gap-2">
          {c.channel !== "phone" && (
            <button
              className="btn-outline"
              onClick={openPatientScreen}
              aria-label="Patient screen"
              title="Big captions in the patient's language: share this window in the video call"
            >
              <MonitorPlay size={16} />{" "}
              <span className="hidden md:inline">Patient screen</span>
            </button>
          )}
          {active ? (
            <button
              className="btn-primary"
              onClick={() => void endConsultation(c.id)}
              data-testid="end-consult"
            >
              <Square size={14} /> End & finish note
            </button>
          ) : (
            <button
              className="btn-outline"
              onClick={() =>
                updateConsultation(
                  c.id,
                  (x) => void ((x.status = "active"), (x.endedAt = undefined)),
                )
              }
            >
              Reopen
            </button>
          )}
        </div>
      </div>

      <div className="no-print flex gap-1 overflow-x-auto border-b border-line bg-card px-3 lg:hidden">
        {tabs.map((t) => (
          <TabButton
            key={t.id}
            active={tab === t.id}
            onClick={() => setTab(t.id)}
            Icon={t.Icon}
            label={t.label}
          />
        ))}
      </div>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(380px,0.85fr)]">
        <section
          className={`min-h-0 flex-col border-line lg:flex lg:border-r ${tab === "conversation" ? "flex" : "hidden"}`}
        >
          <div className="min-h-0 flex-1 overflow-auto">
            <Conversation c={c} interim={interim} />
          </div>
          <CaptureBar c={c} onInterim={onInterim} />
        </section>

        <section
          className={`min-h-0 flex-col lg:flex ${tab === "conversation" ? "hidden" : "flex"}`}
        >
          <div className="no-print hidden gap-1 border-b border-line bg-card px-3 lg:flex">
            {tabs
              .filter((t) => !t.mobileOnly)
              .map((t) => (
                <TabButton
                  key={t.id}
                  active={
                    tab === t.id || (tab === "conversation" && t.id === "note")
                  }
                  onClick={() => setTab(t.id)}
                  Icon={t.Icon}
                  label={t.label}
                />
              ))}
          </div>
          <div className="min-h-0 flex-1">
            {(tab === "note" || tab === "conversation") && <NotePanel c={c} />}
            {tab === "phrases" && <QuickPhrases c={c} />}
            {tab === "assistant" && <AgentPanel c={c} />}
            {tab === "documents" && <DocumentsPanel c={c} />}
          </div>
        </section>
      </div>
      <span className="sr-only">
        Patient language: {lang(c.patientLang).name}
      </span>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  Icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  Icon: typeof Quote;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium ${active ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink"}`}
      role="tab"
      aria-selected={active}
    >
      <Icon size={15} /> {label}
    </button>
  );
}
