/**
 * Claude: live medical interpreting, the clinical note, and the in-app agent.
 *
 * Calls go straight from this device to the Anthropic API with the doctor's own
 * key: there is no server in between. The patient's name, ID and folder number
 * are never sent; the model sees only the conversation and clinical details.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { LangCode } from "./languages";
import { lang } from "./languages";
import type {
  ClinicalNote,
  Consultation,
  ConsultDocument,
  DocumentKind,
  Icd10Code,
  Settings,
  Utterance,
} from "./types";
import { emptyNote, newId } from "./types";
import { accountMessage, HOSTED, hostedUrl } from "./hosted";

const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export class AiUnavailable extends Error {}

function client(s: Settings): Anthropic {
  if (!s.anthropicApiKey)
    throw new AiUnavailable(
      "Add your Anthropic API key in Settings to use the AI.",
    );
  const hosted = s.anthropicApiKey === HOSTED;
  return new Anthropic({
    apiKey: s.anthropicApiKey,
    // The practice's key: requests go through the website, which adds it.
    ...(hosted ? { baseURL: hostedUrl("anthropic") } : {}),
    dangerouslyAllowBrowser: true,
    maxRetries: 2,
  });
}

/** Turns SDK errors into one line a doctor can act on. */
export function describeAiError(e: unknown): string {
  if (e instanceof AiUnavailable) return e.message;
  if (e instanceof Anthropic.APIError) {
    const account = accountMessage(e.error);
    if (account) return account;
  }
  if (e instanceof Anthropic.AuthenticationError)
    return "The Anthropic API key was rejected. Check it in Settings.";
  if (e instanceof Anthropic.PermissionDeniedError)
    return "This API key may not use that model. Pick another model in Settings.";
  if (e instanceof Anthropic.RateLimitError)
    return "The AI is busy (rate limit). It will retry; you can keep talking.";
  if (e instanceof Anthropic.APIConnectionError)
    return "No connection to the AI. Working offline.";
  if (e instanceof Anthropic.APIError)
    return `AI error ${e.status ?? ""}: ${e.message}`.trim();
  return e instanceof Error ? e.message : String(e);
}

function textOf(content: Anthropic.Beta.BetaContentBlock[]): string {
  return content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
}

type StreamParams = Parameters<Anthropic["beta"]["messages"]["stream"]>[0];

/**
 * How much of the request the API accepted last time. A live consultation
 * can't stop because one optional parameter is rejected, so a 400 steps down:
 *   0: everything (server-side refusal fallback, effort, structured output, strict tools)
 *   1: without the fallback beta
 *   2: a plain request: no effort, prompt caching or strict tools, and JSON
 *      asked for in the instructions instead of structured output
 * Once a level works it is used for the rest of the session.
 */
let compatLevel = 0;
export function resetCompatLevel() {
  compatLevel = 0;
}

function atLevel(
  p: StreamParams,
  level: number,
  schema?: object,
): StreamParams {
  if (level === 0) return p;
  const {
    betas: _b,
    fallbacks: _f,
    ...rest
  } = p as StreamParams & {
    fallbacks?: unknown;
  };
  if (level === 1) return rest as StreamParams;
  const system = (Array.isArray(p.system) ? p.system : [])
    .map((b) => ("text" in b ? b.text : ""))
    .join("\n\n");
  return {
    model: p.model,
    max_tokens: p.max_tokens,
    messages: p.messages,
    system: schema
      ? `${system}\n\nReply with only a JSON object, no other text, that matches this JSON schema:\nJSON_SCHEMA: ${JSON.stringify(schema)}`
      : system,
    ...(p.tools
      ? {
          tools: p.tools.map((t) => {
            const { strict: _s, ...plain } = t as Anthropic.Beta.BetaTool;
            return plain;
          }),
        }
      : {}),
  } as StreamParams;
}

function shouldStepDown(e: unknown): boolean {
  return e instanceof Anthropic.BadRequestError;
}

async function send(
  s: Settings,
  params: StreamParams,
  schema?: object,
): Promise<Anthropic.Beta.BetaMessage> {
  const api = client(s);
  let last: unknown;
  for (let level = compatLevel; level <= 2; level++) {
    try {
      const res = await api.beta.messages
        .stream(atLevel(params, level, schema))
        .finalMessage();
      if (level !== compatLevel) {
        console.warn(
          `Claude request accepted at compatibility level ${level} after:`,
          last,
        );
        compatLevel = level;
      }
      return res;
    } catch (e) {
      last = e;
      if (!shouldStepDown(e)) throw e;
    }
  }
  throw last;
}

