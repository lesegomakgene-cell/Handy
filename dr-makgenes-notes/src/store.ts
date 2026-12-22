import { create } from "zustand";
import * as db from "./lib/db";
import { createLock, unlock as unlockWith } from "./lib/crypto";
import type { LangCode } from "./lib/languages";
import { lang } from "./lib/languages";
import type {
  Channel,
  ClinicalNote,
  Consultation,
  ConsultDocument,
  Icd10Code,
  Patient,
  Settings,
  Speaker,
  TranslationSource,
  Utterance,
} from "./lib/types";
import { DEFAULT_SETTINGS, newId } from "./lib/types";
import { sampleConsultation } from "./lib/sample";
import {
  fetchHosted,
  HOSTED,
  NO_HOSTED,
  setAccessCode,
  type HostedServices,
} from "./lib/hosted";

const HOSTED_FIELDS = {
  claude: "anthropicApiKey",
  google: "googleApiKey",
  azure: "azureSpeechKey",
} as const;

/** Uses the practice's keys wherever the doctor has none of their own. */
export function withHosted(s: Settings, hosted: HostedServices): Settings {
  const out = { ...s };
  // With doctor accounts, the practice's services need the doctor's code.
  if (hosted.accounts && !s.accessCode.trim()) return out;
  for (const [service, field] of Object.entries(HOSTED_FIELDS))
    if (hosted[service as keyof HostedServices] && !out[field])
      out[field] = HOSTED;
  return out;
}

/** What is saved on the device: never the marker, only the doctor's own keys. */
export function withoutHosted(s: Settings): Settings {
  const out = { ...s };
  for (const field of Object.values(HOSTED_FIELDS))
    if (out[field] === HOSTED) out[field] = "";
  return out;
}
import {
  STARTER_PHRASES,
  memoryKey,
  normalise,
  phraseToEnglish,
  type Phrase,
} from "./lib/phrasebook";
import {
  agentTurn,
  claudeNote,
  claudeTranslate,
  describeAiError,
  type TranslationResult,
} from "./lib/ai";
import { googleTranslate, transcribe } from "./lib/cloud";
import { b64ToBlob, blobToB64 } from "./lib/speech";
import { speakTranslation } from "./lib/tts";
import { buildOfflineNote } from "./lib/localNotes";

export type View =
  | { name: "home" }
  | { name: "consult"; id: string }
  | { name: "settings" }
  | { name: "phrasebook" }
  | { name: "check" };

export interface Toast {
  id: string;
  kind: "info" | "error";
  text: string;
}

interface MemoryEntry {
  translation: string;
  source: TranslationSource;
  at: number;
}

interface StoredAudio {
  b64: string;
  type: string;
}

export const CAPTION_CHANNEL = "dmn-captions";
export type CaptionMessage =
  | {
      type: "caption";
      speaker: Speaker;
      text: string;
      original: string;
      lang: LangCode;
      at: number;
    }
  | { type: "session"; patientLang: LangCode; doctorName: string }
  | { type: "clear" };

interface State {
  ready: boolean;
  locked: boolean;
  hasPin: boolean;
  online: boolean;
  view: View;
  settings: Settings;
  consultations: Record<string, Consultation>;
  phrases: Phrase[];
  toasts: Toast[];
  /** Consultations whose AI note is being written. */
  notesInFlight: Record<string, boolean>;
  agentBusy: Record<string, boolean>;

  init(): Promise<void>;
  unlock(pin: string): Promise<boolean>;
  lock(): void;
  setPin(pin: string | null): Promise<void>;
  wipe(): Promise<void>;

  go(view: View): void;
  toast(text: string, kind?: Toast["kind"]): void;
  dismissToast(id: string): void;
  setOnline(online: boolean): void;

  saveSettings(patch: Partial<Settings>): Promise<void>;
  /** True on a device that has never been set up: shows the welcome. */
  firstRun: boolean;
  /** What the website provides (keys, doctor accounts). */
  hosted: HostedServices;
  /** Saves the doctor's details from the welcome, optionally with an example consultation. */
  finishWelcome(patch: Partial<Settings>, withSample: boolean): Promise<void>;

  startConsultation(
    patient: Patient,
    patientLang: LangCode,
    reason: string,
    channel?: Channel,
  ): string;
  updateConsultation(id: string, fn: (c: Consultation) => void): void;
  deleteConsultation(id: string): Promise<void>;
  endConsultation(id: string): Promise<void>;

