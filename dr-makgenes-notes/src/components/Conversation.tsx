import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  MessageCircle,
  MessageSquare,
  CloudOff,
  Copy,
  Loader2,
  Pencil,
  RotateCw,
  Trash2,
  Volume2,
} from "lucide-react";
import { useStore } from "../store";
import { lang } from "../lib/languages";
import type { Consultation, TranslationSource, Utterance } from "../lib/types";
import { suggestPhrase } from "../lib/phrasebook";
import { speak } from "../lib/tts";
import { openLink, smsLink, whatsappLink } from "../lib/messaging";

const SOURCE_LABEL: Record<TranslationSource, string> = {
  claude: "AI interpreter",
  google: "Google",
  memory: "Remembered",
  phrasebook: "Phrasebook",
  "same-language": "Same language",
  manual: "Corrected by you",
};

export default function Conversation({
  c,
  interim,
}: {
  c: Consultation;
  interim: { speaker: "doctor" | "patient"; text: string } | null;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [c.utterances.length, interim?.text]);

  if (c.utterances.length === 0 && !interim) {
    return (
      <div className="grid h-full place-items-center p-8 text-center">
        <div className="max-w-md">
          <p className="font-serif text-xl">{lang(c.patientLang).greeting}!</p>
          <p className="mt-2 text-sm text-muted">
            {c.channel === "phone" ? (
              <>
                Put your cellphone on speaker next to this laptop. Tap{" "}
                <b>Patient</b> while they talk and <b>Me</b> while you talk. You
                see their words in English; yours are read aloud in{" "}
                {lang(c.patientLang).name} and can be sent by WhatsApp or SMS.
                The note on the right writes itself as you talk.
              </>
            ) : (
              <>
                Press <b>Doctor</b> or <b>Patient</b> below and speak, or type.
                Each line appears here in both languages: the patient's words in
                English for you, and yours in {lang(c.patientLang).name} for the
                patient. The note on the right writes itself as you talk.
              </>
            )}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 p-4" data-testid="conversation">
      {c.utterances.map((u) => (
        <Line key={u.id} c={c} u={u} />
      ))}
      {interim?.text && (
        <div
          className={`flex ${interim.speaker === "doctor" ? "justify-end" : "justify-start"}`}
        >
          <div className="max-w-[85%] rounded-2xl border border-dashed border-line bg-card/60 px-4 py-2 text-sm text-muted italic">
            {interim.text}…
          </div>
        </div>
      )}
      <div ref={end} />
    </div>
  );
}

function Line({ c, u }: { c: Consultation; u: Utterance }) {
  const {
    retryUtterance,
    editUtterance,
    removeUtterance,
    useTranslation: applyTranslation,
    phrases,
    settings,
    online,
  } = useStore();
  const [editing, setEditing] = useState<"original" | "translation" | null>(
    null,
  );
  const [draft, setDraft] = useState("");
  const doctor = u.speaker === "doctor";
  const time = new Date(u.at).toLocaleTimeString("en-ZA", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const offlineSuggestion =
    doctor && u.status === "awaiting-translation" && !online
      ? suggestPhrase(u.original, u.translationLang, phrases)
      : null;

  function startEdit(which: "original" | "translation") {
    setEditing(which);
    setDraft((which === "original" ? u.original : u.translation) ?? "");
  }
  function saveEdit() {
    if (editing) editUtterance(c.id, u.id, { [editing]: draft });
    setEditing(null);
  }

  return (
    <div
      className={`group flex ${doctor ? "justify-end" : "justify-start"}`}
      data-testid={`line-${u.speaker}`}
    >
      <div
        className={`max-w-[85%] rounded-2xl px-4 py-2.5 shadow-sm ${
          doctor
            ? "rounded-br-md bg-brand text-white"
            : "rounded-bl-md border border-ochre/25 bg-ochre-soft text-ink"
        }`}
      >
        <div
          className={`mb-0.5 flex items-center gap-2 text-[11px] font-semibold tracking-wide uppercase ${doctor ? "text-white/70" : "text-ochre"}`}
        >
          {doctor ? "Doctor" : "Patient"} · {lang(u.lang).name} · {time}
        </div>

        {editing === "original" ? (
          <EditBox
            value={draft}
            onChange={setDraft}
            onSave={saveEdit}
            onCancel={() => setEditing(null)}
          />
        ) : u.status === "awaiting-transcription" ? (
          <p className="flex items-center gap-2 text-sm opacity-80">
            {online || settings.sttEngine === "openai-compatible" ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <CloudOff size={14} />
            )}
            {online
              ? "Transcribing…"
              : "Recorded. Will be transcribed when back online."}
          </p>
        ) : (
          <p className="text-[15px] leading-snug">{u.original}</p>
        )}

        {u.status !== "awaiting-transcription" &&
          u.lang !== u.translationLang && (
            <div
              className={`mt-2 border-t pt-2 ${doctor ? "border-white/20" : "border-ochre/20"}`}
            >
              <div
                className={`text-[11px] font-semibold tracking-wide uppercase ${doctor ? "text-white/70" : "text-muted"}`}
              >
                {lang(u.translationLang).name}
                {u.translationSource && (
                  <span className="ml-1 font-normal normal-case">
                    · {SOURCE_LABEL[u.translationSource]}
                  </span>
                )}
              </div>
              {editing === "translation" ? (
                <EditBox
                  value={draft}
                  onChange={setDraft}
                  onSave={saveEdit}
                  onCancel={() => setEditing(null)}
                />
              ) : u.translation ? (
                <p
                  className={`text-[15px] leading-snug ${doctor ? "" : "font-medium"}`}
                  data-testid="translation"
                >
                  {u.translation}
                </p>
              ) : u.status === "awaiting-translation" ? (
                <p className="flex items-center gap-2 text-sm opacity-80">
                  {online ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <CloudOff size={14} />
                  )}
                  {online
                    ? "Interpreting…"
                    : "Waiting for internet to interpret."}
                </p>
              ) : null}
              {offlineSuggestion && (
                <button
                  className="mt-1.5 w-full rounded-lg bg-white/15 px-2 py-1.5 text-left text-xs hover:bg-white/25"
                  onClick={() =>
                    applyTranslation(
                      c.id,
                      u.id,
                      offlineSuggestion.text,
                      "phrasebook",
                    )
                  }
                >
                  Offline phrase: “{offlineSuggestion.phrase.en}” →{" "}
                  <b>{offlineSuggestion.text}</b>
                  {!offlineSuggestion.verified && " (unchecked)"}. Use it
                </button>
              )}
            </div>
          )}

        {doctor && c.channel === "phone" && u.translation && (
          <SendRow c={c} text={u.translation} />
        )}

        {u.flags && u.flags.length > 0 && (
          <ul
            className={`mt-2 space-y-1 rounded-lg px-2 py-1.5 text-xs ${doctor ? "bg-white/10" : "bg-white/70"}`}
          >
            {u.flags.map((f, i) => (
              <li key={i} className="flex gap-1.5">
                <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                {f}
              </li>
            ))}
          </ul>
        )}

        {u.status === "error" && (
          <p
            className={`mt-2 flex items-start gap-1.5 rounded-lg px-2 py-1.5 text-xs ${doctor ? "bg-white/15" : "bg-danger-soft text-danger"}`}
          >
            <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {u.error}
          </p>
        )}

        <div
          className={`mt-1.5 hidden gap-0.5 group-focus-within:flex group-hover:flex ${doctor ? "justify-end" : ""}`}
        >
          {doctor && u.translation && (
            <IconBtn
              title={`Read aloud in ${lang(u.translationLang).name}`}
              onClick={() =>
                speak(
                  u.translation!,
                  u.translationLang,
                  settings.langOverrides,
                ) ||
                alert(
                  `This device has no ${lang(u.translationLang).name} voice. Show the patient screen or paste the text in the call's chat.`,
                )
              }
            >
              <Volume2 size={13} />
            </IconBtn>
          )}
          {u.translation && (
            <IconBtn
              title="Copy translation (paste into the call's chat)"
              onClick={() => navigator.clipboard.writeText(u.translation!)}
            >
              <Copy size={13} />
            </IconBtn>
          )}
          {u.status !== "awaiting-transcription" && (
            <IconBtn
              title="Correct what was heard"
              onClick={() => startEdit("original")}
            >
              <Pencil size={13} />
            </IconBtn>
          )}
          {u.translation && (
            <IconBtn
              title="Correct the translation (remembered for next time)"
              onClick={() => startEdit("translation")}
            >
              <Check size={13} />
            </IconBtn>
          )}
          {u.status === "error" && (
            <IconBtn
              title="Try again"
              onClick={() => retryUtterance(c.id, u.id)}
            >
              <RotateCw size={13} />
            </IconBtn>
          )}
          <IconBtn
            title="Remove line"
            onClick={() => removeUtterance(c.id, u.id)}
          >
            <Trash2 size={13} />
          </IconBtn>
        </div>
      </div>
    </div>
  );
}