/** The JSON object in a reply, with or without a ```json fence around it. */
export function parseJsonReply<T>(text: string): T {
  const t = text.trim();
  try {
    return JSON.parse(t) as T;
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1)) as T;
    throw new Error("The AI's answer was not in the expected form. Try again.");
  }
}

interface StructuredRequest {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  effort: "low" | "medium" | "high";
  maxTokens: number;
}

async function structured<T>(s: Settings, req: StructuredRequest): Promise<T> {
  const res = await send(
    s,
    {
      model: s.claudeModel,
      max_tokens: req.maxTokens,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      system: [
        {
          type: "text",
          text: req.system,
          cache_control: { type: "ephemeral" },
        },
      ],
      output_config: {
        effort: req.effort,
        format: { type: "json_schema", schema: req.schema },
      },
      messages: [{ role: "user", content: req.user }],
    },
    req.schema,
  );
  if (res.stop_reason === "refusal")
    throw new Error(
      "The AI declined this request. Please write this part by hand.",
    );
  if (res.stop_reason === "max_tokens")
    throw new Error("The AI's answer was cut off. Try again.");
  return parseJsonReply<T>(textOf(res.content));
}

// ---------------------------------------------------------------- interpreting

const INTERPRETER_SYSTEM = `You are a professional medical interpreter working live in a South African telehealth consultation between a doctor and a patient. South Africa's official languages are English, Afrikaans, isiZulu, isiXhosa, Sesotho, Setswana, Sepedi (Sesotho sa Leboa), Xitsonga, Tshivenda, siSwati and isiNdebele.

Translate the one line you are given, from the source language into the target language, as a skilled interpreter would say it.

Rules:
- Translate faithfully and completely. Keep the speaker's first person ("I have pain" stays "I have pain"). Do not answer, summarise, advise or add anything.
- Keep medicine names, doses, numbers, dates and times exactly.
- When the doctor speaks to the patient: use the plain, respectful, everyday register a patient in South Africa would use, not obscure clinical words. Where the language has no common word for a medical term, keep the term and add a short plain explanation.
- When the patient speaks to the doctor: give clear clinical English. Render idioms and culturally specific expressions of illness by their meaning.
- The line comes from speech recognition and may contain mis-heard words or a mix of languages (code-switching is normal). Translate the most likely meaning.
- Use "flags" for anything the doctor must know about the interpreting: a word that is ambiguous, an idiom whose literal meaning differs, text that looks mis-heard, or a symptom description that needs clarifying. Each flag is one short sentence in English. Leave "flags" empty when there is nothing to flag.`;

const TRANSLATION_SCHEMA = {
  type: "object",
  properties: {
    translation: { type: "string" },
    flags: { type: "array", items: { type: "string" } },
  },
  required: ["translation", "flags"],
  additionalProperties: false,
};

export interface TranslationResult {
  translation: string;
  flags: string[];
}

function speakerLabel(u: Pick<Utterance, "speaker">): string {
  return u.speaker === "doctor" ? "DOCTOR" : "PATIENT";
}

export async function claudeTranslate(
  s: Settings,
  text: string,
  from: LangCode,
  to: LangCode,
  speaker: Utterance["speaker"],
  recent: Utterance[],
): Promise<TranslationResult> {
  const context = recent
    .slice(-6)
    .map(
      (u) =>
        `${speakerLabel(u)}: ${u.lang === "en" ? u.original : (u.translationLang === "en" && u.translation) || u.original}`,
    )
    .join("\n");
  const user = `${context ? `Recent conversation, for context only (do not translate):\n${context}\n\n` : ""}Speaker: ${speaker === "doctor" ? "the doctor" : "the patient"}
Source language: ${lang(from).name}
Target language: ${lang(to).name}
Line to translate:
${text}`;
  return structured<TranslationResult>(s, {
    system: INTERPRETER_SYSTEM,
    user,
    schema: TRANSLATION_SCHEMA,
    effort: "low",
    maxTokens: 4000,
  });
}

// ---------------------------------------------------------------- the clinical note

