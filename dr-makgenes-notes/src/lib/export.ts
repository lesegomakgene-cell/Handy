import { lang } from "./languages";
import { APP_NAME } from "./brand";
import type {
  ClinicalNote,
  Consultation,
  ConsultDocument,
  Settings,
} from "./types";
import { transcriptFor } from "./ai";
import { signName } from "./types";

function list(items: string[]): string {
  return items.length
    ? items.map((i) => `- ${i}`).join("\n")
    : "- None recorded";
}

function section(title: string, body: string): string {
  return body.trim() ? `${title}\n${body.trim()}\n` : "";
}

export function patientLine(c: Consultation): string {
  const p = c.patient;
  return [
    p.name || "Unnamed patient",
    p.age && `${p.age}y`,
    p.sex,
    p.idNumber && `ID ${p.idNumber}`,
    p.folderNumber && `Folder ${p.folderNumber}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The AI never sees identifiers; documents carry placeholders the app fills here, on the device. */
export function fillPlaceholders(
  text: string,
  c: Consultation,
  s: Settings,
): string {
  return text
    .replace(/\[patient(?:'s)? name\]/gi, c.patient.name || "[patient name]")
    .replace(
      /\[(?:patient(?:'s)? )?id(?: number)?\]/gi,
      c.patient.idNumber || "[ID number]",
    )
    .replace(
      /\[folder(?: number)?\]/gi,
      c.patient.folderNumber || "[folder number]",
    )
    .replace(/\[doctor(?:'s)?(?: name)?\]/gi, s.doctorName || "[doctor]")
    .replace(/\[practice number\]/gi, s.practiceNumber || "[practice number]")
    .replace(/\[hpcsa(?: number)?\]/gi, s.hpcsaNumber || "[HPCSA number]")
    .replace(/\[date\]/gi, new Date().toLocaleDateString("en-ZA"));
}

export function noteToText(
  c: Consultation,
  note: ClinicalNote,
  s: Settings,
): string {
  const when = new Date(c.createdAt).toLocaleString("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const codes = note.icd10.map((x) => `${x.code} ${x.description}`);
  return [
    `CLINICAL NOTE (telehealth consultation)`,
    `${patientLine(c)}`,
    `Date: ${when} · Language: ${lang(c.patientLang).name}${c.patientLang !== "en" ? ` (interpreted by ${APP_NAME})` : ""}`,
    `Doctor: ${signName(s)}${s.practiceNumber ? ` · Pr. no. ${s.practiceNumber}` : ""}${s.hpcsaNumber ? ` · HPCSA ${s.hpcsaNumber}` : ""}`,
    "",
    section("S: Presenting complaint", note.chiefComplaint),
    section("History of presenting illness", note.historyOfPresentingIllness),
    note.pertinentNegatives.length
      ? section("Pertinent negatives", list(note.pertinentNegatives))
      : "",
    section("Past history", note.pastHistory),
    section("Current medication", list(note.medications)),
    section("Allergies", list(note.allergies)),
    section("Social history", note.socialHistory),
    section(
      "O: Vitals (reported/observed)",
      note.vitals.length ? list(note.vitals) : "",
    ),
    section("Examination", note.examination),
    section("A: Assessment", note.assessment),
    note.differentials.length
      ? section("Differentials", list(note.differentials))
      : "",
    codes.length ? section("ICD-10", list(codes)) : "",
    note.redFlags.length ? section("Red flags", list(note.redFlags)) : "",
    section("P: Plan", note.plan),
    note.prescriptions.length
      ? section("Prescriptions", list(note.prescriptions))
      : "",
    note.investigations.length
      ? section("Investigations", list(note.investigations))
      : "",
    note.referrals.length ? section("Referrals", list(note.referrals)) : "",
    section("Follow-up", note.followUp),
    section("Patient instructions (English)", note.patientInstructionsEn),
    c.patientLang !== "en"
      ? section(
          `Patient instructions (${lang(c.patientLang).name})`,
          note.patientInstructionsTranslated,
        )
      : "",
  ]
    .filter((x) => x !== "")
    .join("\n");
}

export function documentToText(
  doc: ConsultDocument,
  c: Consultation,
  s: Settings,
): string {
  return fillPlaceholders(doc.body, c, s);
}

export function fullRecord(c: Consultation, s: Settings): string {
  const parts = [
    c.note ? noteToText(c, c.note, s) : `No note yet.\n${patientLine(c)}`,
  ];
  for (const d of c.documents)
    parts.push(`\n---\n${d.title.toUpperCase()}\n\n${documentToText(d, c, s)}`);
  parts.push(`\n---\nTRANSCRIPT\n\n${transcriptFor(c)}`);
  return parts.join("\n");
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!,
  );
}

/** Opens the browser's print dialog for a document; "Save as PDF" makes a PDF. */
export function printText(title: string, text: string, s: Settings) {
  const w = window.open("", "_blank", "width=820,height=1000");
  if (!w) return false;
  const header = [
    s.practiceName,
    s.doctorName,
    s.practiceNumber && `Practice no. ${s.practiceNumber}`,
  ]
    .filter(Boolean)
    .join(" · ");
  w.document
    .write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{font:14px/1.55 Georgia,"Times New Roman",serif;color:#111;max-width:720px;margin:40px auto;padding:0 24px}
header{border-bottom:2px solid #0f5c4d;padding-bottom:8px;margin-bottom:24px;font:600 13px system-ui,sans-serif;color:#0f5c4d}
pre{white-space:pre-wrap;font:inherit}footer{margin-top:48px;font:12px system-ui,sans-serif;color:#666}</style></head>
<body><header>${escapeHtml(header || APP_NAME)}</header><pre>${escapeHtml(text)}</pre>
<footer>Signature: ______________________ &nbsp; Date: ${new Date().toLocaleDateString("en-ZA")}</footer></body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 250);
  return true;
}

export function download(filename: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
