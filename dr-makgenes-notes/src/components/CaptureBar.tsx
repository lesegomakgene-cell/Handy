import { useCallback, useEffect, useRef, useState } from "react";
import {
  Headphones,
  Mic,
  MicOff,
  MonitorSpeaker,
  Send,
  Smartphone,
  Square,
} from "lucide-react";
import { useStore } from "../store";
import { engineCode, lang, type LangCode } from "../lib/languages";
import type { Consultation, Settings, Speaker } from "../lib/types";
import {
  LiveRecognizer,
  SegmentRecorder,
  browserRecognitionAvailable,
  callAudioStream,
  microphoneStream,
  stopStream,
} from "../lib/speech";
import { appVoiceHeard } from "../lib/tts";

/** The pause SegmentRecorder waits for before it ends an utterance. */
const SILENCE_MS = 900;

type CaptureKind = "live" | "record" | "none";

export function canRecordForLater(s: Settings): boolean {
  if (s.sttEngine === "openai-compatible") return !!s.openaiSttUrl;
  return !!s.googleApiKey;
}

/** How a microphone line is captured right now, given the engine, the language and the network. */
export function micCapture(
  s: Settings,
  online: boolean,
  code: LangCode,
): CaptureKind {
  if (s.sttEngine === "typing") return "none";
  if (s.sttEngine === "webspeech") {
    const browserWeak = (s.cloudSttLangs ?? []).includes(code);
    if (browserWeak && canRecordForLater(s)) return "record";
    if (online && browserRecognitionAvailable()) return "live";
    return canRecordForLater(s) ? "record" : "none";
  }
  return canRecordForLater(s) ? "record" : "none";
}

