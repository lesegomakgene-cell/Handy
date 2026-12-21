import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Copy,
  Download,
  Loader2,
  MonitorUp,
  Plus,
  Printer,
  Sparkles,
  X,
} from "lucide-react";
import { broadcast, useStore } from "../store";
import { buildOfflineNote } from "../lib/localNotes";
import { lang } from "../lib/languages";
import type { ClinicalNote, Consultation } from "../lib/types";
import { download, fullRecord, noteToText, printText } from "../lib/export";
import { searchIcd10 } from "../lib/icd10";
import { SendRow } from "./Conversation";

type TextField =
  | "chiefComplaint"
  | "historyOfPresentingIllness"
  | "pastHistory"
  | "socialHistory"
  | "examination"
  | "assessment"
  | "plan"
  | "followUp"
  | "patientInstructionsEn"
  | "patientInstructionsTranslated";
type ListField =
  | "pertinentNegatives"
  | "medications"
  | "allergies"
  | "vitals"
  | "differentials"
  | "prescriptions"
  | "investigations"
  | "referrals";

export default function NotePanel({ c }: { c: Consultation }) {
  const { settings, online, notesInFlight, generateNote, setNote, toast } =
    useStore();
  const live = !c.note || (c.note.generatedBy === "offline" && !c.note.edited);
  const draft = useMemo(() => buildOfflineNote(c), [c]);
  const note: ClinicalNote = live ? draft.note : c.note!;
  const busy = !!notesInFlight[c.id];
  const patientLang = lang(c.patientLang).name;

  function update<K extends keyof ClinicalNote>(
    field: K,
    value: ClinicalNote[K],
  ) {
    setNote(c.id, { ...note, [field]: value }, true);
  }

  const text = (field: TextField, label: string, rows = 2) => (
    <Field label={label}>
      <textarea
        className="input resize-y leading-snug"
        rows={rows}
        value={note[field]}
        onChange={(e) => update(field, e.target.value)}
        placeholder="—"
      />
    </Field>
  );
  const list = (field: ListField, label: string) => (
    <Field label={label}>
      <textarea
        className="input resize-y leading-snug"
        rows={Math.max(1, note[field].length)}
        value={note[field].join("\n")}
        onChange={(e) => update(field, e.target.value.split("\n"))}
        onBlur={(e) =>
          update(
            field,
            e.target.value
              .split("\n")
              .map((l) => l.trim())
              .filter(Boolean),
          )
        }
        placeholder="One per line"
      />
    </Field>
  );

  const canAi = online && !!settings.anthropicApiKey;

  return (
    <div className="flex h-full flex-col">
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-line p-3">
        <button
          className="btn-primary"
          disabled={busy || !canAi}
          onClick={() => void generateNote(c.id, { force: true })}
          data-testid="ai-note"
          title={
            canAi
              ? ""
              : online
                ? "Add an Anthropic key in Settings"
                : "Needs the internet"
          }
        >
          {busy ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <Sparkles size={16} />
          )}
          {c.note?.generatedBy === "ai"
            ? "Rewrite with AI"
            : "Write note with AI"}
        </button>
        <button
          className="btn-outline"
          onClick={() =>
            navigator.clipboard
              .writeText(noteToText(c, note, settings))
              .then(() =>
                toast("Note copied. Paste it into your practice system."),
              )
          }
        >
          <Copy size={15} /> Copy
        </button>
        <button
          className="btn-outline"
          onClick={() =>
            printText(
              "Clinical note",
              noteToText(c, note, settings),
              settings,
            ) || toast("Allow pop-ups to print.", "error")
          }
        >
          <Printer size={15} /> Print / PDF
        </button>
        <button
          className="btn-ghost"
          title="Download the full record: note, documents and transcript"
          onClick={() =>
            download(
              `consultation-${new Date(c.createdAt).toISOString().slice(0, 10)}-${(c.patient.name || "patient").replace(/\W+/g, "-")}.txt`,
              fullRecord(c, settings),
            )
          }
        >
          <Download size={15} />
        </button>
      </div>

      <div
        className="min-h-0 flex-1 space-y-3 overflow-auto p-4"
        data-testid="note"
      >
        <p className="text-xs text-muted">
          {busy
            ? "The AI is writing the note…"
            : live
              ? `${c.status === "completed" ? "Draft from the conversation" : `Live draft: updates as you talk${online ? "" : " (offline engine)"}`}. ${draft.untranslatedPatientLines ? `${draft.untranslatedPatientLines} patient line(s) wait for translation. ` : ""}Edit any field to keep it.`
              : note.generatedBy === "ai"
                ? `Written by AI at ${new Date(note.generatedAt).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit" })}${note.edited ? ", edited by you" : ""}. Review before signing.`
                : "Edited by you."}
        </p>

        {note.redFlags.length > 0 && (
          <div className="rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger">
            <p className="mb-1 flex items-center gap-1.5 font-semibold">
              <AlertTriangle size={15} /> Red flags
            </p>
            <ul className="list-disc pl-5">
              {note.redFlags.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </div>
        )}

        <Group title="Subjective">
          {text("chiefComplaint", "Presenting complaint", 1)}
          {text(
            "historyOfPresentingIllness",
            "History of presenting illness",
            4,
          )}
          {list("pertinentNegatives", "Pertinent negatives")}
          {text("pastHistory", "Past history")}
          {list("medications", "Current medication")}
          {list("allergies", "Allergies")}
          {text("socialHistory", "Social history", 1)}
        </Group>
        <Group title="Objective">
          {list("vitals", "Vitals (reported / observed)")}
          {text("examination", "Examination (telehealth)")}
        </Group>
        <Group title="Assessment">
          {text("assessment", "Assessment")}
          {list("differentials", "Differentials")}
          <Icd10Editor
            codes={note.icd10}
            onChange={(codes) => update("icd10", codes)}
          />
        </Group>
        <Group title="Plan">
          {text("plan", "Plan", 3)}
          {list("prescriptions", "Prescriptions")}
          {list("investigations", "Investigations")}
          {list("referrals", "Referrals")}
          {text("followUp", "Follow-up", 1)}
        </Group>
        <Group title="For the patient">
          {text("patientInstructionsEn", "Instructions (English)", 3)}
          {c.patientLang !== "en" &&
            text(
              "patientInstructionsTranslated",
              `Instructions (${patientLang})`,
              3,
            )}
          <div className="no-print flex flex-wrap gap-2">
            {c.channel !== "phone" && (
              <button
                className="btn-outline text-xs"
                disabled={
                  !note.patientInstructionsTranslated &&
                  !note.patientInstructionsEn
                }
                onClick={() => {
                  const t =
                    c.patientLang === "en"
                      ? note.patientInstructionsEn
                      : note.patientInstructionsTranslated ||
                        note.patientInstructionsEn;
                  broadcast({
                    type: "caption",
                    speaker: "doctor",
                    text: t,
                    original: note.patientInstructionsEn,
                    lang: c.patientLang,
                    at: Date.now(),
                  });
                  toast("Sent to the patient screen.");
                }}
              >
                <MonitorUp size={14} /> Show on patient screen
              </button>
            )}
            <button
              className="btn-outline text-xs"
              onClick={() =>
                navigator.clipboard
                  .writeText(
                    [
                      note.patientInstructionsTranslated,
                      note.patientInstructionsEn,
                    ]
                      .filter(Boolean)
                      .join("\n\n"),
                  )
                  .then(() =>
                    toast("Copied: paste into the call chat, SMS or WhatsApp."),
                  )
              }
            >
              <Copy size={14} /> Copy for the patient
            </button>
          </div>
          {c.channel === "phone" &&
            (note.patientInstructionsTranslated ||
              note.patientInstructionsEn) && (
              <div className="no-print">
                <SendRow
                  c={c}
                  light
                  text={[
                    note.patientInstructionsTranslated,
                    note.patientInstructionsEn,
                  ]
                    .filter(Boolean)
                    .join("\n\n")}
                />
              </div>
            )}
        </Group>
      </div>
    </div>
  );
}

