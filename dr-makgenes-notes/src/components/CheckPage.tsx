/**
 * "Check before consultations": runs everything a live consultation depends
 * on, for real, so problems show up before the patient is on the line.
 */
import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Loader2,
  Mic,
  Play,
  Volume2,
  XCircle,
} from "lucide-react";
import { useStore } from "../store";
import { LANGUAGES, engineCode, lang, type LangCode } from "../lib/languages";
import { claudeNote, claudeTranslate, describeAiError } from "../lib/ai";
import { googleTranslate, transcribe } from "../lib/cloud";
import { LiveRecognizer, microphoneStream, stopStream } from "../lib/speech";
import {
  googleVoices,
  speakTranslation,
  voicePlan,
  type GoogleVoice,
} from "../lib/tts";
import { canRecordForLater, micCapture } from "./CaptureBar";
import { azureVoices, type AzureVoice } from "../lib/azure";
import { emptyNote, newId, type Consultation } from "../lib/types";

type Status = "idle" | "running" | "ok" | "warn" | "fail";
interface Result {
  status: Status;
  lines: string[];
}
const IDLE: Result = { status: "idle", lines: [] };

function secs(ms: number) {
  return `${(ms / 1000).toFixed(1)} s`;
}

export default function CheckPage() {
  const { settings, online, toast } = useStore();
  const patientLang: LangCode =
    settings.defaultPatientLang === "en" ? "zu" : settings.defaultPatientLang;
  const [aiLang, setAiLang] = useState<LangCode>(patientLang);
  const [ai, setAi] = useState<Result>(IDLE);
  const [mic, setMic] = useState<Result>(IDLE);
  const [level, setLevel] = useState(0);
  const [listenLang, setListenLang] = useState<LangCode>(patientLang);
  const [listen, setListen] = useState<Result>(IDLE);
  const [heard, setHeard] = useState<Partial<Record<LangCode, boolean>>>({});
  const [offline, setOffline] = useState<Result>(IDLE);
  const [voicesReady, setVoicesReady] = useState(0);

  // Google's voices, for languages this laptop has no voice for.
  const [gVoices, setGVoices] = useState<GoogleVoice[] | null>(null);
  const [gVoiceError, setGVoiceError] = useState("");
  useEffect(() => {
    setGVoices(null);
    setGVoiceError("");
    if (!settings.googleApiKey || !online) return;
    let live = true;
    googleVoices(settings.googleApiKey).then(
      (v) => live && setGVoices(v),
      (e: Error) => live && setGVoiceError(e.message),
    );
    return () => {
      live = false;
    };
  }, [settings.googleApiKey, online]);

  // Microsoft's voices.
  const [aVoices, setAVoices] = useState<AzureVoice[] | null>(null);
  const [aVoiceError, setAVoiceError] = useState("");
  useEffect(() => {
    setAVoices(null);
    setAVoiceError("");
    const { azureSpeechKey: key, azureSpeechRegion: region } = settings;
    if (!key || !region || !online) return;
    let live = true;
    azureVoices(key, region).then(
      (v) => live && setAVoices(v),
      (e: Error) => live && setAVoiceError(e.message),
    );
    return () => {
      live = false;
    };
  }, [settings.azureSpeechKey, settings.azureSpeechRegion, online]);

  // Voices load late in Chrome.
  useEffect(() => {
    if (typeof speechSynthesis === "undefined") return;
    const bump = () => setVoicesReady((n) => n + 1);
    speechSynthesis.addEventListener?.("voiceschanged", bump);
    const t = setTimeout(bump, 800);
    return () => {
      clearTimeout(t);
      speechSynthesis.removeEventListener?.("voiceschanged", bump);
    };
  }, []);

  useEffect(() => {
    void (async () => {
      const lines: string[] = [];
      let status: Status = "ok";
      const sw = navigator.serviceWorker?.controller;
      if (sw)
        lines.push(
          "The app is saved on this laptop and opens without internet.",
        );
      else {
        status = "warn";
        lines.push(
          "Not saved for offline use yet. Reload this page once while online (it is saved on the second load).",
        );
      }
      const persisted = await navigator.storage
        ?.persisted?.()
        .catch(() => false);
      if (persisted)
        lines.push(
          "Records are protected from automatic clean-up by the browser.",
        );
      else {
        status = "warn";
        lines.push(
          "The browser may clear records if the disk gets full. Install the app (icon in the address bar) and keep regular backups (Settings → Your data).",
        );
      }
      setOffline({ status, lines });
    })();
  }, []);

  async function testAi() {
    setAi({ status: "running", lines: ["Interpreting a sentence…"] });
    const lines: string[] = [];
    let status: Status = "ok";
    try {
      const en =
        "Do you have chest pain? Take paracetamol 1 g three times a day.";
      let t0 = performance.now();
      const out =
        settings.translateEngine === "google"
          ? {
              translation: await googleTranslate(settings, en, "en", aiLang),
              flags: [],
            }
          : await claudeTranslate(settings, en, "en", aiLang, "doctor", []);
      const t1 = performance.now() - t0;
      lines.push(
        `English → ${lang(aiLang).name} in ${secs(t1)}: “${out.translation}”`,
      );
      if (t1 > 8000) {
        status = "warn";
        lines.push(
          "That is slow for a live call. In Settings, try the faster model (Sonnet or Haiku) for interpreting.",
        );
      }
      setAi({
        status: "running",
        lines: [...lines, "Interpreting back to English…"],
      });
      t0 = performance.now();
      const back =
        settings.translateEngine === "google"
          ? {
              translation: await googleTranslate(
                settings,
                out.translation,
                aiLang,
                "en",
              ),
            }
          : await claudeTranslate(
              settings,
              out.translation,
              aiLang,
              "en",
              "patient",
              [],
            );
      lines.push(
        `${lang(aiLang).name} → English in ${secs(performance.now() - t0)}: “${back.translation}”`,
      );

      setAi({ status: "running", lines: [...lines, "Writing a test note…"] });
      t0 = performance.now();
      const now = Date.now();
      const u = (speaker: "doctor" | "patient", text: string, i: number) => ({
        id: newId(),
        speaker,
        at: now + i * 5000,
        lang: "en" as LangCode,
        original: text,
        translationLang: "en" as LangCode,
        status: "done" as const,
      });
      const c: Consultation = {
        id: "check",
        createdAt: now,
        updatedAt: now,
        patient: {
          name: "",
          idNumber: "",
          folderNumber: "",
          age: "34",
          sex: "female",
        },
        patientLang: aiLang,
        reason: "Test",
        utterances: [
          u("doctor", "What brings you in today?", 0),
          u("patient", "I have had a sore throat and fever for two days.", 1),
          u("doctor", "Any cough or difficulty breathing?", 2),
          u("patient", "No.", 3),
          u(
            "doctor",
            "It sounds like a viral pharyngitis. Take paracetamol 1 g six-hourly and come back if it is not better in 3 days.",
            4,
          ),
        ],
        note: emptyNote("ai"),
        documents: [],
        agentChat: [],
        status: "completed",
      };
      const note = await claudeNote(settings, c);
      lines.push(
        `Note written in ${secs(performance.now() - t0)}. Assessment: “${note.assessment}”${note.icd10[0] ? `, ${note.icd10[0].code}` : ""}.`,
      );
      setAi({ status, lines });
    } catch (e) {
      lines.push(describeAiError(e));
      setAi({ status: "fail", lines });
    }
  }

  async function testMic() {
    setMic({ status: "running", lines: ["Say something for 4 seconds…"] });
    let stream: MediaStream | null = null;
    try {
      stream = await microphoneStream();
      const label = stream.getAudioTracks()[0]?.label || "microphone";
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      let peak = 0;
      const end = Date.now() + 4000;
      await new Promise<void>((done) => {
        const tick = () => {
          an.getFloatTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += v * v;
          const rms = Math.sqrt(sum / buf.length);
          peak = Math.max(peak, rms);
          setLevel(Math.min(1, rms * 8));
          if (Date.now() < end) requestAnimationFrame(tick);
          else done();
        };
        tick();
      });
      void ctx.close();
      setLevel(0);
      if (peak < 0.01)
        setMic({
          status: "fail",
          lines: [
            `Using “${label}”, but it heard almost nothing. Check the microphone in Windows sound settings.`,
          ],
        });
      else if (peak < 0.04)
        setMic({
          status: "warn",
          lines: [
            `Using “${label}”. It hears you, but quietly: on a speakerphone call keep the phone close to the laptop and turn the phone's volume up.`,
          ],
        });
      else
        setMic({
          status: "ok",
          lines: [`Using “${label}”. It hears you well.`],
        });
    } catch (e) {
      setMic({
        status: "fail",
        lines: [
          /NotAllowed|Permission/i.test(String(e))
            ? "Microphone permission was refused. Click the lock icon in the address bar and allow the microphone."
            : String(e instanceof Error ? e.message : e),
        ],
      });
    } finally {
      stopStream(stream);
    }
  }

  const listenKind = micCapture(settings, online, listenLang);
  const engineName =
    listenKind === "live"
      ? "the browser (Chrome)"
      : settings.sttEngine === "openai-compatible"
        ? "your transcription server"
        : "Google speech-to-text";

  const liveRef = useRef<LiveRecognizer | null>(null);
  async function testListen() {
    const code = listenLang;
    if (listenKind === "none") {
      setListen({
        status: "fail",
        lines: [
          online
            ? "No speech engine is set up. Choose one in Settings → Speech."
            : "Offline: connect to the internet to test listening.",
        ],
      });
      return;
    }
    setListen({
      status: "running",
      lines: [
        `Listening in ${lang(code).name} with ${engineName}. Speak a sentence now (7 seconds)…`,
      ],
    });
    if (listenKind === "live") {
      let text = "";
      let interim = "";
      let error = "";
      const r = new LiveRecognizer(
        engineCode(code, "webSpeech", settings.langOverrides)!,
        {
          onInterim: (t) => {
            interim = t;
            setListen({ status: "running", lines: [`Hearing: ${text} ${t}…`] });
          },
          onFinal: (t) => {
            text = `${text} ${t}`.trim();
            interim = "";
          },
          onError: (m) => {
            error = m;
          },
        },
      );
      liveRef.current = r;
      r.start();
      await new Promise((ok) => setTimeout(ok, 7000));
      r.stop();
      liveRef.current = null;
      const got = `${text} ${interim}`.trim();
      finishListen(code, got, error);
      return;
    }
    let stream: MediaStream | null = null;
    try {
      stream = await microphoneStream();
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      const stopped = new Promise((ok) => (rec.onstop = ok));
      rec.start();
      await new Promise((ok) => setTimeout(ok, 7000));
      rec.stop();
      await stopped;
      setListen({ status: "running", lines: ["Transcribing…"] });
      const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
      const got = await transcribe(settings, blob, code);
      finishListen(code, got, "");
    } catch (e) {
      finishListen(code, "", e instanceof Error ? e.message : String(e));
    } finally {
      stopStream(stream);
    }
  }

  function finishListen(code: LangCode, got: string, error: string) {
    if (error) {
      setHeard((h) => ({ ...h, [code]: false }));
      setListen({
        status: "fail",
        lines: [
          error,
          listenKind === "live" && !canRecordForLater(settings)
            ? "Add a Google Cloud key in Settings → Speech; the app then uses Google for this language."
            : "",
        ].filter(Boolean),
      });
    } else if (!got) {
      setListen({
        status: "warn",
        lines: [
          `Heard nothing in ${lang(code).name}. Speak louder or closer, and try again.`,
        ],
      });
    } else {
      setHeard((h) => ({ ...h, [code]: true }));
      setListen({
        status: "ok",
        lines: [
          `Heard: “${got}”`,
          "If that is not what was said, this engine is weak for this language: tick it under Settings → Speech to use Google instead (or untick it to use the browser).",
        ],
      });
    }
  }

  const voiceFor = (code: LangCode) =>
    voicesReady >= 0
      ? voicePlan(code, settings, { google: gVoices, azure: aVoices })
      : null;
  const voiceLabel = (code: LangCode) => {
    const p = voiceFor(code);
    if (!p) return "";
    const who =
      p.engine === "device"
        ? "This laptop"
        : p.engine === "azure"
          ? "Microsoft"
          : p.engine === "botlhale"
            ? "Botlhale"
            : "Google";
    return p.voiceLang !== code
      ? `${who} (${lang(p.voiceLang).name} voice)`
      : p.unsure
        ? `${who} (trying)`
        : who;
  };

  return (
    <div
      className="mx-auto h-full max-w-3xl space-y-5 overflow-auto p-4 md:p-8"
      data-testid="check-page"
    >
      <div>
        <h1 className="font-serif text-2xl font-semibold">
          Check before consultations
        </h1>
        <p className="text-sm text-muted">
          Run these once on the laptop you consult from, the evening before, and
          again if anything changes. Each check does the real thing: real AI
          calls (a few cents), your real microphone.
        </p>
      </div>

      <Card
        n={1}
        title="AI interpreter and notes"
        result={ai}
        action={
          <div className="flex items-center gap-2">
            <select
              className="input w-auto py-1"
              value={aiLang}
              onChange={(e) => setAiLang(e.target.value as LangCode)}
              aria-label="Language to test"
            >
              {LANGUAGES.filter((l) => l.code !== "en").map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
            <button
              className="btn-primary"
              onClick={() => void testAi()}
              disabled={ai.status === "running" || !online}
              data-testid="check-ai"
            >
              <Play size={14} /> Test
            </button>
          </div>
        }
        hint={!online ? "Connect to the internet to test the AI." : undefined}
      />

      <Card
        n={2}
        title="Microphone"
        result={mic}
        action={
          <button
            className="btn-primary"
            onClick={() => void testMic()}
            disabled={mic.status === "running"}
          >
            <Mic size={14} /> Test
          </button>
        }
        hint="On a phone consultation, play a voice note or video through the cellphone's speaker next to the laptop, to check it can hear the phone too."
      >
        {mic.status === "running" && (
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/10">
            <div
              className="h-full bg-brand transition-[width]"
              style={{ width: `${level * 100}%` }}
            />
          </div>
        )}
      </Card>

      <Card
        n={3}
        title="Listening in each language"
        result={listen}
        action={
          <div className="flex items-center gap-2">
            <select
              className="input w-auto py-1"
              value={listenLang}
              onChange={(e) => {
                setListenLang(e.target.value as LangCode);
                setListen(IDLE);
              }}
              aria-label="Language to listen in"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
            <button
              className="btn-primary"
              onClick={() => void testListen()}
              disabled={listen.status === "running"}
              data-testid="check-listen"
            >
              <Mic size={14} /> Listen
            </button>
          </div>
        }
        hint={`Uses ${engineName} for ${lang(listenLang).name}. Ask someone who speaks it, or play a voice note in it on the speakerphone.`}
      />

      <section className="card p-5">
        <h2 className="mb-1 font-serif text-lg font-semibold">
          4 · Each language at a glance
        </h2>
        <p className="mb-3 text-sm text-muted">
          How the app listens to the patient, and whether it can read your words
          aloud in their language: with this laptop's own voice, or online with
          Microsoft's, Botlhale's or Google's voices. Press play to hear each
          one. Where there is no voice, send your words with the WhatsApp or SMS
          button.
        </p>
        {aVoiceError && (
          <p
            className="mb-3 flex items-start gap-1.5 rounded-lg bg-danger-soft px-2 py-1.5 text-xs text-danger"
            data-testid="azure-voice-error"
          >
            <AlertTriangle size={12} className="mt-0.5 shrink-0" />
            {aVoiceError}
          </p>
        )}
        {gVoiceError &&
          !settings.botlhaleRefreshToken &&
          !settings.azureSpeechKey && (
            <p
              className="mb-3 flex items-start gap-1.5 rounded-lg bg-danger-soft px-2 py-1.5 text-xs text-danger"
              data-testid="google-voice-error"
            >
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              {gVoiceError}
            </p>
          )}
        {!settings.azureSpeechKey && (
          <p className="mb-3 text-xs text-muted">
            Add a Microsoft Speech key in Settings (Speech) for isiZulu,
            isiXhosa, siSwati, isiNdebele and Sesotho voices.
          </p>
        )}
        <table className="w-full text-sm" data-testid="lang-table">
          <thead className="text-left text-xs text-muted uppercase">
            <tr>
              <th className="py-1">Language</th>
              <th>Listening with</th>
              <th>Tested</th>
              <th>Reads aloud</th>
            </tr>
          </thead>
          <tbody>
            {LANGUAGES.map((l) => {
              const k = micCapture(settings, true, l.code);
              const voice = voiceFor(l.code);
              return (
                <tr key={l.code} className="border-t border-line">
                  <td className="py-1.5 font-medium">{l.name}</td>
                  <td>
                    {k === "live" ? (
                      "Browser"
                    ) : k === "record" ? (
                      settings.sttEngine === "openai-compatible" ? (
                        "Your server"
                      ) : (
                        "Google"
                      )
                    ) : (
                      <span className="text-danger">Nothing set up</span>
                    )}
                  </td>
                  <td>
                    {heard[l.code] === true ? (
                      <CheckCircle2 size={16} className="text-brand" />
                    ) : heard[l.code] === false ? (
                      <XCircle size={16} className="text-danger" />
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td>
                    {l.code === "en" ? (
                      <span className="text-muted">Not needed</span>
                    ) : voice ? (
                      <button
                        className="btn-ghost px-1 py-0.5 text-xs"
                        data-testid={`play-${l.code}`}
                        onClick={() =>
                          void speakTranslation(
                            l.greeting,
                            l.code,
                            settings,
                          ).catch((e: Error) => toast(e.message, "error"))
                        }
                      >
                        <Volume2 size={13} /> {voiceLabel(l.code)}: play
                      </button>
                    ) : (
                      <span className="text-muted">No: use WhatsApp/SMS</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <Card n={5} title="Offline and safe storage" result={offline} />
    </div>
  );
}

function Card({
  n,
  title,
  result,
  action,
  hint,
  children,
}: {
  n: number;
  title: string;
  result: Result;
  action?: React.ReactNode;
  hint?: string;
  children?: React.ReactNode;
}) {
  const Icon = {
    idle: Circle,
    running: Loader2,
    ok: CheckCircle2,
    warn: AlertTriangle,
    fail: XCircle,
  }[result.status];
  const color = {
    idle: "text-muted",
    running: "text-brand animate-spin",
    ok: "text-brand",
    warn: "text-ochre",
    fail: "text-danger",
  }[result.status];
  return (
    <section
      className="card p-5"
      data-testid={`check-${n}`}
      data-status={result.status}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Icon size={20} className={color} />
        <h2 className="font-serif text-lg font-semibold">
          {n} · {title}
        </h2>
        <div className="ml-auto">{action}</div>
      </div>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
      {children}
      {result.lines.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {result.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
