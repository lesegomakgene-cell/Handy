/**
 * Real calls to the live Anthropic and Google APIs, with the keys in
 * DMN_ANTHROPIC_KEY (or ANTHROPIC_API_KEY) and GOOGLE_API_KEY. Skipped without them (and so in CI).
 * Costs a few cents. Run: bun run test:live
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { agentTurn, claudeNote, claudeTranslate } from "../../src/lib/ai";
import { googleTranscribe, googleTranslate } from "../../src/lib/cloud";
import { googleVoices, pickGoogleVoice } from "../../src/lib/tts";
import {
  azureSynthesize,
  azureVoices,
  pickAzureVoice,
} from "../../src/lib/azure";
import {
  BOTLHALE_MAYBE,
  BOTLHALE_VOICES,
  botlhaleSynthesize,
} from "../../src/lib/botlhale";
import { LANGUAGES, lang, type LangCode } from "../../src/lib/languages";
import {
  DEFAULT_SETTINGS,
  emptyNote,
  type Consultation,
} from "../../src/lib/types";

// ANTHROPIC_API_KEY may be withheld from cloud sessions; DMN_ANTHROPIC_KEY is read too.
const anthropicKey =
  process.env.DMN_ANTHROPIC_KEY || process.env.ANTHROPIC_API_KEY || "";
const googleKey = process.env.GOOGLE_API_KEY ?? "";
const settings = {
  ...DEFAULT_SETTINGS,
  anthropicApiKey: anthropicKey,
  googleApiKey: googleKey,
};
const LANGS: LangCode[] = ["zu", "xh", "st", "tn", "nso", "af"];
const T = 180_000;

function consult(): Consultation {
  const now = Date.now();
  const u = (speaker: "doctor" | "patient", text: string, i: number) => ({
    id: `u${i}`,
    speaker,
    at: now + i * 5000,
    lang: "en" as LangCode,
    original: text,
    translationLang: "en" as LangCode,
    status: "done" as const,
  });
  return {
    id: "live",
    createdAt: now,
    updatedAt: now,
    patient: {
      name: "",
      idNumber: "",
      folderNumber: "",
      age: "34",
      sex: "female",
    },
    patientLang: "xh",
    reason: "Sore throat",
    utterances: [
      u("doctor", "What brings you in today?", 0),
      u("patient", "I have had a sore throat and fever for two days.", 1),
      u("doctor", "Any cough or difficulty breathing?", 2),
      u("patient", "No.", 3),
      u(
        "doctor",
        "This looks like viral pharyngitis. Take paracetamol 1 g six-hourly and come back if not better in 3 days.",
        4,
      ),
    ],
    note: emptyNote("ai"),
    documents: [],
    agentChat: [],
    status: "completed",
  };
}

describe.skipIf(!anthropicKey)("live Anthropic API", () => {
  for (const code of LANGS)
    it(`interprets English ↔ ${lang(code).name}`, { timeout: T }, async () => {
      const t0 = Date.now();
      const out = await claudeTranslate(
        settings,
        "Do you have chest pain? Take paracetamol 1 g three times a day.",
        "en",
        code,
        "doctor",
        [],
      );
      const back = await claudeTranslate(
        settings,
        out.translation,
        code,
        "en",
        "patient",
        [],
      );
      console.log(
        `${lang(code).name}: “${out.translation}” → “${back.translation}” (${Date.now() - t0} ms)`,
      );
      expect(out.translation.length).toBeGreaterThan(5);
      expect(back.translation.toLowerCase()).toMatch(/chest|paracetamol/);
    });

  it("writes a clinical note", { timeout: T }, async () => {
    const note = await claudeNote(settings, consult());
    console.log(
      "Note:",
      note.assessment,
      note.icd10,
      note.patientInstructionsTranslated,
    );
    expect(note.assessment.toLowerCase()).toMatch(/pharyngitis|sore throat/);
    expect(note.patientInstructionsTranslated.length).toBeGreaterThan(10);
  });

  it("assistant saves a sick note with its tools", { timeout: T }, async () => {
    const docs: string[] = [];
    const reply = await agentTurn(
      settings,
      consult(),
      "Write a sick note for today and tomorrow.",
      {
        setNoteField() {},
        setIcd10() {},
        saveDocument: (d) => docs.push(d.body),
      },
      (text) => claudeTranslate(settings, text, "en", "xh", "doctor", []),
    );
    console.log("Assistant:", reply, "\n", docs[0]);
    expect(docs.length).toBeGreaterThan(0);
  });
});

describe.skipIf(!googleKey)("live Google APIs", () => {
  const dir = mkdtempSync(join(tmpdir(), "dmn-live-"));
  const file = join(dir, "tone.webm");
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=1.5",
    "-c:a",
    "libopus",
    "-ar",
    "48000",
    "-ac",
    "1",
    "-y",
    file,
  ]);
  const audio = new Blob([readFileSync(file)], { type: "audio/webm" });

  // A tone has no words: a supported language answers with an empty result,
  // an unsupported one with an error. That tells which languages Google takes.
  for (const code of LANGS)
    it(
      `speech-to-text accepts ${lang(code).name}`,
      { timeout: T },
      async () => {
        const text = await googleTranscribe(settings, audio, code);
        console.log(`${lang(code).name}: accepted (heard “${text}”)`);
      },
    );

  // Optional: the app interprets with Claude; Google Translate is only used
  // if chosen in Settings. Reported, not required.
  it(
    "Google Translate (optional) English → isiXhosa",
    { timeout: T },
    async () => {
      try {
        const out = await googleTranslate(
          settings,
          "Do you have chest pain?",
          "en",
          "xh",
        );
        console.log("Google Translate:", out);
        expect(out.length).toBeGreaterThan(3);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!/permission|disabled|not been used|PERMISSION_DENIED/i.test(msg))
          throw e;
        console.warn(
          `Google Translate is off for this key (${msg}). Not needed while the translation engine is Claude.`,
        );
      }
    },
  );

  // Reports which languages Google can read aloud; the app falls back to
  // WhatsApp/SMS where it can't. Fails only on a key or API problem.
  it("Google voices for each language", { timeout: T }, async () => {
    const voices = await googleVoices(googleKey);
    const rows = LANGUAGES.map(
      (l) =>
        `${l.name}: ${pickGoogleVoice(voices, l.code)?.name ?? "no Google voice"}`,
    );
    console.log(rows.join("\n"));
    expect(voices.length).toBeGreaterThan(0);
  });
});

const botlhaleToken = process.env.BOTLHALE_REFRESH_TOKEN ?? "";

// Botlhale voices: which languages actually come back with audio.
describe.skipIf(!botlhaleToken)("live Botlhale voices", () => {
  for (const l of LANGUAGES)
    it(`Botlhale voice for ${l.name}`, { timeout: T }, async () => {
      const code = BOTLHALE_VOICES[l.code] ?? BOTLHALE_MAYBE[l.code];
      if (!code) return;
      try {
        const url = await botlhaleSynthesize(botlhaleToken, l.greeting, code);
        console.log(`${l.name} (${code}): ${url.split("?")[0]}`);
        expect(url).toMatch(/^https:\/\//);
      } catch (e) {
        // Only the languages Botlhale lists with a voice must work.
        if (BOTLHALE_VOICES[l.code]) throw e;
        console.warn(`${l.name} (${code}): ${(e as Error).message}`);
      }
    });
});

const azureKey = process.env.AZURE_SPEECH_KEY ?? "";
const azureRegion = process.env.AZURE_SPEECH_REGION ?? "southafricanorth";

describe.skipIf(!azureKey)("live Microsoft voices", () => {
  it(
    "lists South African voices and speaks isiZulu",
    { timeout: T },
    async () => {
      const voices = await azureVoices(azureKey, azureRegion);
      console.log(
        LANGUAGES.map(
          (l) =>
            `${l.name}: ${pickAzureVoice(voices, l.code)?.ShortName ?? "no Microsoft voice"}`,
        ).join("\n"),
      );
      const zu = pickAzureVoice(voices, "zu");
      expect(zu).not.toBeNull();
      const url = await azureSynthesize(azureKey, azureRegion, zu!, "Sawubona");
      expect(url).toMatch(/^blob:/);
    },
  );
});