function Group({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card space-y-2.5 p-3">
      <h3 className="font-serif text-base font-semibold text-brand">{title}</h3>
      {children}
    </section>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

function Icd10Editor({
  codes,
  onChange,
}: {
  codes: ClinicalNote["icd10"];
  onChange: (codes: ClinicalNote["icd10"]) => void;
}) {
  const [q, setQ] = useState("");
  const results = useMemo(
    () => searchIcd10(q).filter((r) => !codes.some((c) => c.code === r.code)),
    [q, codes],
  );
  return (
    <div>
      <span className="label">ICD-10</span>
      <div className="flex flex-wrap gap-1.5">
        {codes.length === 0 && (
          <span className="text-sm text-muted">None yet</span>
        )}
        {codes.map((c) => (
          <span
            key={c.code}
            className="chip bg-brand-soft py-1 text-[12px] text-brand"
            title={c.description}
          >
            <b>{c.code}</b> {c.description}
            <button
              onClick={() => onChange(codes.filter((x) => x.code !== c.code))}
              aria-label={`Remove ${c.code}`}
              className="no-print"
            >
              <X size={12} />
            </button>
          </span>
        ))}
      </div>
      <div className="no-print relative mt-2">
        <input
          className="input"
          placeholder="Add a code: search e.g. “hypertension” or “J06”"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {results.length > 0 && (
          <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-line bg-card shadow-lg">
            {results.map((r) => (
              <li key={r.code}>
                <button
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-brand-soft"
                  onClick={() => {
                    onChange([
                      ...codes,
                      { code: r.code, description: r.description },
                    ]);
                    setQ("");
                  }}
                >
                  <Plus size={12} /> <b>{r.code}</b> {r.description}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
