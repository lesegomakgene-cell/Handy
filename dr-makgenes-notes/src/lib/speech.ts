import { fromB64, toB64 } from "./crypto";

/**
 * Capturing speech.
 *
 * - LiveRecognizer: the browser's own speech recognition (Chrome/Edge), live
 *   words as they are spoken, microphone only. Good for English, Afrikaans
 *   and isiZulu; other languages depend on the browser.
 * - SegmentRecorder: listens to any audio stream (the doctor's microphone, or
 *   the patient's voice from the telehealth call) and cuts it into one
 *   recording per utterance using the pauses between sentences. Each recording
 *   goes to cloud speech-to-text, or is kept on the device until online.
 */

// ------------------------------------------------------------------ browser recognition

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult:
    | ((e: {
        resultIndex: number;
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
      }) => void)
    | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function recognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null) as
    | (new () => SpeechRecognitionLike)
    | null;
}

export function browserRecognitionAvailable(): boolean {
  return recognitionCtor() !== null;
}

export interface LiveRecognizerEvents {
  onInterim(text: string): void;
  onFinal(text: string): void;
  onError(message: string, code?: string): void;
}

export class LiveRecognizer {
  private rec: SpeechRecognitionLike | null = null;
  private wanted = false;

  constructor(
    private readonly bcp47: string,
    private readonly events: LiveRecognizerEvents,
  ) {}

  start() {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      this.events.onError(
        "This browser has no built-in speech recognition. Use Chrome or Edge, choose a cloud engine in Settings, or type.",
      );
      return;
    }
    this.wanted = true;
    const rec = new Ctor();
    rec.lang = this.bcp47;
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) this.events.onFinal(r[0].transcript.trim());
        else interim += r[0].transcript;
      }
      this.events.onInterim(interim.trim());
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      this.wanted = false;
      const why: Record<string, string> = {
        "language-not-supported": `The browser can't recognise this language (${this.bcp47}). Choose Google or a transcription server in Settings, or type.`,
        network:
          "Browser speech recognition needs the internet. You can type, or record for later with a cloud engine.",
        "not-allowed": "Microphone permission was refused.",
        "service-not-allowed":
          "Speech recognition isn't allowed in this browser.",
        "audio-capture": "No microphone found.",
      };
      this.events.onError(
        why[e.error] ?? `Speech recognition error: ${e.error}`,
        e.error,
      );
    };
    // Chrome ends sessions after a pause; keep listening until told to stop.
    rec.onend = () => {
      if (this.wanted) {
        try {
          rec.start();
        } catch {
          /* already restarting */
        }
      }
    };
    this.rec = rec;
    rec.start();
  }

  stop() {
    this.wanted = false;
    this.rec?.stop();
    this.rec = null;
  }
}

// ------------------------------------------------------------------ recording by utterance

export interface SegmentRecorderOptions {
  /** Called with each finished utterance. */
  onSegment(audio: Blob, durationMs: number): void;
  /** Live input level 0..1, for the meter. */
  onLevel?(level: number): void;
  /** Called while speech is detected / not. */
  onSpeaking?(speaking: boolean): void;
  /** Silence that ends an utterance. */
  silenceMs?: number;
  /** Longest utterance before it is cut anyway. */
  maxMs?: number;
}

function pickMime(): string {
  for (const m of [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ]) {
    if (
      typeof MediaRecorder !== "undefined" &&
      MediaRecorder.isTypeSupported(m)
    )
      return m;
  }
  return "";
}

export class SegmentRecorder {
  private ctx: AudioContext | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private raf = 0;
  private speaking = false;
  private lastVoice = 0;
  private segStart = 0;
  private noiseFloor = 0.01;
  private stopped = false;

  constructor(
    private readonly stream: MediaStream,
    private readonly opts: SegmentRecorderOptions,
  ) {}

  start() {
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 1024;
    src.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const silenceMs = this.opts.silenceMs ?? 900;
    const maxMs = this.opts.maxMs ?? 25_000;

    const tick = () => {
      if (this.stopped) return;
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      this.opts.onLevel?.(Math.min(1, rms * 8));
      const now = performance.now();
      // Track background noise slowly, so a noisy room or call doesn't count as speech.
      if (!this.speaking) this.noiseFloor = this.noiseFloor * 0.98 + rms * 0.02;
      const isVoice = rms > Math.max(0.015, this.noiseFloor * 3);
      if (isVoice) {
        this.lastVoice = now;
        if (!this.speaking) this.begin(now);
      } else if (this.speaking && now - this.lastVoice > silenceMs) {
        this.end(now);
      }
      if (this.speaking && now - this.segStart > maxMs) {
        this.end(now);
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private begin(now: number) {
    this.speaking = true;
    this.segStart = now;
    this.chunks = [];
    const mime = pickMime();
    const rec = new MediaRecorder(
      this.stream,
      mime ? { mimeType: mime } : undefined,
    );
    const started = now;
    rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    rec.onstop = () => {
      const duration = performance.now() - started;
      // Ignore coughs and clicks.
      if (duration > 600 && this.chunks.length)
        this.opts.onSegment(
          new Blob(this.chunks, { type: rec.mimeType }),
          duration,
        );
    };
    rec.start();
    this.recorder = rec;
    this.opts.onSpeaking?.(true);
  }

  private end(_now: number) {
    this.speaking = false;
    if (this.recorder?.state === "recording") this.recorder.stop();
    this.recorder = null;
    this.opts.onSpeaking?.(false);
  }

  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    if (this.speaking) this.end(performance.now());
    this.ctx?.close();
    this.ctx = null;
  }
}

// ------------------------------------------------------------------ audio sources

export async function microphoneStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
}

/**
 * The patient's voice from the telehealth call. The doctor shares the call's
 * browser tab (or the screen, on Windows) with "share audio" ticked; only the
 * sound is kept.
 */
export async function callAudioStream(): Promise<MediaStream> {
  const display = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: true,
  });
  const audio = display.getAudioTracks();
  display.getVideoTracks().forEach((t) => t.stop());
  if (!audio.length) {
    throw new Error(
      'No call audio was shared. Share the browser tab of the video call and tick "Share tab audio".',
    );
  }
  return new MediaStream(audio);
}

export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

export async function blobToB64(blob: Blob): Promise<string> {
  return toB64(await blob.arrayBuffer());
}

export async function b64ToBlob(b64: string, type: string): Promise<Blob> {
  return new Blob([fromB64(b64)], { type });
}
