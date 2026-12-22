import type { LangCode, LangCodeOverrides } from "./languages";

export type Speaker = "doctor" | "patient";

export type TranslationSource =
  | "claude"
  | "google"
  | "memory"
  | "phrasebook"
  | "same-language"
  | "manual"
  /** The built-in example consultation. */
  | "example";

export type UtteranceStatus =
  /** Audio captured, waiting for speech-to-text (offline or in progress). */
  | "awaiting-transcription"
  /** Text known, waiting for translation (offline or in progress). */
  | "awaiting-translation"
  | "done"
  | "error";

export interface Utterance {
  id: string;
  speaker: Speaker;
  at: number;
  /** Language the words were spoken in. */
  lang: LangCode;
  /** What was said, in `lang`. Empty while awaiting transcription. */
  original: string;
  /** Language of `translation`: English for the patient, the patient's language for the doctor. */
  translationLang: LangCode;
  translation?: string;
  translationSource?: TranslationSource;
  /** Interpreter notes: ambiguity, idioms, words that need checking with the patient. */
  flags?: string[];
  status: UtteranceStatus;
  error?: string;
  /** Recording kept until it is transcribed (offline capture). */
  audioId?: string;
}

export interface Icd10Code {
  code: string;
  description: string;
}

export interface ClinicalNote {
  chiefComplaint: string;
  historyOfPresentingIllness: string;
  pertinentNegatives: string[];
  pastHistory: string;
  medications: string[];
  allergies: string[];
  socialHistory: string;
  vitals: string[];
  examination: string;
  assessment: string;
  differentials: string[];
  icd10: Icd10Code[];
  plan: string;
  prescriptions: string[];
  investigations: string[];
  referrals: string[];
  followUp: string;
  redFlags: string[];
  /** Plain-language instructions for the patient, in English. */
  patientInstructionsEn: string;
  /** The same instructions in the patient's language. */
  patientInstructionsTranslated: string;
  generatedBy: "ai" | "offline";
  generatedAt: number;
  /** The doctor has edited the note by hand; automatic refreshes leave it alone. */
  edited?: boolean;
}

export type DocumentKind =
  | "referral"
  | "sick-note"
  | "prescription"
  | "patient-letter"
  | "other";

export interface ConsultDocument {
  id: string;
  kind: DocumentKind;
  title: string;
  body: string;
  createdAt: number;
}

export interface AgentMessage {
  role: "user" | "assistant";
  text: string;
  at: number;
}

export interface Patient {
  name: string;
  idNumber: string;
  folderNumber: string;
  age: string;
  sex: "" | "female" | "male" | "other";
  /** Cellphone number, for sending translated messages. Stays on the device. */
  phone?: string;
}

/** How the doctor reaches the patient. */
export type Channel = "phone" | "video";

export interface Consultation {
  id: string;
  createdAt: number;
  updatedAt: number;
  endedAt?: number;
  patient: Patient;
  patientLang: LangCode;
  reason: string;
  utterances: Utterance[];
  note: ClinicalNote | null;
  documents: ConsultDocument[];
  agentChat: AgentMessage[];
  status: "active" | "completed";
  /** Missing on consultations made before phone calls were supported: video. */
  channel?: Channel;
}

export type SttEngine = "webspeech" | "google" | "openai-compatible" | "typing";
export type TranslateEngine = "claude" | "google";
export type CaptureMode = "push-to-talk" | "two-channel";

export interface Settings {
  doctorName: string;
  practiceName: string;
  practiceNumber: string;
  hpcsaNumber: string;
  defaultPatientLang: LangCode;

  anthropicApiKey: string;
  claudeModel: string;
  googleApiKey: string;
  /** Microsoft Azure AI Speech, for South African voices. */
  azureSpeechKey: string;
  azureSpeechRegion: string;
  /** Preferred voice for reading to the patient. */
  voiceGender: "female" | "male";
  /** Botlhale AI connection (South African voices): its long-lived refresh token. */
  botlhaleRefreshToken: string;
  botlhaleEmail: string;
  sttEngine: SttEngine;
  openaiSttUrl: string;
  openaiSttKey: string;
  openaiSttModel: string;
  translateEngine: TranslateEngine;
  captureMode: CaptureMode;
  /** How consultations usually happen; preselected for each new one. */
  defaultChannel: Channel;
  langOverrides: LangCodeOverrides;
  /**
   * Languages the browser's own recognition handles badly or not at all: with
   * browser recognition chosen, these are recorded and sent to Google (or the
   * transcription server) instead, when one is set up.
   */
  cloudSttLangs: LangCode[];

  /** Speak the doctor's translated words aloud in the patient's language. */
  speakTranslations: boolean;
  /** Refresh the AI note after this many new lines (0 = only on demand / at the end). */
  autoNoteEvery: number;
  /** The doctor's access code from the practice, for the practice's AI and voices. */
  accessCode: string;
  /** Lock the app after this many minutes idle (0 = never). Needs a PIN. */
  autoLockMinutes: number;
}

export const DEFAULT_SETTINGS: Settings = {
  doctorName: "",
  practiceName: "",
  practiceNumber: "",
  hpcsaNumber: "",
  defaultPatientLang: "zu",
  anthropicApiKey: "",
  claudeModel: "claude-opus-5-5",
  googleApiKey: "",
  azureSpeechKey: "",
  azureSpeechRegion: "southafricanorth",
  voiceGender: "female",
  botlhaleRefreshToken: "",
  botlhaleEmail: "",
  sttEngine: "webspeech",
  openaiSttUrl: "",
  openaiSttKey: "",
  openaiSttModel: "whisper-1",
  translateEngine: "claude",
  captureMode: "push-to-talk",
  defaultChannel: "phone",
  langOverrides: {},
  cloudSttLangs: ["xh", "st", "tn", "nso", "ts", "ve", "ss", "nr"],
  speakTranslations: true,
  // The AI note is written at the end (the offline draft fills in live):
  // rewriting it during the call is most of a consultation's AI cost.
  autoNoteEvery: 0,
  accessCode: "",
  autoLockMinutes: 10,
};

export function emptyNote(
  generatedBy: ClinicalNote["generatedBy"],
): ClinicalNote {
  return {
    chiefComplaint: "",
    historyOfPresentingIllness: "",
    pertinentNegatives: [],
    pastHistory: "",
    medications: [],
    allergies: [],
    socialHistory: "",
    vitals: [],
    examination: "",
    assessment: "",
    differentials: [],
    icd10: [],
    plan: "",
    prescriptions: [],
    investigations: [],
    referrals: [],
    followUp: "",
    redFlags: [],
    patientInstructionsEn: "",
    patientInstructionsTranslated: "",
    generatedBy,
    generatedAt: Date.now(),
  };
}

export function newId(): string {
  return crypto.randomUUID();
}

/** The doctor's name for signing, or a blank to fill in when none is set. */
export function signName(s: Pick<Settings, "doctorName">): string {
  return s.doctorName.trim() || "[doctor's name]";
}