export function transcriptFor(c: Consultation): string {
  const start = c.utterances[0]?.at ?? c.createdAt;
  return c.utterances
    .filter((u) => u.original || u.translation)
    .map((u) => {
      const secs = Math.max(0, Math.round((u.at - start) / 1000));
      const t = `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;
      if (u.lang === "en")
        return `[${t}] ${speakerLabel(u)} (English): ${u.original}`;
      const en =
        u.translationLang === "en" && u.translation
          ? ` | English: ${u.translation}`
          : " | English: (not yet translated)";
      return `[${t}] ${speakerLabel(u)} (${lang(u.lang).name}): ${u.original}${en}`;
    })
    .join("\n");
}

function patientContext(c: Consultation): string {
  const bits = [
    c.patient.age && `age ${c.patient.age}`,
    c.patient.sex && c.patient.sex,
    `speaks ${lang(c.patientLang).name}`,
    c.reason && `booked for: ${c.reason}`,
  ].filter(Boolean);
  return `Patient (identity withheld): ${bits.join(", ")}.`;
}

const NOTE_SYSTEM = `You are a clinical documentation assistant for a general practitioner in South Africa who consults by telehealth. You write the doctor's clinical note from the transcript of the consultation, so the doctor only has to review and sign it.

Rules:
- Document only what was said in the consultation. Never invent history, examination findings, vital signs or results. In a telehealth consult the examination is limited: record only what the doctor observed or the patient measured and reported, and say so.
- Patient lines carry the original language and an English translation; the English is from a live interpreter and may be imperfect. Where meaning is unclear, write it as reported and add "[confirm]".
- Use concise clinical English, as a South African GP would write it: SOAP order, standard abbreviations, generic medicine names (with the brand in brackets if the patient used it).
- "assessment" is the doctor's working diagnosis as stated or clearly implied by the doctor. If the doctor stated none, give the most likely assessment from the history and prefix it "Suggested:" so the doctor can accept or change it.
- "icd10": ICD-10 codes as used by South African medical schemes (WHO ICD-10), most relevant first, exact codes with their descriptions. Only codes supported by the transcript.
- "redFlags": danger signs present in the history or that the doctor should actively exclude; empty if none.
- "patientInstructionsEn": what the patient must do, in short plain sentences a patient can follow (medicines with dose and how often, what to watch for, when to come back or seek emergency care).
- "patientInstructionsTranslated": the same instructions translated into the patient's language, in plain everyday words. If the patient's language is English, repeat the English.
- Lists are short phrases, one item each. Use empty strings and empty lists for anything not covered.`;

const NOTE_SCHEMA = {
  type: "object",
  properties: {
    chiefComplaint: { type: "string" },
    historyOfPresentingIllness: { type: "string" },
    pertinentNegatives: { type: "array", items: { type: "string" } },
    pastHistory: { type: "string" },
    medications: { type: "array", items: { type: "string" } },
    allergies: { type: "array", items: { type: "string" } },
    socialHistory: { type: "string" },
    vitals: { type: "array", items: { type: "string" } },
    examination: { type: "string" },
    assessment: { type: "string" },
    differentials: { type: "array", items: { type: "string" } },
    icd10: {
      type: "array",
      items: {
        type: "object",
        properties: {
          code: { type: "string" },
          description: { type: "string" },
        },
        required: ["code", "description"],
        additionalProperties: false,
      },
    },
    plan: { type: "string" },
    prescriptions: { type: "array", items: { type: "string" } },
    investigations: { type: "array", items: { type: "string" } },
    referrals: { type: "array", items: { type: "string" } },
    followUp: { type: "string" },
    redFlags: { type: "array", items: { type: "string" } },
    patientInstructionsEn: { type: "string" },
    patientInstructionsTranslated: { type: "string" },
  },
  required: [
    "chiefComplaint",
    "historyOfPresentingIllness",
    "pertinentNegatives",
    "pastHistory",
    "medications",
    "allergies",
    "socialHistory",
    "vitals",
    "examination",
    "assessment",
    "differentials",
    "icd10",
    "plan",
    "prescriptions",
    "investigations",
    "referrals",
    "followUp",
    "redFlags",
    "patientInstructionsEn",
    "patientInstructionsTranslated",
  ],
  additionalProperties: false,
};

export async function claudeNote(
  s: Settings,
  c: Consultation,
): Promise<ClinicalNote> {
  const body = await structured<
    Omit<ClinicalNote, "generatedBy" | "generatedAt">
  >(s, {
    system: NOTE_SYSTEM,
    user: `${patientContext(c)}\nPatient's language: ${lang(c.patientLang).name}\nDate: ${new Date(c.createdAt).toLocaleDateString("en-ZA")}\n\nTranscript:\n${transcriptFor(c)}`,
    schema: NOTE_SCHEMA,
    effort: "medium",
    maxTokens: 32000,
  });
  return {
    ...emptyNote("ai"),
    ...body,
    generatedBy: "ai",
    generatedAt: Date.now(),
  };
}

