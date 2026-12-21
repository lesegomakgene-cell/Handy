import { useEffect, useState } from "react";
import { Copy, FilePlus2, FileText, Printer, Trash2 } from "lucide-react";
import { useStore } from "../store";
import type { Consultation, DocumentKind, Settings } from "../lib/types";
import { newId, signName } from "../lib/types";
import { documentToText, printText } from "../lib/export";

const KIND_LABEL: Record<DocumentKind, string> = {
  referral: "Referral letter",
  "sick-note": "Sick note",
  prescription: "Prescription",
  "patient-letter": "Letter to patient",
  other: "Document",
};

const ASK: Record<Exclude<DocumentKind, "other">, string> = {
  "sick-note":
    "Write a sick note (medical certificate) for this patient, using the dates discussed. If no dates were discussed, use today and leave the end date as [end date].",
  referral:
    "Draft a referral letter for this patient with the relevant history, findings, medication and the reason for referral. Address it to [specialist / facility] if no destination was discussed.",
  prescription:
    "Write the prescription from the plan as a script I can sign: generic name, strength, dose, frequency, duration and quantity for each item.",
  "patient-letter":
    "Write a short letter to the patient in plain English summarising what we found and what to do, then translate it for the patient, and save both in one document.",
};

function blankTemplate(kind: DocumentKind, s: Settings): string {
  const sign = `\n\n${signName(s)}${s.practiceNumber ? `\nPractice no. ${s.practiceNumber}` : ""}${s.hpcsaNumber ? `\nHPCSA ${s.hpcsaNumber}` : ""}`;
  if (kind === "sick-note")
    return `MEDICAL CERTIFICATE\n\nI, ${signName(s)}, certify that I consulted [patient name] (ID [ID number]) on [date] by telehealth.\n\nIn my opinion the patient is unfit for work from [start date] to [end date] inclusive.${sign}`;
  return sign.trim();
}

export default function DocumentsPanel({ c }: { c: Consultation }) {
  const { settings, askAgent, agentBusy, updateConsultation, online, toast } =
    useStore();
  const [openId, setOpenId] = useState<string | null>(
    c.documents.at(-1)?.id ?? null,
  );
  // Open a document as soon as the assistant saves it.
  const latest = c.documents.at(-1)?.id ?? null;
  useEffect(() => {
    if (latest) setOpenId(latest);
  }, [latest]);
  const open = c.documents.find((d) => d.id === openId) ?? null;
  const aiReady = online && !!settings.anthropicApiKey;

  function create(kind: Exclude<DocumentKind, "other">) {
    if (aiReady) {
      void askAgent(c.id, ASK[kind]);
      toast(`The assistant is writing the ${KIND_LABEL[kind].toLowerCase()}…`);
      return;
    }
    const doc = {
      id: newId(),
      kind,
      title: KIND_LABEL[kind],
      body: blankTemplate(kind, settings),
      createdAt: Date.now(),
    };
    updateConsultation(c.id, (x) => x.documents.push(doc));
    setOpenId(doc.id);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="no-print flex flex-wrap gap-2 border-b border-line p-3">
        {(Object.keys(ASK) as (keyof typeof ASK)[]).map((k) => (
          <button
            key={k}
            className="btn-outline text-xs"
            disabled={!!agentBusy[c.id]}
            onClick={() => create(k)}
          >
            <FilePlus2 size={14} /> {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      {!aiReady && (
        <p className="px-4 pt-3 text-xs text-muted">
          Offline: you get a template to fill in. Online, the assistant writes
          it from the consultation.
        </p>
      )}
      <div className="grid min-h-0 flex-1 grid-rows-[auto_1fr]">
        <ul className="flex gap-1.5 overflow-x-auto p-3">
          {c.documents.length === 0 && (
            <li className="text-sm text-muted">No documents yet.</li>
          )}
          {c.documents.map((d) => (
            <li key={d.id}>
              <button
                onClick={() => setOpenId(d.id)}
                className={`chip border px-2.5 py-1 text-xs ${d.id === openId ? "border-brand bg-brand-soft text-brand" : "border-line bg-card text-ink"}`}
              >
                <FileText size={12} /> {d.title}
              </button>
            </li>
          ))}
        </ul>
        {open && (
          <div className="flex min-h-0 flex-col gap-2 px-4 pb-4">
            <input
              className="input font-semibold"
              value={open.title}
              onChange={(e) =>
                updateConsultation(
                  c.id,
                  (x) =>
                    void (x.documents.find((d) => d.id === open.id)!.title =
                      e.target.value),
                )
              }
            />
            <textarea
              className="input min-h-0 flex-1 resize-none font-serif text-[15px] leading-relaxed"
              value={open.body}
              onChange={(e) =>
                updateConsultation(
                  c.id,
                  (x) =>
                    void (x.documents.find((d) => d.id === open.id)!.body =
                      e.target.value),
                )
              }
            />
            <p className="text-xs text-muted">
              Placeholders like [patient name] and [ID number] are filled from
              this device when you print or copy.
            </p>
            <div className="flex gap-2">
              <button
                className="btn-primary"
                onClick={() =>
                  printText(
                    open.title,
                    documentToText(open, c, settings),
                    settings,
                  ) || toast("Allow pop-ups to print.", "error")
                }
              >
                <Printer size={15} /> Print / PDF
              </button>
              <button
                className="btn-outline"
                onClick={() =>
                  navigator.clipboard
                    .writeText(documentToText(open, c, settings))
                    .then(() => toast("Copied."))
                }
              >
                <Copy size={15} /> Copy
              </button>
              <button
                className="btn-ghost ml-auto text-danger"
                onClick={() => {
                  if (!confirm(`Delete “${open.title}”?`)) return;
                  updateConsultation(
                    c.id,
                    (x) =>
                      void (x.documents = x.documents.filter(
                        (d) => d.id !== open.id,
                      )),
                  );
                  setOpenId(null);
                }}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
