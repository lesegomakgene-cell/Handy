import { useMemo, useState } from "react";
import {
  CloudOff,
  FileText,
  Play,
  Search,
  Smartphone,
  Trash2,
  TriangleAlert,
  Video,
} from "lucide-react";
import { useStore } from "../store";
import { LANGUAGES, lang, type LangCode } from "../lib/languages";
import type { Channel, Patient } from "../lib/types";
import { patientLine } from "../lib/export";

const EMPTY_PATIENT: Patient = {
  name: "",
  idNumber: "",
  folderNumber: "",
  age: "",
  sex: "",
};

/** Age and sex from a South African ID number (YYMMDD SSSS C A Z). */
export function fromSaId(id: string): Pick<Patient, "age" | "sex"> | null {
  if (!/^\d{13}$/.test(id)) return null;
  const yy = Number(id.slice(0, 2));
  const mm = Number(id.slice(2, 4));
  const dd = Number(id.slice(4, 6));
  const now = new Date();
  const year = yy + (yy > now.getFullYear() % 100 ? 1900 : 2000);
  const born = new Date(year, mm - 1, dd);
  if (born.getMonth() !== mm - 1) return null;
  let age = now.getFullYear() - year;
  if (now < new Date(now.getFullYear(), mm - 1, dd)) age--;
  return {
    age: String(age),
    sex: Number(id.slice(6, 10)) >= 5000 ? "male" : "female",
  };
}