export default function CaptureBar({
  c,
  onInterim,
}: {
  c: Consultation;
  onInterim: (v: { speaker: Speaker; text: string } | null) => void;
}) {
  const { settings, online, addSpeech, addRecording, toast, saveSettings } =
    useStore();
  const [active, setActive] = useState<Speaker | null>(null);
  const [twoChannel, setTwoChannel] = useState(false);
  const [levels, setLevels] = useState<Record<Speaker, number>>({
    doctor: 0,
    patient: 0,
  });
  const [typed, setTyped] = useState("");
  const [typedSpeaker, setTypedSpeaker] = useState<Speaker>("doctor");
  const rec = useRef<LiveRecognizer | null>(null);
  const phraseStart = useRef<number | null>(null);
  const recorders = useRef<SegmentRecorder[]>([]);
  const streams = useRef<MediaStream[]>([]);
  /** The doctor's microphone, kept open across speaker switches so none is lost. */
  const mic = useRef<MediaStream | null>(null);
  /** The speaker whose words are being heard now (live recognition takes a moment to start). */
  const [listening, setListening] = useState<Speaker | null>(null);

  /** Stops listening, keeping what was heard. `keepMic` holds the microphone for the next speaker. */
  const stopAll = useCallback(
    (keepMic = false) => {
      rec.current?.finish();
      rec.current = null;
      recorders.current.forEach((r) => r.stop());
      recorders.current = [];
      streams.current.forEach(stopStream);
      streams.current = [];
      if (!keepMic) {
        stopStream(mic.current);
        mic.current = null;
      }
      setListening(null);
      setActive(null);
      setTwoChannel(false);
      setLevels({ doctor: 0, patient: 0 });
      onInterim(null);
    },
    [onInterim],
  );

  useEffect(() => stopAll, [stopAll]);
  useEffect(() => {
    if (c.status !== "active") stopAll();
  }, [c.status, stopAll]);

  const fail = useCallback(
    (msg: string) => {
      toast(msg, "error");
      stopAll();
    },
    [toast, stopAll],
  );

  const captureMic = useCallback(
    async (speaker: Speaker) => {
      const code = speaker === "doctor" ? "en" : c.patientLang;
      const kind = micCapture(settings, online, code);
      if (kind === "none") {
        throw new Error(
          online
            ? "No speech engine is set up for this. Type instead, or set one up in Settings."
            : "Offline: the browser can't recognise speech without the internet. Type instead, or add a Google key / transcription server in Settings to record now and transcribe later.",
        );
      }
      if (kind === "live") {
        const r = new LiveRecognizer(
          engineCode(code, "webSpeech", settings.langOverrides)!,
          {
            onReady: () => setListening(speaker),
            onInterim: (t) => {
              if (t && phraseStart.current === null)
                phraseStart.current = Date.now();
              onInterim(t ? { speaker, text: t } : null);
            },
            onFinal: (t) => {
              const started = phraseStart.current ?? Date.now();
              phraseStart.current = null;
              onInterim(null);
              // The microphone heard the app reading a translation aloud: not a person.
              if (appVoiceHeard(started, Date.now())) return;
              addSpeech(c.id, speaker, t);
            },
            onError: (msg, errCode) => {
              // Chrome can't do this language: use Google / the server for it from now on.
              if (
                errCode === "language-not-supported" &&
                canRecordForLater(settings)
              ) {
                rec.current?.stop();
                rec.current = null;
                void saveSettings({
                  cloudSttLangs: [
                    ...new Set([...(settings.cloudSttLangs ?? []), code]),
                  ],
                });
                toast(
                  `The browser can't recognise ${lang(code).name}. Switched to ${settings.sttEngine === "openai-compatible" ? "the transcription server" : "Google"} for it: tap ${speaker === "doctor" ? "Me" : "Patient"} again.`,
                );
                stopAll();
                return;
              }
              fail(msg);
            },
          },
        );
        r.start();
        rec.current = r;
        return;
      }
      if (!mic.current?.getAudioTracks().some((t) => t.readyState === "live"))
        mic.current = await microphoneStream();
      const stream = mic.current;
      const r = new SegmentRecorder(stream, {
        silenceMs: SILENCE_MS,
        onSegment: (blob, durationMs) => {
          // The recording runs from the first sound to the end of the pause after it.
          const now = Date.now();
          if (appVoiceHeard(now - durationMs, now - SILENCE_MS)) return;
          void addRecording(c.id, speaker, blob);
        },
        onLevel: (l) => setLevels((x) => ({ ...x, [speaker]: l })),
      });
      r.start();
      recorders.current.push(r);
      setListening(speaker);
    },
    [
      c.id,
      c.patientLang,
      settings,
      online,
      onInterim,
      addSpeech,
      addRecording,
      fail,
      saveSettings,
      stopAll,
      toast,
    ],
  );

  const toggle = useCallback(
    async (speaker: Speaker) => {
      const was = active;
      // Switching speaker: what was heard so far is kept, and the microphone stays open.
      stopAll(was !== null && was !== speaker);
      if (was === speaker) return;
      try {
        await captureMic(speaker);
        setActive(speaker);
      } catch (e) {
        fail(e instanceof Error ? e.message : String(e));
      }
    },
    [active, stopAll, captureMic, fail],
  );

  async function startTwoChannel() {
    stopAll();
    if (!canRecordForLater(settings)) {
      toast(
        "Listening to the call needs Google speech-to-text or a transcription server. Set one up in Settings.",
        "error",
      );
      return;
    }
    try {
      const call = await callAudioStream();
      streams.current.push(call);
      const r = new SegmentRecorder(call, {
        onSegment: (blob) => void addRecording(c.id, "patient", blob),
        onLevel: (l) => setLevels((x) => ({ ...x, patient: l })),
      });
      r.start();
      recorders.current.push(r);
      await captureMic("doctor");
      setTwoChannel(true);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      fail(/Permission|NotAllowed/i.test(msg) ? "Sharing was cancelled." : msg);
    }
  }

  // Keyboard: Alt+D doctor, Alt+P patient, Esc stops.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.altKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        void toggle("doctor");
      } else if (e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        void toggle("patient");
      } else if (e.key === "Escape" && (active || twoChannel)) stopAll();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, stopAll, active, twoChannel]);

  function sendTyped(e?: React.FormEvent) {
    e?.preventDefault();
    if (!typed.trim()) return;
    addSpeech(c.id, typedSpeaker, typed);
    setTyped("");
  }

  const patientKind = micCapture(settings, online, c.patientLang);
  const doctorKind = micCapture(settings, online, "en");
  // For the notices below: "none" only if neither side can listen.
  const kind =
    patientKind === "none"
      ? doctorKind
      : doctorKind === "none"
        ? patientKind
        : patientKind;
  const patientName = lang(c.patientLang).name;
  const disabled = c.status !== "active";
  const phone = c.channel === "phone";

  return (
    <div className="no-print border-t border-line bg-card p-3">
      {twoChannel ? (
        <div className="flex items-center gap-3 rounded-xl bg-brand-soft p-3">
          <span className="listening grid h-10 w-10 place-items-center rounded-full bg-brand text-white">
            <Headphones size={18} />
          </span>
          <div className="flex-1 text-sm">
            <p className="font-semibold text-brand">Listening to both sides</p>
            <p className="text-xs text-muted">
              Your microphone → Doctor (English) · Call audio → Patient (
              {patientName}). Wear headphones so your mic doesn't pick up the
              patient.
            </p>
            <div className="mt-1.5 flex gap-3">
              <Meter label="You" level={levels.doctor} />
              <Meter label="Patient" level={levels.patient} />
            </div>
          </div>
          <button className="btn-outline" onClick={() => stopAll()}>
            <Square size={14} /> Stop
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <SpeakButton
            who="patient"
            active={active === "patient"}
            ready={listening === "patient"}
            level={levels.patient}
            disabled={disabled || patientKind === "none"}
            onClick={() => void toggle("patient")}
            title={`Patient speaking (${patientName})`}
            hint="Alt+P"
            recording={patientKind === "record"}
          />
          <SpeakButton
            who="doctor"
            active={active === "doctor"}
            ready={listening === "doctor"}
            level={levels.doctor}
            disabled={disabled || doctorKind === "none"}
            onClick={() => void toggle("doctor")}
            title="Me speaking (English)"
            hint="Alt+D"
            recording={doctorKind === "record"}
          />
        </div>
      )}

      <form onSubmit={sendTyped} className="mt-2 flex gap-2">
        <div
          className="flex shrink-0 rounded-lg border border-line p-0.5 text-xs font-medium"
          role="radiogroup"
          aria-label="Who is this from"
        >
          {(["doctor", "patient"] as Speaker[]).map((sp) => (
            <button
              type="button"
              key={sp}
              role="radio"
              aria-checked={typedSpeaker === sp}
              onClick={() => setTypedSpeaker(sp)}
              className={`rounded-md px-2.5 py-1.5 ${typedSpeaker === sp ? (sp === "doctor" ? "bg-brand text-white" : "bg-ochre text-white") : "text-muted"}`}
            >
              {sp === "doctor" ? "Me" : "Patient"}
            </button>
          ))}
        </div>
        <input
          className="input"
          value={typed}
          disabled={disabled}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={
            typedSpeaker === "doctor"
              ? "Type what you want to say, in English…"
              : `Type what the patient said or wrote, in ${patientName}…`
          }
          data-testid="typed-input"
        />
        <button
          className="btn-primary"
          disabled={disabled || !typed.trim()}
          aria-label="Send"
        >
          <Send size={16} />
        </button>
        {!twoChannel && !phone && settings.captureMode === "two-channel" && (
          <button
            type="button"
            className="btn-outline shrink-0"
            disabled={disabled}
            onClick={() => void startTwoChannel()}
            title="Listen to your mic and the video call at the same time"
          >
            <MonitorSpeaker size={16} />{" "}
            <span className="hidden lg:inline">Listen to call</span>
          </button>
        )}
      </form>
      {phone && kind !== "none" && !disabled && (
        <p
          className="mt-1.5 flex items-center gap-1.5 text-xs text-muted"
          data-testid="phone-hint"
        >
          <Smartphone size={12} /> Phone call: put your cellphone on speaker,
          close to this laptop. Tap Patient while they talk and Me while you
          talk.
        </p>
      )}
      {patientKind === "live" &&
        !["en", "af", "zu"].includes(c.patientLang) &&
        !disabled && (
          <p
            className="mt-1.5 flex items-center gap-1.5 text-xs text-ochre"
            data-testid="weak-lang-hint"
          >
            <MicOff size={12} /> Chrome may not understand {patientName}. If the
            patient's words come out wrong, type what you can, and add a Google
            key in Settings → Speech before the next consultation.
          </p>
        )}
      {kind === "none" && !disabled && (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted">
          <MicOff size={12} />{" "}
          {online
            ? "Speech input is off (Settings → Speech)."
            : "Offline: type, or tap a phrase in the Phrases tab."}
        </p>
      )}
      {kind === "record" && settings.sttEngine === "webspeech" && !online && (
        <p className="mt-1.5 text-xs text-ochre">
          Offline: speech is recorded on this device and transcribed when you're
          back online.
        </p>
      )}
    </div>
  );
}