// ---------------------------------------------------------------- the agent

export const NOTE_TEXT_FIELDS = [
  "chiefComplaint",
  "historyOfPresentingIllness",
  "pastHistory",
  "socialHistory",
  "examination",
  "assessment",
  "plan",
  "followUp",
  "patientInstructionsEn",
  "patientInstructionsTranslated",
] as const;
export const NOTE_LIST_FIELDS = [
  "pertinentNegatives",
  "medications",
  "allergies",
  "vitals",
  "differentials",
  "prescriptions",
  "investigations",
  "referrals",
  "redFlags",
] as const;
type NoteField =
  | (typeof NOTE_TEXT_FIELDS)[number]
  | (typeof NOTE_LIST_FIELDS)[number];

const DOCUMENT_KINDS: DocumentKind[] = [
  "referral",
  "sick-note",
  "prescription",
  "patient-letter",
  "other",
];

const AGENT_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "set_note_field",
    description:
      "Replace one field of the clinical note. For list fields (pertinentNegatives, medications, allergies, vitals, differentials, prescriptions, investigations, referrals, redFlags) put one item per line.",
    input_schema: {
      type: "object",
      properties: {
        field: {
          type: "string",
          enum: [...NOTE_TEXT_FIELDS, ...NOTE_LIST_FIELDS],
        },
        value: { type: "string" },
      },
      required: ["field", "value"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "set_icd10_codes",
    description:
      "Replace the note's ICD-10 codes (South African medical scheme coding, WHO ICD-10), most relevant first.",
    input_schema: {
      type: "object",
      properties: {
        codes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              code: { type: "string" },
              description: { type: "string" },
            },
            required: ["code", "description"],
            additionalProperties: false,
          },
        },
      },
      required: ["codes"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "save_document",
    description:
      "Save a finished document to the consultation: a referral letter, sick note (medical certificate), prescription draft, letter to the patient, or other. Write it ready to print, with placeholders like [signature] only where the doctor must add something.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: DOCUMENT_KINDS },
        title: { type: "string" },
        body: { type: "string" },
      },
      required: ["kind", "title", "body"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "translate_for_patient",
    description:
      "Translate an English text into the patient's language with the live interpreter, e.g. instructions or a letter for the patient. Returns the translation and any interpreter notes.",
    input_schema: {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
      additionalProperties: false,
    },
    strict: true,
  },
];

export interface AgentEffects {
  setNoteField(field: NoteField, value: string | string[]): void;
  setIcd10(codes: Icd10Code[]): void;
  saveDocument(doc: ConsultDocument): void;
}

function agentSystem(s: Settings): string {
  return `You are the in-app assistant of "Dr Makgene's Notes", working for ${s.doctorName || "the doctor"}${s.practiceName ? ` at ${s.practiceName}` : ""}, a general practitioner in South Africa who consults by telehealth with patients who speak any of South Africa's 11 official languages.

Your job is the doctor's admin: keep the clinical note complete and correct, draft referral letters, sick notes, prescriptions and patient letters, translate for the patient, and answer questions about what was said in the consultation.

Rules:
- Each message from the doctor carries the current consultation (transcript and note) in <consultation>. Rely on it; never invent clinical facts that are not in it. If something the doctor asks for needs information you don't have, ask for it or leave a clearly marked [placeholder].
- Change the note and save documents with your tools rather than pasting long text in chat. After using tools, reply in one or two sentences saying what you changed.
- The patient's name and ID number are withheld from you; write [patient name] and [ID number] where a document needs them, and the app fills them in.
- Sick notes in South Africa must state the dates the patient is unfit for work and the doctor's name and practice number; leave the diagnosis off a sick note unless the doctor asks for it (patient confidentiality).
- The doctor (${s.doctorName || "[doctor]"}) signs every document: ${s.practiceNumber ? `practice number ${s.practiceNumber}` : "practice number [practice number]"}${s.hpcsaNumber ? `, HPCSA ${s.hpcsaNumber}` : ""}.
- You support the doctor's clinical judgment; you do not replace it. Point out red flags or missed safety-netting briefly when you see them.`;
}