  addSpeech(id: string, speaker: Speaker, text: string): void;
  addRecording(id: string, speaker: Speaker, audio: Blob): Promise<void>;
  retryUtterance(id: string, uid: string): void;
  editUtterance(
    id: string,
    uid: string,
    patch: Partial<Pick<Utterance, "original" | "translation">>,
  ): void;
  useTranslation(
    id: string,
    uid: string,
    translation: string,
    source: TranslationSource,
  ): void;
  removeUtterance(id: string, uid: string): void;
  syncPending(): Promise<void>;

  generateNote(id: string, opts?: { force?: boolean }): Promise<void>;
  setNote(id: string, note: ClinicalNote, edited: boolean): void;
  askAgent(id: string, message: string): Promise<void>;

  savePhrase(p: Phrase): Promise<void>;
  deletePhrase(id: string): Promise<void>;
  translateNow(
    text: string,
    from: LangCode,
    to: LangCode,
    speaker: Speaker,
    recent?: Utterance[],
  ): Promise<{
    text: string;
    source: TranslationSource;
    flags: string[];
  } | null>;
}

const channel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel(CAPTION_CHANNEL)
    : null;
export function broadcast(msg: CaptionMessage) {
  channel?.postMessage(msg);
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const inFlight = new Set<string>();
const sinceNote = new Map<string, number>();
const noVoiceWarned = new Set<string>();

function aiReady(s: Settings) {
  return (
    !!s.anthropicApiKey || (s.translateEngine === "google" && !!s.googleApiKey)
  );
}

function isNetworkError(e: unknown): boolean {
  const msg = describeAiError(e);
  return /No connection|Failed to fetch|NetworkError|network/i.test(msg);
}

export const useStore = create<State>((set, get) => {
  async function loadAll() {
    const [stored, hosted] = await Promise.all([
      db.get<Partial<Settings>>("kv", "settings"),
      fetchHosted(),
    ]);
    const settings = withHosted({ ...DEFAULT_SETTINGS, ...stored }, hosted);
    setAccessCode(settings.accessCode);
    const list = await db.all<Consultation>("consultations");
    const consultations = Object.fromEntries(list.map((c) => [c.id, c]));
    const storedPhrases = await db.all<Phrase>("phrases");
    const byId = new Map(STARTER_PHRASES.map((p) => [p.id, p]));
    for (const p of storedPhrases) byId.set(p.id, p);
    set({
      settings,
      consultations,
      firstRun: !stored && list.length === 0,
      hosted,
      phrases: [...byId.values()],
      ready: true,
      locked: false,
    });
    void get().syncPending();
  }

  /** Writes any debounced saves now. */
  function flushSaves() {
    for (const [id, t] of saveTimers) {
      clearTimeout(t);
      const c = get().consultations[id];
      if (c) void db.put("consultations", id, c);
    }
    saveTimers.clear();
  }

  function persist(id: string) {
    clearTimeout(saveTimers.get(id));
    saveTimers.set(
      id,
      setTimeout(() => {
        const c = get().consultations[id];
        if (c)
          void db
            .put("consultations", id, c)
            .catch((e) =>
              get().toast(`Could not save: ${describeAiError(e)}`, "error"),
            );
      }, 250),
    );
  }

  function patchUtterance(id: string, uid: string, patch: Partial<Utterance>) {
    get().updateConsultation(id, (c) => {
      const u = c.utterances.find((x) => x.id === uid);
      if (u) Object.assign(u, patch);
    });
  }

  async function translate(
    text: string,
    from: LangCode,
    to: LangCode,
    speaker: Speaker,
    recent: Utterance[],
  ): Promise<{
    text: string;
    source: TranslationSource;
    flags: string[];
  } | null> {
    const s = get().settings;
    if (from === to) return { text, source: "same-language", flags: [] };
    const key = memoryKey(from, to, text);
    const remembered = await db
      .get<MemoryEntry>("memory", key)
      .catch(() => undefined);
    if (remembered)
      return { text: remembered.translation, source: "memory", flags: [] };

    // Phrasebook, both directions.
    const phrases = get().phrases;
    if (from === "en") {
      const p = phrases.find(
        (x) => normalise(x.en) === normalise(text) && x.t[to],
      );
      if (p)
        return {
          text: p.t[to]!,
          source: "phrasebook",
          flags: p.verified[to]
            ? []
            : [`Offline phrase not yet checked by a ${lang(to).name} speaker.`],
        };
    } else if (to === "en") {
      const m = phraseToEnglish(text, from, phrases);
      if (m) return { text: m.text, source: "phrasebook", flags: [] };
    }

    if (!get().online) return null;
    let result: TranslationResult;
    let source: TranslationSource;
    if (s.translateEngine === "google" && s.googleApiKey) {
      result = {
        translation: await googleTranslate(s, text, from, to),
        flags: [],
      };
      source = "google";
    } else {
      result = await claudeTranslate(s, text, from, to, speaker, recent);
      source = "claude";
    }
    await db
      .put("memory", key, {
        translation: result.translation,
        source,
        at: Date.now(),
      } satisfies MemoryEntry)
      .catch(() => {});
    return { text: result.translation, source, flags: result.flags };
  }

  /** Moves one utterance as far through transcribe → translate as the network allows. */
  async function process(id: string, uid: string) {
    const flightKey = `${id}/${uid}`;
    if (inFlight.has(flightKey)) return;
    inFlight.add(flightKey);
    try {
      let c = get().consultations[id];
      let u = c?.utterances.find((x) => x.id === uid);
      if (!c || !u) return;
      const s = get().settings;

      if (u.status === "awaiting-transcription" && u.audioId) {
        // A transcription server on the practice network works without the internet.
        if (!get().online && s.sttEngine !== "openai-compatible") return;
        const stored = await db.get<StoredAudio>("audio", u.audioId);
        if (!stored) {
          patchUtterance(id, uid, {
            status: "error",
            error: "The recording is missing.",
          });
          return;
        }
        try {
          const text = await transcribe(
            s,
            await b64ToBlob(stored.b64, stored.type),
            u.lang,
          );
          if (!text) {
            get().removeUtterance(id, uid);
            return;
          }
          patchUtterance(id, uid, {
            original: text,
            status: "awaiting-translation",
            error: undefined,
          });
          await db.del("audio", u.audioId);
          patchUtterance(id, uid, { audioId: undefined });
        } catch (e) {
          if (!isNetworkError(e))
            patchUtterance(id, uid, {
              status: "error",
              error: e instanceof Error ? e.message : String(e),
            });
          return;
        }
      }

      c = get().consultations[id];
      u = c?.utterances.find((x) => x.id === uid);
      if (!c || !u || u.status !== "awaiting-translation") return;

      const recent = c.utterances
        .slice(0, c.utterances.indexOf(u))
        .filter((x) => x.status === "done");
      try {
        const r = await translate(
          u.original,
          u.lang,
          u.translationLang,
          u.speaker,
          recent,
        );
        if (!r) return; // offline: stays queued
        patchUtterance(id, uid, {
          translation: r.text,
          translationSource: r.source,
          flags: r.flags,
          status: "done",
          error: undefined,
        });
        onTranslated(id, uid);
      } catch (e) {
        if (isNetworkError(e)) return;
        patchUtterance(id, uid, { status: "error", error: describeAiError(e) });
      }
    } finally {
      inFlight.delete(flightKey);
    }
  }

  function onTranslated(id: string, uid: string) {
    const c = get().consultations[id];
    const u = c?.utterances.find((x) => x.id === uid);
    if (!c || !u || !u.translation) return;
    const s = get().settings;
    // The patient's screen shows the doctor's words in their language, and the patient's own words back.
    broadcast({
      type: "caption",
      speaker: u.speaker,
      text: u.speaker === "doctor" ? u.translation : u.original,
      original: u.speaker === "doctor" ? u.original : u.translation,
      lang: c.patientLang,
      at: u.at,
    });
    if (u.speaker === "doctor" && c.status === "active") {
      const say = async () => {
        if (!s.speakTranslations)
          throw new Error("Reading aloud is off (Settings).");
        await speakTranslation(u.translation!, u.translationLang, s);
      };
      say().catch((e: Error) => {
        // On a phone call the patient can't see a screen: if the laptop can't
        // say it either, the doctor must send it. Say why once per consultation.
        if (c.channel !== "phone" || noVoiceWarned.has(id)) return;
        noVoiceWarned.add(id);
        get().toast(
          `${e.message} Meanwhile, use the WhatsApp or SMS button on your line to send your words to the patient.`,
        );
      });
    }

    const n = (sinceNote.get(id) ?? 0) + 1;
    sinceNote.set(id, n);
    if (
      s.autoNoteEvery > 0 &&
      n >= s.autoNoteEvery &&
      get().online &&
      s.anthropicApiKey &&
      !c.note?.edited
    ) {
      sinceNote.set(id, 0);
      void get().generateNote(id);
    }
  }

  return {
    ready: false,
    firstRun: false,
    hosted: NO_HOSTED,
    locked: false,
    hasPin: false,
    online: typeof navigator === "undefined" ? true : navigator.onLine,
    view: { name: "home" },
    settings: DEFAULT_SETTINGS,
    consultations: {},
    phrases: STARTER_PHRASES,
    toasts: [],
    notesInFlight: {},
    agentBusy: {},

    async init() {
      const lockRecord = await db.getLockRecord();
      if (lockRecord) {
        set({ hasPin: true, locked: true, ready: true });
        return;
      }
      await loadAll();
    },

    async unlock(pin) {
      const record = await db.getLockRecord();
      if (!record) return true;
      const key = await unlockWith(pin, record);
      if (!key) return false;
      db.setActiveKey(key);
      await loadAll();
      return true;
    },

    lock() {
      if (!get().hasPin) return;
      // Flush pending saves first, while the key is still in memory.
      flushSaves();
      void db.flush().then(() => {
        db.setActiveKey(null);
        set({
          locked: true,
          consultations: {},
          settings: DEFAULT_SETTINGS,
          view: { name: "home" },
        });
      });
    },

    async setPin(pin) {
      flushSaves();
      if (pin) {
        const { record, key } = await createLock(pin);
        await db.rekeyAll(key);
        await db.setLockRecord(record);
        set({ hasPin: true });
        get().toast("PIN set. Patient data on this device is now encrypted.");
      } else {
        await db.rekeyAll(null);
        await db.setLockRecord(null);
        set({ hasPin: false });
        get().toast("PIN removed. Data is no longer encrypted.");
      }
    },

    async wipe() {
      await db.wipeEverything();
      db.setActiveKey(null);
      setAccessCode("");
      set({
        consultations: {},
        // The practice's services stay available to the next doctor.
        settings: withHosted(DEFAULT_SETTINGS, get().hosted),
        phrases: STARTER_PHRASES,
        hasPin: false,
        locked: false,
        firstRun: true,
        view: { name: "home" },
      });
    },

    go(view) {
      set({ view });
    },

    toast(text, kind = "info") {
      const id = newId();
      set({ toasts: [...get().toasts, { id, kind, text }] });
      setTimeout(() => get().dismissToast(id), kind === "error" ? 9000 : 4500);
    },

    dismissToast(id) {
      set({ toasts: get().toasts.filter((t) => t.id !== id) });
    },

    setOnline(online) {
      const was = get().online;
      set({ online });
      if (online && !was) {
        get().toast("Back online: catching up on queued translations.");
        void get().syncPending();
      }
    },

    async saveSettings(patch) {
      const before = get().settings;
      let settings = { ...before, ...patch };
      if (settings.accessCode !== before.accessCode) {
        setAccessCode(settings.accessCode);
        // A new code may open (or close) the practice's services.
        settings = withHosted(withoutHosted(settings), get().hosted);
      }
      set({ settings });
      await db.put("kv", "settings", withoutHosted(settings));
    },

    async finishWelcome(patch, withSample) {
      await get().saveSettings(patch);
      if (withSample) {
        const c = sampleConsultation();
        set({ consultations: { ...get().consultations, [c.id]: c } });
        persist(c.id);
      }
      set({ firstRun: false });
    },

    startConsultation(patient, patientLang, reason, channel) {
      const id = newId();
      const now = Date.now();
      const c: Consultation = {
        id,
        createdAt: now,
        updatedAt: now,
        patient,
        patientLang,
        reason,
        utterances: [],
        note: null,
        documents: [],
        agentChat: [],
        status: "active",
        channel: channel ?? get().settings.defaultChannel,
      };
      set({
        consultations: { ...get().consultations, [id]: c },
        view: { name: "consult", id },
      });
      persist(id);
      broadcast({
        type: "session",
        patientLang,
        doctorName: get().settings.doctorName,
      });
      return id;
    },

    updateConsultation(id, fn) {
      const current = get().consultations[id];
      if (!current) return;
      const next = structuredClone(current);
      fn(next);
      next.updatedAt = Date.now();
      set({ consultations: { ...get().consultations, [id]: next } });
      persist(id);
    },

    async deleteConsultation(id) {
      const c = get().consultations[id];
      for (const u of c?.utterances ?? [])
        if (u.audioId) await db.del("audio", u.audioId);
      const { [id]: _gone, ...rest } = get().consultations;
      set({ consultations: rest });
      await db.del("consultations", id);
    },

    async endConsultation(id) {
      get().updateConsultation(id, (c) => {
        c.status = "completed";
        c.endedAt = Date.now();
      });
      broadcast({ type: "clear" });
      const s = get().settings;
      const c = get().consultations[id];
      if (c && !c.note?.edited) {
        if (get().online && s.anthropicApiKey)
          await get().generateNote(id, { force: true });
        else get().setNote(id, buildOfflineNote(c).note, false);
      }
    },

    addSpeech(id, speaker, text) {
      const c = get().consultations[id];
      if (!c || !text.trim()) return;
      const u: Utterance = {
        id: newId(),
        speaker,
        at: Date.now(),
        lang: speaker === "doctor" ? "en" : c.patientLang,
        original: text.trim(),
        translationLang: speaker === "doctor" ? c.patientLang : "en",
        status: "awaiting-translation",
      };
      get().updateConsultation(id, (x) => x.utterances.push(u));
      void process(id, u.id);
    },

    async addRecording(id, speaker, audio) {
      const c = get().consultations[id];
      if (!c) return;
      const audioId = newId();
      await db.put("audio", audioId, {
        b64: await blobToB64(audio),
        type: audio.type,
      } satisfies StoredAudio);
      const u: Utterance = {
        id: newId(),
        speaker,
        at: Date.now(),
        lang: speaker === "doctor" ? "en" : c.patientLang,
        original: "",
        translationLang: speaker === "doctor" ? c.patientLang : "en",
        status: "awaiting-transcription",
        audioId,
      };
      get().updateConsultation(id, (x) => x.utterances.push(u));
      void process(id, u.id);
    },

    retryUtterance(id, uid) {
      const u = get().consultations[id]?.utterances.find((x) => x.id === uid);
      if (!u) return;
      patchUtterance(id, uid, {
        status:
          u.audioId && !u.original
            ? "awaiting-transcription"
            : "awaiting-translation",
        error: undefined,
      });
      void process(id, uid);
    },

    editUtterance(id, uid, patch) {
      const u = get().consultations[id]?.utterances.find((x) => x.id === uid);
      if (!u) return;
      if (patch.original !== undefined && patch.original !== u.original) {
        // A corrected line is translated again.
        patchUtterance(id, uid, {
          original: patch.original,
          translation: undefined,
          flags: [],
          status: "awaiting-translation",
        });
        void process(id, uid);
      }
      if (patch.translation !== undefined) {
        patchUtterance(id, uid, {
          translation: patch.translation,
          translationSource: "manual",
          status: "done",
        });
        const c = get().consultations[id];
        // The doctor's correction is remembered for next time.
        void db.put(
          "memory",
          memoryKey(u.lang, u.translationLang, patch.original ?? u.original),
          {
            translation: patch.translation,
            source: "manual",
            at: Date.now(),
          } satisfies MemoryEntry,
        );
        if (c) onTranslated(id, uid);
      }
    },

    useTranslation(id, uid, translation, source) {
      patchUtterance(id, uid, {
        translation,
        translationSource: source,
        status: "done",
        error: undefined,
      });
      onTranslated(id, uid);
    },

    removeUtterance(id, uid) {
      const u = get().consultations[id]?.utterances.find((x) => x.id === uid);
      if (u?.audioId) void db.del("audio", u.audioId);
      get().updateConsultation(id, (c) => {
        c.utterances = c.utterances.filter((x) => x.id !== uid);
      });
    },

    async syncPending() {
      if (!get().online) return;
      const s = get().settings;
      for (const c of Object.values(get().consultations)) {
        const pending = c.utterances.filter(
          (u) =>
            u.status === "awaiting-transcription" ||
            u.status === "awaiting-translation",
        );
        for (const u of pending) await process(c.id, u.id);
        // A consult finished offline gets its AI note now.
        const after = get().consultations[c.id];
        if (
          pending.length &&
          after &&
          after.status === "completed" &&
          s.anthropicApiKey &&
          !after.note?.edited &&
          after.note?.generatedBy !== "ai"
        ) {
          await get().generateNote(c.id, { force: true });
        }
      }
    },

    async generateNote(id, opts) {
      const s = get().settings;
      const c = get().consultations[id];
      if (!c || get().notesInFlight[id]) return;
      if (c.note?.edited && !opts?.force) return;
      if (!get().online || !s.anthropicApiKey) {
        get().setNote(id, buildOfflineNote(c).note, false);
        if (opts?.force)
          get().toast(
            get().online
              ? "No Anthropic key: made the offline note."
              : "Offline: made the offline note. The AI note follows when you're back online.",
          );
        return;
      }
      set({ notesInFlight: { ...get().notesInFlight, [id]: true } });
      try {
        const note = await claudeNote(s, c);
        get().setNote(id, note, false);
        sinceNote.set(id, 0);
      } catch (e) {
        get().toast(
          `AI note: ${describeAiError(e)} Showing the offline note.`,
          "error",
        );
        if (!get().consultations[id]?.note)
          get().setNote(id, buildOfflineNote(c).note, false);
      } finally {
        set({ notesInFlight: { ...get().notesInFlight, [id]: false } });
      }
    },

    setNote(id, note, edited) {
      get().updateConsultation(id, (c) => {
        c.note = { ...note, edited: edited || undefined };
      });
    },

    async askAgent(id, message) {
      const c = get().consultations[id];
      if (!c || !message.trim()) return;
      const s = get().settings;
      get().updateConsultation(id, (x) =>
        x.agentChat.push({ role: "user", text: message, at: Date.now() }),
      );
      if (!get().online) {
        get().updateConsultation(id, (x) =>
          x.agentChat.push({
            role: "assistant",
            text: "I need the internet to help. Your request is saved here; ask again when you're back online.",
            at: Date.now(),
          }),
        );
        return;
      }
      set({ agentBusy: { ...get().agentBusy, [id]: true } });
      try {
        // The note the agent edits starts from the current note, or the offline draft.
        if (!get().consultations[id]?.note)
          get().setNote(id, buildOfflineNote(c).note, false);
        const reply = await agentTurn(
          s,
          get().consultations[id]!,
          message,
          {
            setNoteField: (field, value) =>
              get().updateConsultation(id, (x) => {
                if (x.note)
                  (x.note as unknown as Record<string, unknown>)[field] = value;
                if (x.note) x.note.edited = true;
              }),
            setIcd10: (codes: Icd10Code[]) =>
              get().updateConsultation(id, (x) => {
                if (x.note) x.note.icd10 = codes;
              }),
            saveDocument: (doc: ConsultDocument) =>
              get().updateConsultation(id, (x) => x.documents.push(doc)),
          },
          async (text) => {
            const cc = get().consultations[id]!;
            const r = await translate(
              text,
              "en",
              cc.patientLang,
              "doctor",
              cc.utterances,
            );
            return { translation: r?.text ?? "", flags: r?.flags ?? [] };
          },
        );
        get().updateConsultation(id, (x) =>
          x.agentChat.push({ role: "assistant", text: reply, at: Date.now() }),
        );
      } catch (e) {
        get().updateConsultation(id, (x) =>
          x.agentChat.push({
            role: "assistant",
            text: describeAiError(e),
            at: Date.now(),
          }),
        );
      } finally {
        set({ agentBusy: { ...get().agentBusy, [id]: false } });
      }
    },

    async savePhrase(p) {
      const phrases = get().phrases.some((x) => x.id === p.id)
        ? get().phrases.map((x) => (x.id === p.id ? p : x))
        : [...get().phrases, p];
      set({ phrases });
      await db.put("phrases", p.id, p);
      // Verified phrases also go into translation memory, both directions.
      for (const [code, text] of Object.entries(p.t) as [LangCode, string][]) {
        if (!text || !p.verified[code]) continue;
        await db.put("memory", memoryKey("en", code, p.en), {
          translation: text,
          source: "phrasebook",
          at: Date.now(),
        } satisfies MemoryEntry);
        await db.put("memory", memoryKey(code, "en", text), {
          translation: p.en,
          source: "phrasebook",
          at: Date.now(),
        } satisfies MemoryEntry);
      }
    },

    async deletePhrase(id) {
      set({ phrases: get().phrases.filter((p) => p.id !== id) });
      await db.del("phrases", id);
    },

    async translateNow(text, from, to, speaker, recent = []) {
      try {
        return await translate(text, from, to, speaker, recent);
      } catch (e) {
        get().toast(describeAiError(e), "error");
        return null;
      }
    },
  };
});

export { aiReady };