export default function Home() {
  const {
    settings,
    consultations,
    startConsultation,
    go,
    deleteConsultation,
    online,
  } = useStore();
  const [patient, setPatient] = useState<Patient>(EMPTY_PATIENT);
  const [patientLang, setPatientLang] = useState<LangCode>(
    settings.defaultPatientLang,
  );
  const [reason, setReason] = useState("");
  const [channel, setChannel] = useState<Channel>(settings.defaultChannel);
  const [query, setQuery] = useState("");

  const list = useMemo(() => {
    const q = query.toLowerCase();
    return Object.values(consultations)
      .filter(
        (c) =>
          !q ||
          patientLine(c).toLowerCase().includes(q) ||
          (c.note?.chiefComplaint ?? c.reason).toLowerCase().includes(q),
      )
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [consultations, query]);

  const pending = Object.values(consultations).reduce(
    (n, c) =>
      n +
      c.utterances.filter(
        (u) =>
          u.status === "awaiting-transcription" ||
          u.status === "awaiting-translation",
      ).length,
    0,
  );

  function setId(idNumber: string) {
    const derived = fromSaId(idNumber.trim());
    setPatient((p) => ({ ...p, idNumber, ...(derived ?? {}) }));
  }

  return (
    <div className="mx-auto grid h-full max-w-6xl gap-6 overflow-auto p-4 md:grid-cols-[1.1fr_1fr] md:p-8">
      <section>
        {!settings.anthropicApiKey && (
          <div className="mb-4 flex gap-3 rounded-xl border border-ochre/30 bg-ochre-soft p-4 text-sm">
            <TriangleAlert className="mt-0.5 shrink-0 text-ochre" size={18} />
            <div>
              <p className="font-medium">Finish setting up the AI</p>
              <p className="mt-0.5 text-muted">
                Add your Anthropic API key so the app can interpret between
                languages and write your notes. Without it you still get the
                phrasebook, typing and offline notes.
              </p>
              <button
                className="mt-2 text-sm font-medium text-brand underline"
                onClick={() => go({ name: "settings" })}
              >
                Open Settings
              </button>
            </div>
          </div>
        )}

        <form
          className="card p-5 shadow-sm"
          onSubmit={(e) => {
            e.preventDefault();
            startConsultation(patient, patientLang, reason.trim(), channel);
          }}
        >
          <h1 className="font-serif text-2xl font-semibold">
            New consultation
          </h1>
          <p className="mb-5 text-sm text-muted">
            The patient's name and ID stay on this device. The AI only ever sees
            the conversation.
          </p>

          <span className="label">How are you consulting?</span>
          <div
            className="mb-5 grid grid-cols-2 gap-2"
            role="radiogroup"
            aria-label="How are you consulting"
          >
            {(
              [
                ["phone", "Phone call", "Cellphone on speaker"],
                ["video", "Video call", "Teams, Zoom, WhatsApp video…"],
              ] as const
            ).map(([value, title, hint]) => (
              <button
                type="button"
                role="radio"
                aria-checked={channel === value}
                key={value}
                onClick={() => setChannel(value)}
                className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition ${
                  channel === value
                    ? "border-brand bg-brand-soft ring-2 ring-brand/20"
                    : "border-line bg-card hover:border-brand/40"
                }`}
              >
                {value === "phone" ? (
                  <Smartphone size={18} className="text-brand" />
                ) : (
                  <Video size={18} className="text-brand" />
                )}
                <span>
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-[11px] text-muted">{hint}</span>
                </span>
              </button>
            ))}
          </div>

          <span className="label">Patient speaks</span>
          <div
            className="mb-5 grid grid-cols-3 gap-2 sm:grid-cols-4"
            role="radiogroup"
            aria-label="Patient's language"
          >
            {LANGUAGES.map((l) => (
              <button
                type="button"
                role="radio"
                aria-checked={patientLang === l.code}
                key={l.code}
                onClick={() => setPatientLang(l.code)}
                className={`rounded-lg border px-2 py-2 text-left transition ${
                  patientLang === l.code
                    ? "border-brand bg-brand-soft ring-2 ring-brand/20"
                    : "border-line bg-card hover:border-brand/40"
                }`}
              >
                <span className="block text-sm font-semibold">{l.name}</span>
                <span className="block text-[11px] text-muted">
                  {l.greeting}
                </span>
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="p-name">
                Patient name
              </label>
              <input
                id="p-name"
                className="input"
                value={patient.name}
                onChange={(e) =>
                  setPatient({ ...patient, name: e.target.value })
                }
                placeholder="Optional"
              />
            </div>
            <div>
              <label className="label" htmlFor="p-id">
                SA ID number
              </label>
              <input
                id="p-id"
                className="input"
                inputMode="numeric"
                value={patient.idNumber}
                onChange={(e) => setId(e.target.value)}
                placeholder="Fills age and sex"
              />
            </div>
            <div>
              <label className="label" htmlFor="p-folder">
                Folder / file no.
              </label>
              <input
                id="p-folder"
                className="input"
                value={patient.folderNumber}
                onChange={(e) =>
                  setPatient({ ...patient, folderNumber: e.target.value })
                }
              />
            </div>
            <div>
              <label className="label" htmlFor="p-age">
                Age
              </label>
              <input
                id="p-age"
                className="input"
                inputMode="numeric"
                value={patient.age}
                onChange={(e) =>
                  setPatient({ ...patient, age: e.target.value })
                }
              />
            </div>
            <div>
              <label className="label" htmlFor="p-sex">
                Sex
              </label>
              <select
                id="p-sex"
                className="input"
                value={patient.sex}
                onChange={(e) =>
                  setPatient({
                    ...patient,
                    sex: e.target.value as Patient["sex"],
                  })
                }
              >
                <option value="">—</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="p-phone">
                Patient's cellphone
              </label>
              <input
                id="p-phone"
                className="input"
                type="tel"
                inputMode="tel"
                value={patient.phone ?? ""}
                onChange={(e) =>
                  setPatient({ ...patient, phone: e.target.value })
                }
                placeholder="For sending translations by WhatsApp or SMS"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="p-reason">
                Reason for booking
              </label>
              <input
                id="p-reason"
                className="input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. cough, repeat script, sick note"
              />
            </div>
          </div>

          <button
            className="btn-primary mt-5 w-full py-3 text-base"
            data-testid="start-consult"
          >
            <Play size={18} /> Start consultation in {lang(patientLang).name}
          </button>
        </form>
      </section>

      <section className="min-h-0">
        <div className="mb-3 flex items-center gap-2">
          <h2 className="font-serif text-xl font-semibold">Consultations</h2>
          {pending > 0 && (
            <span
              className="chip bg-ochre-soft text-ochre"
              title="Lines recorded or typed offline, waiting to be transcribed or translated"
            >
              <CloudOff size={12} /> {pending} waiting
              {online ? ", syncing" : " for internet"}
            </span>
          )}
        </div>
        <div className="relative mb-3">
          <Search size={16} className="absolute top-2.5 left-3 text-muted" />
          <input
            className="input pl-9"
            placeholder="Search by patient, ID or complaint"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <ul className="space-y-2">
          {list.length === 0 && (
            <li className="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">
              No consultations yet.
            </li>
          )}
          {list.map((c) => (
            <li
              key={c.id}
              className="card group flex items-center gap-3 p-3 hover:border-brand/40"
            >
              <button
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
                onClick={() => go({ name: "consult", id: c.id })}
              >
                <FileText size={20} className="shrink-0 text-brand" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">
                    {patientLine(c)}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {new Date(c.createdAt).toLocaleString("en-ZA", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}{" "}
                    · {lang(c.patientLang).name} ·{" "}
                    {c.note?.chiefComplaint ||
                      c.reason ||
                      `${c.utterances.length} lines`}
                  </span>
                </span>
                <span
                  className={`chip ${c.status === "active" ? "bg-brand-soft text-brand" : "bg-black/5 text-muted"}`}
                >
                  {c.status === "active" ? "In progress" : "Done"}
                </span>
              </button>
              <button
                className="btn-ghost opacity-0 group-hover:opacity-100 focus:opacity-100"
                title="Delete consultation"
                onClick={() =>
                  confirm(
                    "Delete this consultation and its notes from this device?",
                  ) && deleteConsultation(c.id)
                }
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
