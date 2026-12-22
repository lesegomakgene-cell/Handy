import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { useStore } from "../store";
import { APP_NAME } from "../lib/brand";
import { accountReason, checkAccessCode, HOSTED } from "../lib/hosted";
import { LANGUAGES, type LangCode } from "../lib/languages";

/** First visit on a device: who the doctor is, then straight to work. */
export default function Welcome() {
  const { finishWelcome, settings, hosted } = useStore();
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [doctorName, setDoctorName] = useState("");
  const [practiceName, setPracticeName] = useState("");
  const [hpcsaNumber, setHpcsa] = useState("");
  const [lang, setLang] = useState<LangCode>(settings.defaultPatientLang);
  const [withSample, setWithSample] = useState(true);
  const [busy, setBusy] = useState(false);

  return (
    <div className="grid h-full place-items-center overflow-auto p-4">
      <form
        className="card w-full max-w-md p-6 shadow-sm sm:p-8"
        data-testid="welcome"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setCodeError("");
          if (hosted.accounts && code.trim()) {
            const status = await checkAccessCode(code);
            if (!status.ok) {
              setCodeError(accountReason(status));
              setBusy(false);
              return;
            }
          }
          await finishWelcome(
            {
              accessCode: hosted.accounts ? code.trim() : "",
              doctorName: doctorName.trim(),
              practiceName: practiceName.trim(),
              hpcsaNumber: hpcsaNumber.trim(),
              defaultPatientLang: lang,
            },
            withSample,
          );
        }}
      >
        <img src="./icon.svg" alt="" className="mb-4 h-12 w-12" />
        <h1 className="font-serif text-2xl font-semibold text-brand">
          Welcome to {APP_NAME}
        </h1>
        <p className="mt-1 mb-6 text-sm text-muted">
          Interpreting in South Africa's 11 official languages and clinical
          notes for telehealth. Everything you enter stays on this device.
        </p>

        <label className="label" htmlFor="w-name">
          Your name as you sign
        </label>
        <input
          id="w-name"
          className="input mb-3"
          placeholder="e.g. Dr N. Dlamini"
          autoComplete="name"
          value={doctorName}
          onChange={(e) => setDoctorName(e.target.value)}
          required
        />
        {hosted.accounts && (
          <>
            <label className="label" htmlFor="w-code">
              Access code from your practice
            </label>
            <input
              id="w-code"
              className="input mb-1 font-mono uppercase"
              placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
              autoComplete="off"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={!!codeError}
              aria-describedby="w-code-help"
            />
            <p
              id="w-code-help"
              className={`mb-3 text-xs ${codeError ? "text-red-700" : "text-muted"}`}
              role={codeError ? "alert" : undefined}
            >
              {codeError ||
                "It turns on the AI interpreter, notes and voices. Without one you can still use the phrasebook, typing and offline notes."}
            </p>
          </>
        )}
        <label className="label" htmlFor="w-practice">
          Practice name (optional)
        </label>
        <input
          id="w-practice"
          className="input mb-3"
          value={practiceName}
          onChange={(e) => setPracticeName(e.target.value)}
        />
        <label className="label" htmlFor="w-hpcsa">
          HPCSA number (optional)
        </label>
        <input
          id="w-hpcsa"
          className="input mb-3"
          value={hpcsaNumber}
          onChange={(e) => setHpcsa(e.target.value)}
        />
        <label className="label" htmlFor="w-lang">
          Your patients usually speak
        </label>
        <select
          id="w-lang"
          className="input mb-4"
          value={lang}
          onChange={(e) => setLang(e.target.value as LangCode)}
        >
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>

        <label className="mb-6 flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={withSample}
            onChange={(e) => setWithSample(e.target.checked)}
          />
          <span>
            Add an example consultation to look around
            <span className="block text-xs text-muted">
              A short isiZulu phone consultation with its note. Delete it any
              time.
            </span>
          </span>
        </label>

        <button className="btn-primary w-full" disabled={busy}>
          Start <ArrowRight size={16} />
        </button>
        <p className="mt-4 text-xs text-muted">
          {hosted.accounts
            ? "Patients and notes stay on this device. The access code only lets the practice count your consultations."
            : settings.anthropicApiKey === HOSTED
              ? "The AI interpreter and notes are ready: there is nothing else to set up."
              : "You can add the AI and voice keys afterwards in Settings. Without them you still get the phrasebook, typing and offline notes."}
        </p>
      </form>
    </div>
  );
}