function SpeakButton(props: {
  who: Speaker;
  active: boolean;
  /** Words spoken now are heard. */
  ready: boolean;
  level: number;
  disabled: boolean;
  onClick: () => void;
  title: string;
  hint: string;
  recording: boolean;
}) {
  const doctor = props.who === "doctor";
  return (
    <button
      onClick={props.onClick}
      disabled={props.disabled}
      data-testid={`speak-${props.who}`}
      className={`flex items-center gap-3 rounded-xl border-2 px-3 py-2.5 text-left transition disabled:opacity-40 ${
        props.active
          ? doctor
            ? "border-brand bg-brand text-white"
            : "border-ochre bg-ochre text-white"
          : doctor
            ? "border-brand/30 hover:border-brand"
            : "border-ochre/30 hover:border-ochre"
      }`}
    >
      <span
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${props.active ? "listening bg-white/20" : doctor ? "bg-brand-soft text-brand" : "bg-ochre-soft text-ochre"}`}
      >
        {props.active ? <Square size={16} /> : <Mic size={18} />}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">
          {props.active
            ? props.ready
              ? "Listening… tap to stop"
              : "Starting… one moment"
            : props.title}
        </span>
        <span
          className={`block text-[11px] ${props.active ? "text-white/80" : "text-muted"}`}
        >
          {props.active && props.recording ? (
            <Meter label="" level={props.level} light />
          ) : (
            props.hint
          )}
        </span>
      </span>
    </button>
  );
}

function Meter({
  label,
  level,
  light,
}: {
  label: string;
  level: number;
  light?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px]">
      {label}
      <span
        className={`inline-block h-1.5 w-20 overflow-hidden rounded-full ${light ? "bg-white/30" : "bg-black/10"}`}
      >
        <span
          className={`block h-full rounded-full ${light ? "bg-white" : "bg-brand"}`}
          style={{ width: `${Math.round(level * 100)}%` }}
        />
      </span>
    </span>
  );
}
