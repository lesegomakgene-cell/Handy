import { useState } from "react";
import { Download, KeyRound, ShieldCheck, Trash2, Upload } from "lucide-react";
import { useStore } from "../store";
import {
  accountReason,
  checkAccessCode,
  HOSTED,
  type AccountStatus,
} from "../lib/hosted";
import { LANGUAGES, type LangCode } from "../lib/languages";
import type { Consultation, Settings, SttEngine } from "../lib/types";
import * as db from "../lib/db";
import { download } from "../lib/export";
import { browserRecognitionAvailable } from "../lib/speech";
import {
  botlhaleBearer,
  botlhaleCreateUser,
  botlhaleLogin,
} from "../lib/botlhale";
import { azureVoices, pickAzureVoice } from "../lib/azure";

const MODELS = [
  {
    id: "claude-opus-5-5",
    label: "Claude Opus 5.5 (best quality, recommended)",
  },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (faster)" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (fastest, cheapest)" },
];

const STT: { id: SttEngine; title: string; body: string }[] = [
  {
    id: "webspeech",
    title: "Browser (free)",
    body: "Chrome or Edge recognise speech live. Reliable for English, Afrikaans and isiZulu; other languages depend on the browser. Needs the internet.",
  },
  {
    id: "google",
    title: "Google Cloud speech-to-text",
    body: "Covers South African languages, including the patient's voice from the video call. Uses the Google Cloud API key below. Recorded offline, transcribed later.",
  },
  {
    id: "openai-compatible",
    title: "Transcription server",
    body: "Any OpenAI-compatible /v1/audio/transcriptions server, e.g. a Whisper or SA-language model running in the practice. On the local network it works without the internet.",
  },
  {
    id: "typing",
    title: "Typing only",
    body: "No microphone. Type, or use the phrasebook.",
  },
];