function IconBtn({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      title={title}
      aria-label={title}
      onClick={onClick}
      className="rounded-md p-1.5 hover:bg-black/10"
    >
      {children}
    </button>
  );
}

function EditBox({
  value,
  onChange,
  onSave,
  onCancel,
}: {
  value: string;
  onChange: (v: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="mt-1">
      <textarea
        autoFocus
        className="input min-h-16 text-ink"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSave();
          }
          if (e.key === "Escape") onCancel();
        }}
      />
      <div className="mt-1 flex justify-end gap-1">
        <button className="btn-outline px-2 py-1 text-xs" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="btn-outline px-2 py-1 text-xs font-semibold"
          onClick={onSave}
        >
          Save
        </button>
      </div>
    </div>
  );
}

/** WhatsApp / SMS buttons that send a translated line to the patient's cellphone. */
export function SendRow({
  c,
  text,
  light = false,
}: {
  c: Consultation;
  text: string;
  light?: boolean;
}) {
  const phone = c.patient.phone;
  const wa = whatsappLink(phone, text);
  const sms = smsLink(phone, text);
  const cls = light
    ? "btn-ghost text-xs"
    : "rounded-lg bg-white/15 px-2 py-1 text-xs hover:bg-white/25";
  return (
    <div
      className="mt-2 flex flex-wrap items-center gap-1.5"
      data-testid="send-row"
    >
      <button
        className={`inline-flex items-center gap-1 ${cls}`}
        onClick={() => openLink(wa)}
        data-testid="send-whatsapp"
        data-href={wa}
        title={phone ? `WhatsApp to ${phone}` : "Choose the chat in WhatsApp"}
      >
        <MessageCircle size={13} /> WhatsApp
      </button>
      <button
        className={`inline-flex items-center gap-1 ${cls}`}
        onClick={() => openLink(sms)}
        data-testid="send-sms"
        data-href={sms}
        title={phone ? `SMS to ${phone}` : "Choose the number in Messages"}
      >
        <MessageSquare size={13} /> SMS
      </button>
    </div>
  );
}