function consultationBlock(c: Consultation): string {
  const note = c.note
    ? JSON.stringify({ ...c.note, generatedAt: undefined }, null, 1)
    : "(no note yet)";
  return `<consultation>
${patientContext(c)}
Patient's language: ${lang(c.patientLang).name}
Date: ${new Date(c.createdAt).toLocaleDateString("en-ZA")}
Documents already saved: ${c.documents.map((d) => d.title).join("; ") || "none"}

Transcript:
${transcriptFor(c) || "(nothing said yet)"}

Current note:
${note}
</consultation>`;
}

/**
 * One turn of the agent: the doctor's message in, the agent's reply out, with
 * note edits and documents applied through `effects` as the agent calls tools.
 */
export async function agentTurn(
  s: Settings,
  c: Consultation,
  message: string,
  effects: AgentEffects,
  translate: (text: string) => Promise<TranslationResult>,
): Promise<string> {
  client(s); // fails early without a key
  const history: Anthropic.Beta.BetaMessageParam[] = c.agentChat
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.text }));
  // The history must start with the doctor.
  while (history.length && history[0].role !== "user") history.shift();
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...history,
    { role: "user", content: `${consultationBlock(c)}\n\n${message}` },
  ];

  for (let step = 0; step < 10; step++) {
    const res = await send(s, {
      model: s.claudeModel,
      max_tokens: 32000,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      system: [
        {
          type: "text",
          text: agentSystem(s),
          cache_control: { type: "ephemeral" },
        },
      ],
      output_config: { effort: "medium" },
      tools: AGENT_TOOLS,
      messages,
    });

    if (res.stop_reason === "refusal")
      return "I can't help with that request. Please handle it by hand.";
    if (res.stop_reason !== "tool_use")
      return textOf(res.content).trim() || "Done.";

    messages.push({ role: "assistant", content: res.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const block of res.content) {
      if (block.type !== "tool_use") continue;
      try {
        results.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: await runTool(block, effects, translate),
        });
      } catch (e) {
        results.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: describeAiError(e),
          is_error: true,
        });
      }
    }
    messages.push({ role: "user", content: results });
  }
  return "I stopped after several steps. Check the note and documents, and ask again if something is missing.";
}

async function runTool(
  block: Anthropic.Beta.BetaToolUseBlock,
  effects: AgentEffects,
  translate: (text: string) => Promise<TranslationResult>,
): Promise<string> {
  const input = block.input as Record<string, unknown>;
  switch (block.name) {
    case "set_note_field": {
      const field = String(input.field) as NoteField;
      const value = String(input.value ?? "");
      if ((NOTE_LIST_FIELDS as readonly string[]).includes(field)) {
        effects.setNoteField(
          field,
          value
            .split("\n")
            .map((l) => l.replace(/^[-*•]\s*/, "").trim())
            .filter(Boolean),
        );
      } else if ((NOTE_TEXT_FIELDS as readonly string[]).includes(field)) {
        effects.setNoteField(field, value);
      } else {
        throw new Error(`Unknown note field ${field}`);
      }
      return `Updated ${field}.`;
    }
    case "set_icd10_codes": {
      const codes = Array.isArray(input.codes)
        ? (input.codes as Icd10Code[])
        : [];
      effects.setIcd10(
        codes
          .filter((c) => c && c.code)
          .map((c) => ({
            code: String(c.code),
            description: String(c.description ?? ""),
          })),
      );
      return `Saved ${codes.length} ICD-10 code(s).`;
    }
    case "save_document": {
      const kind = DOCUMENT_KINDS.includes(input.kind as DocumentKind)
        ? (input.kind as DocumentKind)
        : "other";
      effects.saveDocument({
        id: newId(),
        kind,
        title: String(input.title || "Document"),
        body: String(input.body || ""),
        createdAt: Date.now(),
      });
      return "Document saved.";
    }
    case "translate_for_patient": {
      const r = await translate(String(input.text ?? ""));
      return JSON.stringify(r);
    }
    default:
      throw new Error(`Unknown tool ${block.name}`);
  }
}