export default function SettingsPage() {
  const { settings, saveSettings, hasPin, setPin, wipe, toast, consultations } =
    useStore();
  const [pin1, setPin1] = useState("");
  const [pin2, setPin2] = useState("");
  const [showCodes, setShowCodes] = useState(false);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) =>
    void saveSettings({ [k]: v } as Partial<Settings>);
  const field = (
    k: "doctorName" | "practiceName" | "practiceNumber" | "hpcsaNumber",
    label: string,
  ) => (
    <div>
      <label className="label" htmlFor={k}>
        {label}
      </label>
      <input
        id={k}
        className="input"
        value={settings[k]}
        onChange={(e) => set(k, e.target.value)}
      />
    </div>
  );

  async function exportBackup() {
    if (
      !confirm(
        "The backup contains patient records in plain text. Keep it somewhere safe and encrypted. Continue?",
      )
    )
      return;
    const {
      anthropicApiKey: _a,
      googleApiKey: _g,
      openaiSttKey: _o,
      ...safeSettings
    } = settings;
    const backup = {
      app: "dr-makgenes-notes",
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: safeSettings,
      consultations: Object.values(consultations),
      phrases: await db.all("phrases"),
    };
    download(
      `dr-makgenes-notes-backup-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(backup, null, 1),
    );
  }

  async function importBackup(file: File) {
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== "dr-makgenes-notes")
        throw new Error("This is not a Dr Makgene's Notes backup.");
      for (const c of data.consultations as Consultation[])
        await db.put("consultations", c.id, c);
      for (const p of data.phrases ?? []) await db.put("phrases", p.id, p);
      toast(
        `Restored ${data.consultations.length} consultation(s). Reloading…`,
      );
      setTimeout(() => location.reload(), 1200);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), "error");
    }
  }

  return (
    <div className="mx-auto h-full max-w-3xl space-y-5 overflow-auto p-4 md:p-8">
      <h1 className="font-serif text-2xl font-semibold">Settings</h1>

      <Section
        title="You and your practice"
        hint="Printed on notes, sick notes, referrals and scripts."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {field("doctorName", "Name as signed")}
          {field("practiceName", "Practice name")}
          {field("practiceNumber", "Practice number")}
          {field("hpcsaNumber", "HPCSA number")}
          <div>
            <label className="label" htmlFor="deflang">
              Patients usually speak
            </label>
            <select
              id="deflang"
              className="input"
              value={settings.defaultPatientLang}
              onChange={(e) =>
                set("defaultPatientLang", e.target.value as LangCode)
              }
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </Section>

      <PracticeAccess />

      <Section
        title="AI interpreter and notes (Claude)"
        hint="Interprets both ways in all 11 languages, writes the clinical note and runs the assistant. The patient's name and ID are never sent."
      >
        <div className="grid gap-3">
          <div>
            <label className="label" htmlFor="akey">
              Anthropic API key
            </label>
            {settings.anthropicApiKey === HOSTED ? (
              <Provided
                what="The AI"
                onOwn={() => set("anthropicApiKey", "")}
              />
            ) : (
              <>
                <input
                  id="akey"
                  className="input font-mono"
                  type="password"
                  autoComplete="off"
                  placeholder="sk-ant-…"
                  value={settings.anthropicApiKey}
                  onChange={(e) =>
                    set("anthropicApiKey", e.target.value.trim())
                  }
                  data-testid="anthropic-key"
                />
                <p className="mt-1 text-xs text-muted">
                  Create one at console.anthropic.com → API keys. It is stored
                  only on this device{hasPin ? ", encrypted" : ""}.
                </p>
              </>
            )}
          </div>
          <div>
            <label className="label" htmlFor="model">
              Model
            </label>
            <select
              id="model"
              className="input"
              value={settings.claudeModel}
              onChange={(e) => set("claudeModel", e.target.value)}
            >
              {MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span className="label">Translation engine</span>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={settings.translateEngine === "claude"}
                  onChange={() => set("translateEngine", "claude")}
                />{" "}
                Claude (medical interpreter, flags ambiguity)
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={settings.translateEngine === "google"}
                  onChange={() => set("translateEngine", "google")}
                />{" "}
                Google Translate
              </label>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="autonote">
              Refresh the AI note during the consultation
            </label>
            <select
              id="autonote"
              className="input"
              value={settings.autoNoteEvery}
              onChange={(e) => set("autoNoteEvery", Number(e.target.value))}
            >
              <option value={0}>Only when I ask, and at the end</option>
              <option value={4}>Every 4 lines</option>
              <option value={6}>Every 6 lines</option>
              <option value={10}>Every 10 lines</option>
            </select>
          </div>
        </div>
      </Section>

      <Section title="Speech" hint="How speech becomes text.">
        <div className="grid gap-2">
          {STT.map((e) => (
            <label
              key={e.id}
              className={`card flex cursor-pointer gap-3 p-3 ${settings.sttEngine === e.id ? "border-brand ring-2 ring-brand/15" : ""}`}
            >
              <input
                type="radio"
                className="mt-1"
                checked={settings.sttEngine === e.id}
                onChange={() => set("sttEngine", e.id)}
              />
              <span>
                <span className="block text-sm font-semibold">
                  {e.title}
                  {e.id === "webspeech" && !browserRecognitionAvailable() && (
                    <span className="ml-2 text-xs font-normal text-danger">
                      not available in this browser
                    </span>
                  )}
                </span>
                <span className="block text-xs text-muted">{e.body}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="mt-3 grid gap-3">
          <div>
            <label className="label" htmlFor="gkey">
              Google Cloud API key (speech-to-text and translation)
            </label>
            {settings.googleApiKey === HOSTED ? (
              <Provided
                what="Google speech and translation"
                onOwn={() => set("googleApiKey", "")}
              />
            ) : (
              <input
                id="gkey"
                className="input font-mono"
                type="password"
                autoComplete="off"
                value={settings.googleApiKey}
                onChange={(e) => set("googleApiKey", e.target.value.trim())}
              />
            )}
            <p className="mt-1 text-xs text-muted">
              Optional. Enable "Cloud Speech-to-Text API" and "Cloud Translation
              API" for the key. Also lets the app record while offline and
              transcribe later.
            </p>
          </div>
          {settings.sttEngine === "webspeech" && (
            <fieldset data-testid="cloud-langs">
              <legend className="label">
                Send these languages to{" "}
                {settings.googleApiKey
                  ? "Google"
                  : "Google (needs the key above)"}{" "}
                instead of the browser
              </legend>
              <p className="mb-2 text-xs text-muted">
                Chrome's own recognition handles English, Afrikaans and isiZulu.
                For the others it may refuse or mis-hear, so they are recorded
                and sent to Google. Check each one under{" "}
                <b>Check before consultations</b>.
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {LANGUAGES.filter((l) => l.code !== "en").map((l) => (
                  <label
                    key={l.code}
                    className="flex items-center gap-1.5 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={settings.cloudSttLangs.includes(l.code)}
                      onChange={(e) =>
                        set(
                          "cloudSttLangs",
                          e.target.checked
                            ? [...settings.cloudSttLangs, l.code]
                            : settings.cloudSttLangs.filter(
                                (x) => x !== l.code,
                              ),
                        )
                      }
                    />
                    {l.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {settings.sttEngine === "openai-compatible" && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <label className="label" htmlFor="ourl">
                  Server URL
                </label>
                <input
                  id="ourl"
                  className="input font-mono"
                  placeholder="http://192.168.1.20:8000/v1/audio/transcriptions"
                  value={settings.openaiSttUrl}
                  onChange={(e) => set("openaiSttUrl", e.target.value.trim())}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label" htmlFor="okey">
                  Key (if needed)
                </label>
                <input
                  id="okey"
                  className="input font-mono"
                  type="password"
                  value={settings.openaiSttKey}
                  onChange={(e) => set("openaiSttKey", e.target.value.trim())}
                />
              </div>
              <div>
                <label className="label" htmlFor="omodel">
                  Model
                </label>
                <input
                  id="omodel"
                  className="input font-mono"
                  value={settings.openaiSttModel}
                  onChange={(e) => set("openaiSttModel", e.target.value.trim())}
                />
              </div>
            </div>
          )}
          <div>
            <span className="label">Capture</span>
            <div className="grid gap-2 text-sm">
              <label className="flex items-start gap-2">
                <input
                  type="radio"
                  className="mt-1"
                  checked={settings.captureMode === "push-to-talk"}
                  onChange={() => set("captureMode", "push-to-talk")}
                />
                <span>
                  <b>Tap who is speaking</b>: one microphone; tap Patient or Me
                  (or Alt+P / Alt+D) as you take turns.
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="radio"
                  className="mt-1"
                  checked={settings.captureMode === "two-channel"}
                  onChange={() => set("captureMode", "two-channel")}
                />
                <span>
                  <b>Listen to the call</b>: your microphone is you, and the
                  video call's sound is the patient. Hands-free; needs Google or
                  a transcription server, and headphones.
                </span>
              </label>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            New consultations are usually
            <select
              className="input w-auto py-1"
              value={settings.defaultChannel}
              onChange={(e) =>
                set("defaultChannel", e.target.value as "phone" | "video")
              }
              data-testid="default-channel"
            >
              <option value="phone">phone calls (cellphone on speaker)</option>
              <option value="video">video calls</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.speakTranslations}
              onChange={(e) => set("speakTranslations", e.target.checked)}
            />
            Read my translated words aloud in the patient&apos;s language
          </label>
          <AzureVoices />
          <BotlhaleConnect />
          <button
            className="self-start text-xs text-brand underline"
            onClick={() => setShowCodes(!showCodes)}
          >
            {showCodes ? "Hide" : "Show"} language codes per engine
          </button>
          {showCodes && <LanguageCodes />}
        </div>
      </Section>

      <Section
        title="Security (POPIA)"
        hint="Patient records never leave this device except as text sent to the AI and speech services you set up above."
      >
        <div className="flex items-start gap-3">
          <ShieldCheck className={hasPin ? "text-brand" : "text-muted"} />
          <div className="flex-1 text-sm">
            <p className="font-medium">
              {hasPin ? "Encrypted with your PIN" : "Not encrypted: set a PIN"}
            </p>
            <p className="text-xs text-muted">
              With a PIN, every record is encrypted (AES-256) and the app locks
              when idle. If you forget the PIN, the data cannot be recovered.
            </p>
            <form
              className="mt-3 flex flex-wrap gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (pin1.length < 4)
                  return toast("Use at least 4 digits.", "error");
                if (pin1 !== pin2)
                  return toast("The PINs don't match.", "error");
                await setPin(pin1);
                setPin1("");
                setPin2("");
              }}
            >
              <input
                className="input w-36"
                type="password"
                inputMode="numeric"
                placeholder={hasPin ? "New PIN" : "PIN"}
                value={pin1}
                onChange={(e) => setPin1(e.target.value)}
                aria-label="New PIN"
              />
              <input
                className="input w-36"
                type="password"
                inputMode="numeric"
                placeholder="Repeat PIN"
                value={pin2}
                onChange={(e) => setPin2(e.target.value)}
                aria-label="Repeat PIN"
              />
              <button className="btn-primary" disabled={!pin1}>
                <KeyRound size={15} /> {hasPin ? "Change PIN" : "Set PIN"}
              </button>
              {hasPin && (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() =>
                    confirm("Remove the PIN and store records unencrypted?") &&
                    setPin(null)
                  }
                >
                  Remove PIN
                </button>
              )}
            </form>
            {hasPin && (
              <label className="mt-3 flex items-center gap-2 text-sm">
                Lock after
                <select
                  className="input w-auto py-1"
                  value={settings.autoLockMinutes}
                  onChange={(e) =>
                    set("autoLockMinutes", Number(e.target.value))
                  }
                >
                  {[0, 5, 10, 15, 30].map((m) => (
                    <option key={m} value={m}>
                      {m === 0 ? "never" : `${m} minutes`}
                    </option>
                  ))}
                </select>
                idle
              </label>
            )}
          </div>
        </div>
      </Section>

      <Section title="Your data">
        <div className="flex flex-wrap gap-2">
          <button className="btn-outline" onClick={() => void exportBackup()}>
            <Download size={15} /> Back up
          </button>
          <label className="btn-outline cursor-pointer">
            <Upload size={15} /> Restore
            <input
              type="file"
              accept="application/json"
              className="hidden"
              onChange={(e) =>
                e.target.files?.[0] && void importBackup(e.target.files[0])
              }
            />
          </label>
          <button
            className="btn-ghost ml-auto text-danger"
            onClick={async () => {
              if (
                confirm(
                  "Erase ALL consultations, phrases and settings from this device? This cannot be undone.",
                ) &&
                confirm("Are you sure?")
              ) {
                await wipe();
                toast("Everything was erased.");
              }
            }}
          >
            <Trash2 size={15} /> Erase everything
          </button>
        </div>
      </Section>
      <p className="pb-8 text-center text-xs text-muted">
        Dr Makgene's Notes supports clinical documentation and interpreting; it
        does not replace clinical judgment. Review every note and translation
        that matters for safety.
      </p>
    </div>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="card p-5">
      <h2 className="font-serif text-lg font-semibold">{title}</h2>
      {hint && <p className="mb-4 text-sm text-muted">{hint}</p>}
      {!hint && <div className="mb-3" />}
      {children}
    </section>
  );
}

function LanguageCodes() {
  const { settings, saveSettings } = useStore();
  const engines = [
    ["webSpeech", "Browser"],
    ["googleStt", "Google speech"],
    ["googleTranslate", "Google Translate"],
    ["whisper", "Server"],
  ] as const;
  return (
    <div className="overflow-x-auto">
      <p className="mb-2 text-xs text-muted">
        Change a code only if a service names a language differently. Leave a
        box empty to use the default shown.
      </p>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-1 pr-2">Language</th>
            {engines.map(([, l]) => (
              <th key={l} className="py-1 pr-2">
                {l}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {LANGUAGES.map((lg) => (
            <tr key={lg.code}>
              <td className="py-0.5 pr-2 font-medium">{lg.name}</td>
              {engines.map(([k]) => (
                <td key={k} className="py-0.5 pr-2">
                  <input
                    className="input px-2 py-1 font-mono text-xs"
                    placeholder={lg[k] ?? "—"}
                    value={settings.langOverrides[lg.code]?.[k] ?? ""}
                    onChange={(e) =>
                      void saveSettings({
                        langOverrides: {
                          ...settings.langOverrides,
                          [lg.code]: {
                            ...settings.langOverrides[lg.code],
                            [k]: e.target.value.trim() || undefined,
                          },
                        },
                      })
                    }
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Connects Botlhale AI, for South African voices: Botlhale emails a password
 * for the address entered, and logging in with it stores the refresh token.
 */
function BotlhaleConnect() {
  const { settings, saveSettings, toast } = useStore();
  const [email, setEmail] = useState(settings.botlhaleEmail);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const connected = !!settings.botlhaleRefreshToken;

  const run = async (label: string, f: () => Promise<string>) => {
    setBusy(label);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await f() });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="rounded-xl border border-line p-3" data-testid="botlhale">
      <p className="text-sm font-semibold">
        Optional: Botlhale AI voices{" "}
        {connected && (
          <span className="ml-1 text-xs font-normal text-brand">
            connected{settings.botlhaleEmail && ` as ${settings.botlhaleEmail}`}
          </span>
        )}
      </p>
      <p className="mb-2 text-xs text-muted">
        Only if Botlhale gives you access: adds Setswana, Sepedi and Tshivenda
        voices, and their own isiXhosa voice. Sesotho is then read with the
        Sepedi voice.
      </p>
      {connected ? (
        <div className="flex flex-wrap gap-2">
          <button
            className="btn-ghost text-xs"
            disabled={!!busy}
            onClick={() =>
              void run("test", async () => {
                await botlhaleBearer(settings.botlhaleRefreshToken, true);
                return "Botlhale is connected and working.";
              })
            }
          >
            {busy === "test" ? "Checking…" : "Check connection"}
          </button>
          <button
            className="btn-ghost text-xs"
            onClick={() => {
              void saveSettings({ botlhaleRefreshToken: "" });
              toast("Botlhale disconnected.");
            }}
          >
            Disconnect
          </button>
        </div>
      ) : (
        <div className="grid gap-2">
          <ol className="list-decimal space-y-0.5 pl-5 text-xs text-muted">
            <li>
              Type your email and press <b>Email me a password</b>. If you
              already have a Botlhale account, skip this.
            </li>
            <li>
              Type the password from Botlhale&apos;s email and press{" "}
              <b>Connect</b>.
            </li>
          </ol>
          <input
            className="input"
            type="email"
            placeholder="Email"
            aria-label="Botlhale email"
            value={email}
            onChange={(e) => setEmail(e.target.value.trim())}
          />
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-ghost text-xs"
              disabled={!email || !!busy}
              onClick={() =>
                void run("create", () => botlhaleCreateUser(email))
              }
            >
              {busy === "create" ? "Sending…" : "Email me a password"}
            </button>
          </div>
          <input
            className="input"
            type="password"
            placeholder="Password from Botlhale's email"
            aria-label="Botlhale password"
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            className="btn-primary self-start"
            disabled={!email || !password || !!busy}
            onClick={() =>
              void run("login", async () => {
                const token = await botlhaleLogin(email, password);
                await botlhaleBearer(token, true);
                await saveSettings({
                  botlhaleRefreshToken: token,
                  botlhaleEmail: email,
                });
                setPassword("");
                return "Connected. Open Check to hear each language.";
              })
            }
          >
            {busy === "login" ? "Connecting…" : "Connect"}
          </button>
        </div>
      )}
      {msg && (
        <p
          className={`mt-2 text-xs ${msg.ok ? "text-brand" : "text-danger"}`}
          data-testid="botlhale-msg"
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}

const AZURE_REGIONS = [
  "southafricanorth",
  "westeurope",
  "northeurope",
  "uksouth",
  "eastus",
  "westus2",
];

/** Microsoft Azure AI Speech: key, region and preferred voice. */
function AzureVoices() {
  const { settings, saveSettings } = useStore();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const hosted = settings.azureSpeechKey === HOSTED;
  const test = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const voices = await azureVoices(
        settings.azureSpeechKey,
        settings.azureSpeechRegion,
      );
      const have = LANGUAGES.filter((l) => pickAzureVoice(voices, l.code)).map(
        (l) => l.name,
      );
      setMsg({
        ok: true,
        text: `Working. Microsoft voices for: ${have.join(", ")}. Open Check to hear each language.`,
      });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-xl border border-line p-3" data-testid="azure">
      <p className="text-sm font-semibold">
        South African voices (Microsoft Azure)
      </p>
      <p className="mb-2 text-xs text-muted">
        Reads your words to the patient in isiZulu, Afrikaans and English.
        isiXhosa, siSwati, isiNdebele and Sesotho are read with the isiZulu
        voice. Free for about 500,000 characters a month.
      </p>
      {hosted && (
        <div className="mb-2">
          <Provided
            what="Microsoft's voices"
            onOwn={() => void saveSettings({ azureSpeechKey: "" })}
          />
        </div>
      )}
      <ol
        className={`mb-2 list-decimal space-y-0.5 pl-5 text-xs text-muted ${hosted ? "hidden" : ""}`}
      >
        <li>
          At portal.azure.com, sign in (or create a free account), then{" "}
          <b>Create a resource → Speech</b>. Pick region{" "}
          <b>South Africa North</b> and the free pricing tier (F0).
        </li>
        <li>
          Open the new Speech resource → <b>Keys and Endpoint</b>. Copy{" "}
          <b>KEY 1</b> into the box below.
        </li>
      </ol>
      <div
        className={`grid gap-2 ${hosted ? "" : "sm:grid-cols-[1fr_auto_auto]"}`}
      >
        {!hosted && (
          <input
            className="input font-mono"
            type="password"
            autoComplete="off"
            placeholder="Speech key (KEY 1)"
            aria-label="Microsoft Speech key"
            value={settings.azureSpeechKey}
            onChange={(e) =>
              void saveSettings({ azureSpeechKey: e.target.value.trim() })
            }
          />
        )}
        {!hosted && (
          <input
            className="input w-auto"
            list="azure-regions"
            aria-label="Microsoft Speech region"
            title="The Location / Region shown on the key's page, without spaces"
            value={settings.azureSpeechRegion}
            onChange={(e) =>
              void saveSettings({
                azureSpeechRegion: e.target.value
                  .replace(/\s+/g, "")
                  .toLowerCase(),
              })
            }
          />
        )}
        <datalist id="azure-regions">
          {AZURE_REGIONS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
        <select
          className="input w-auto"
          aria-label="Voice"
          value={settings.voiceGender}
          onChange={(e) =>
            void saveSettings({
              voiceGender: e.target.value as "female" | "male",
            })
          }
        >
          <option value="female">Female voice</option>
          <option value="male">Male voice</option>
        </select>
      </div>
      <button
        className="btn-ghost mt-2 text-xs"
        disabled={!settings.azureSpeechKey || busy}
        onClick={() => void test()}
      >
        {busy ? "Checking…" : "Check key"}
      </button>
      {msg && (
        <p
          className={`mt-1 text-xs ${msg.ok ? "text-brand" : "text-danger"}`}
          data-testid="azure-msg"
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}

/** Shown in place of a key the practice provides on the website. */
function Provided({ what, onOwn }: { what: string; onOwn: () => void }) {
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand"
      data-testid="provided"
    >
      <span className="flex-1">
        {what} is provided by the practice. Nothing to set up.
      </span>
      <button type="button" className="text-xs underline" onClick={onOwn}>
        Use my own key
      </button>
    </div>
  );
}

/** The doctor's access code: it turns on the practice's AI and voices. */
function PracticeAccess() {
  const { settings, saveSettings, hosted } = useStore();
  const [code, setCode] = useState(settings.accessCode);
  const [status, setStatus] = useState<AccountStatus | null>(null);
  const [busy, setBusy] = useState(false);
  if (!hosted.accounts) return null;

  async function check() {
    setBusy(true);
    const s = await checkAccessCode(code);
    setStatus(s);
    if (s.ok) await saveSettings({ accessCode: code.trim() });
    setBusy(false);
  }

  return (
    <Section
      title="Practice access"
      hint="The access code from your practice turns on its AI interpreter, notes and voices. Patients and notes never leave this device; the practice sees only how many consultations you ran."
    >
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void check();
        }}
      >
        <div className="min-w-0 flex-1 basis-60">
          <label className="label" htmlFor="access-code">
            Access code
          </label>
          <input
            id="access-code"
            className="input font-mono uppercase"
            autoComplete="off"
            spellCheck={false}
            placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        <button className="btn-primary" disabled={busy || !code.trim()}>
          <KeyRound size={16} /> {busy ? "Checking…" : "Save and check"}
        </button>
      </form>
      <p
        className={`mt-2 text-sm ${status && !status.ok ? "text-red-700" : "text-muted"}`}
        role="status"
        data-testid="access-status"
      >
        {status
          ? status.ok
            ? `${status.name}: ${status.used} of ${status.cap} consultations used this month.`
            : accountReason(status)
          : settings.accessCode
            ? "Saved. Check it to see this month's use."
            : "No access code yet."}
      </p>
      <a
        className="mt-3 inline-block text-xs text-muted underline"
        href="./#admin"
        target="_blank"
        rel="noopener"
      >
        Practice admin: add doctors and set limits
      </a>
    </Section>
  );
}
