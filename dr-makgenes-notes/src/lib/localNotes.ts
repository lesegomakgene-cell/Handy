/**
 * Offline clinical note engine.
 *
 * Builds a structured note from the English side of the conversation with
 * plain rules: no network, instant, and deterministic. It runs live during every
 * consultation, so the doctor always has a draft, and it is the whole note when
 * the AI is unreachable. The AI note (ai.ts) replaces it when online.
 */
import { ICD10 } from "./icd10";
import type { ClinicalNote, Consultation, Icd10Code, Utterance } from "./types";
import { emptyNote } from "./types";
import { lang } from "./languages";

interface Symptom {
  label: string;
  terms: string[];
}

const SYMPTOMS: Symptom[] = [
  {
    label: "fever",
    terms: ["fever", "feverish", "high temperature", "hot body", "temperature"],
  },
  { label: "cough", terms: ["cough", "coughing"] },
  {
    label: "sore throat",
    terms: ["sore throat", "throat is sore", "painful swallowing"],
  },
  {
    label: "runny or blocked nose",
    terms: ["runny nose", "blocked nose", "sneezing"],
  },
  {
    label: "headache",
    terms: ["headache", "head is sore", "head pain", "migraine"],
  },
  {
    label: "chest pain",
    terms: ["chest pain", "chest is sore", "tight chest", "pain in my chest"],
  },
  {
    label: "shortness of breath",
    terms: [
      "shortness of breath",
      "short of breath",
      "difficulty breathing",
      "can't breathe",
      "cannot breathe",
      "breathless",
    ],
  },
  { label: "wheeze", terms: ["wheeze", "wheezing"] },
  {
    label: "abdominal pain",
    terms: [
      "stomach pain",
      "abdominal pain",
      "tummy pain",
      "stomach ache",
      "stomach is sore",
      "pain in my stomach",
    ],
  },
  { label: "nausea", terms: ["nausea", "nauseous", "feel like vomiting"] },
  { label: "vomiting", terms: ["vomiting", "vomit", "throwing up"] },
  {
    label: "diarrhoea",
    terms: ["diarrhoea", "diarrhea", "running stomach", "loose stools"],
  },
  { label: "constipation", terms: ["constipation", "constipated"] },
  {
    label: "painful urination",
    terms: [
      "burning urine",
      "burning when urinating",
      "pain when passing urine",
      "painful urination",
    ],
  },
  { label: "vaginal discharge", terms: ["vaginal discharge", "discharge"] },
  {
    label: "back pain",
    terms: ["back pain", "lower back", "backache", "back is sore"],
  },
  { label: "joint pain", terms: ["joint pain", "knee pain", "painful joints"] },
  { label: "body aches", terms: ["body aches", "body pains", "muscle pain"] },
  { label: "rash", terms: ["rash", "itchy skin", "itching"] },
  {
    label: "dizziness",
    terms: ["dizzy", "dizziness", "light headed", "lightheaded"],
  },
  { label: "fatigue", terms: ["tired", "fatigue", "no energy", "weakness"] },
  {
    label: "loss of appetite",
    terms: ["no appetite", "loss of appetite", "not eating"],
  },
  {
    label: "weight loss",
    terms: ["weight loss", "losing weight", "lost weight"],
  },
  { label: "night sweats", terms: ["night sweats", "sweating at night"] },
  { label: "ear pain", terms: ["ear pain", "earache", "ear is sore"] },
  {
    label: "eye redness",
    terms: ["red eye", "red eyes", "pink eye", "itchy eyes"],
  },
  {
    label: "palpitations",
    terms: ["palpitations", "heart racing", "heart beating fast"],
  },
  { label: "swelling", terms: ["swelling", "swollen"] },
  {
    label: "low mood",
    terms: ["depressed", "feeling down", "hopeless", "sad all the time"],
  },
  {
    label: "anxiety",
    terms: ["anxious", "anxiety", "panic", "worried all the time"],
  },
  {
    label: "poor sleep",
    terms: ["can't sleep", "cannot sleep", "insomnia", "trouble sleeping"],
  },
  { label: "bleeding", terms: ["bleeding", "blood"] },
];

const RED_FLAGS: { label: string; pattern: RegExp }[] = [
  {
    label: "Chest pain: exclude acute coronary syndrome / PE",
    pattern: /\b(chest pain|tight chest|pain in my chest|chest is sore)\b/,
  },
  {
    label: "Shortness of breath",
    pattern:
      /\b(short(ness)? of breath|can'?t breathe|cannot breathe|difficulty breathing|breathless)\b/,
  },
  {
    label: "Suicidal thoughts: urgent mental-health safety assessment",
    pattern: /\b(suicid\w*|kill myself|end my life|want to die|harm myself)\b/,
  },
  {
    label: "Seizure / convulsion",
    pattern: /\b(seizure|convulsion|fits?|fitting)\b/,
  },
  {
    label: "Loss of consciousness",
    pattern: /\b(fainted|passed out|unconscious|blacked out|collapsed)\b/,
  },
  {
    label: "Blood in vomit, stool or sputum",
    pattern:
      /\b(vomit(ing)? blood|blood in (my )?(stool|vomit|sputum|urine)|coughing (up )?blood|black stools?)\b/,
  },
  {
    label: "Stroke signs: sudden weakness, facial droop or slurred speech",
    pattern:
      /\b(slurred speech|face (is )?drooping|weak(ness)? on one side|can'?t move (my )?(arm|leg))\b/,
  },
  {
    label: "Neck stiffness with fever: exclude meningitis",
    pattern: /\b(stiff neck|neck stiffness)\b/,
  },
  {
    label: "Bleeding in pregnancy",
    pattern: /\bpregnan\w*\b.*\bbleed\w*\b|\bbleed\w*\b.*\bpregnan\w*\b/,
  },
  {
    label: "Night sweats with weight loss: screen for TB",
    pattern:
      /\bnight sweats\b.*\b(weight|thin)\b|\b(weight|thin)\b.*\bnight sweats\b/,
  },
  { label: "Confusion", pattern: /\b(confused|confusion|disoriented)\b/ },
];

const MEDICATIONS = [
  "paracetamol",
  "panado",
  "ibuprofen",
  "brufen",
  "aspirin",
  "disprin",
  "diclofenac",
  "voltaren",
  "tramadol",
  "codeine",
  "amoxicillin",
  "augmentin",
  "amoxicillin-clavulanate",
  "azithromycin",
  "ciprofloxacin",
  "doxycycline",
  "metronidazole",
  "flagyl",
  "cotrimoxazole",
  "bactrim",
  "flucloxacillin",
  "cephalexin",
  "nitrofurantoin",
  "metformin",
  "gliclazide",
  "insulin",
  "amlodipine",
  "enalapril",
  "lisinopril",
  "perindopril",
  "hydrochlorothiazide",
  "hctz",
  "furosemide",
  "spironolactone",
  "atenolol",
  "carvedilol",
  "simvastatin",
  "atorvastatin",
  "warfarin",
  "salbutamol",
  "ventolin",
  "budesonide",
  "beclomethasone",
  "prednisone",
  "prednisolone",
  "loratadine",
  "cetirizine",
  "chlorphenamine",
  "montelukast",
  "omeprazole",
  "pantoprazole",
  "ranitidine",
  "metoclopramide",
  "loperamide",
  "ors",
  "oral rehydration",
  "tld",
  "dolutegravir",
  "tenofovir",
  "lamivudine",
  "efavirenz",
  "emtricitabine",
  "isoniazid",
  "rifampicin",
  "rifafour",
  "cotrimoxazole",
  "fluoxetine",
  "sertraline",
  "amitriptyline",
  "citalopram",
  "levothyroxine",
  "folic acid",
  "ferrous sulphate",
  "iron tablets",
  "vitamin b",
  "contraceptive",
  "depo provera",
  "nur-isterate",
  "the pill",
];

const INVESTIGATIONS: { label: string; pattern: RegExp }[] = [
  { label: "Full blood count", pattern: /\b(fbc|full blood count)\b/ },
  {
    label: "Urea & electrolytes / creatinine",
    pattern: /\b(u ?& ?e|urea|electrolytes|creatinine|kidney function)\b/,
  },
  { label: "HbA1c", pattern: /\bhba1c\b/ },
  { label: "Glucose", pattern: /\b(glucose|sugar test|finger prick)\b/ },
  { label: "HIV viral load", pattern: /\bviral load\b/ },
  { label: "CD4 count", pattern: /\bcd4\b/ },
  { label: "HIV test", pattern: /\bhiv test\b/ },
  {
    label: "Urine dipstick / MC&S",
    pattern: /\b(urine (test|dipstick|sample)|mc ?& ?s|urinalysis)\b/,
  },
  { label: "Pregnancy test", pattern: /\bpregnancy test\b/ },
  { label: "Chest X-ray", pattern: /\b(chest )?x-?ray\b/ },
  { label: "ECG", pattern: /\b(ecg|ekg)\b/ },
  { label: "Sputum / GeneXpert", pattern: /\b(sputum|genexpert|gene xpert)\b/ },
  { label: "CRP", pattern: /\bcrp\b/ },
  { label: "Lipid profile", pattern: /\b(lipid|cholesterol test)\b/ },
  { label: "Liver function tests", pattern: /\b(lft|liver function)\b/ },
];

const NUMBER_WORDS: Record<string, string> = {
  a: "1",
  an: "1",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  couple: "2",
  few: "a few",
  several: "several",
};
const DURATION =
  /\b(?:for|since|about|past|last)\s+(?:the\s+)?(?:last\s+|past\s+)?(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|couple of|few|several)\s+(hours?|days?|weeks?|months?|years?)\b/i;
const DOSE = /\b\d+(?:\.\d+)?\s?(?:mg|mcg|µg|g|ml|units?|iu)\b/i;
const NEGATION =
  /\b(no|not|denies|denied|don'?t|doesn'?t|didn'?t|never|without|none|neither|nor)\b/;
const ASSESSMENT =
  /\b(i think|likely|probably|most likely|looks like|sounds like|in keeping with|consistent with|impression|diagnosis|assessment|you have an?|this is an?)\b/;
const PLAN =
  /\b(i will|i'll|we will|we'll|i am going to|i'm going to|prescrib\w*|take |start\w* |continue|stop |refer\w*|follow[- ]up|come back|review|bloods?|test|x-?ray|scan|advise|rest|drink|apply|use the|go to)\b/;

function englishText(u: Utterance): string | null {
  if (u.lang === "en") return u.original || null;
  if (u.translationLang === "en" && u.translation) return u.translation;
  return null;
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function clauses(sentence: string): string[] {
  return sentence
    .split(/[,;]|\bbut\b|\bhowever\b/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

function cap(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

function findSymptoms(text: string): {
  positive: string[];
  negative: string[];
} {
  const positive: string[] = [];
  const negative: string[] = [];
  for (const clause of clauses(text.toLowerCase())) {
    const hits: { at: number; label: string }[] = [];
    for (const s of SYMPTOMS) {
      const at = Math.min(
        ...s.terms.map((t) => clause.indexOf(t)).filter((i) => i >= 0),
      );
      if (Number.isFinite(at)) hits.push({ at, label: s.label });
    }
    // In the order the patient said them.
    for (const h of hits.sort((a, b) => a.at - b.at)) {
      (NEGATION.test(clause.slice(0, h.at)) ? negative : positive).push(
        h.label,
      );
    }
  }
  return { positive, negative };
}

const RELATIVE: [RegExp, string][] = [
  [/\b(since|from) (this morning|today|earlier today)\b/i, "less than 1 day"],
  [/\b(since|from) (yesterday|last night)\b/i, "1 day"],
  [/\b(since|from) (the )?day before yesterday\b/i, "2 days"],
  [/\b(since|from) last week\b/i, "1 week"],
  [/\b(since|from) last month\b/i, "1 month"],
  [/\b(since|from) last year\b/i, "1 year"],
];

function duration(text: string): string | null {
  const m = text.match(DURATION);
  if (!m) {
    for (const [re, d] of RELATIVE) if (re.test(text)) return d;
    return null;
  }
  const n = NUMBER_WORDS[m[1].toLowerCase().replace(" of", "")] ?? m[1];
  let unit = m[2].toLowerCase();
  if (n === "1") unit = unit.replace(/s$/, "");
  else if (!unit.endsWith("s")) unit += "s";
  return `${n} ${unit}`;
}

function medications(text: string): string[] {
  const out: string[] = [];
  const lower = text.toLowerCase();
  for (const sentence of sentences(lower)) {
    for (const med of MEDICATIONS) {
      const re = new RegExp(
        `\\b${med.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}\\b`,
      );
      if (!re.test(sentence)) continue;
      const dose = sentence.match(DOSE)?.[0];
      out.push(dose ? `${cap(med)} ${dose}` : cap(med));
    }
  }
  return uniq(out);
}

function vitals(text: string): string[] {
  const out: string[] = [];
  const bp = text.match(
    /\b(?:bp|blood pressure)\D{0,12}(\d{2,3})\s*(?:\/|over)\s*(\d{2,3})/i,
  );
  if (bp) out.push(`BP ${bp[1]}/${bp[2]} mmHg`);
  const temp = text.match(
    /\b(?:temp(?:erature)?)\D{0,12}(\d{2}(?:[.,]\d)?)\s*(?:°|degrees)?/i,
  );
  if (temp) out.push(`Temp ${temp[1].replace(",", ".")} °C`);
  const hr = text.match(/\b(?:pulse|heart rate|hr)\D{0,12}(\d{2,3})/i);
  if (hr) out.push(`HR ${hr[1]} bpm`);
  const sats = text.match(
    /\b(?:sats|saturation|spo2|oxygen)\D{0,12}(\d{2,3})\s*%?/i,
  );
  if (sats) out.push(`SpO₂ ${sats[1]}%`);
  const rr = text.match(/\b(?:resp(?:iratory)? rate|rr)\D{0,12}(\d{1,2})/i);
  if (rr) out.push(`RR ${rr[1]}/min`);
  const glucose = text.match(
    /\b(?:glucose|sugar|hgt)\D{0,12}(\d{1,2}(?:[.,]\d)?)\s*(?:mmol)?/i,
  );
  if (glucose) out.push(`Glucose ${glucose[1].replace(",", ".")} mmol/L`);
  const weight = text.match(
    /\b(?:weigh(?:t|s)?)\D{0,12}(\d{2,3}(?:[.,]\d)?)\s*(?:kg|kilos?)/i,
  );
  if (weight) out.push(`Weight ${weight[1].replace(",", ".")} kg`);
  return out;
}

function allergies(text: string): string[] {
  const lower = text.toLowerCase();
  if (
    /\bno (known )?(drug )?allerg/.test(lower) ||
    /\bnot allergic\b/.test(lower)
  )
    return ["No known drug allergies (reported)"];
  const out: string[] = [];
  for (const m of lower.matchAll(
    /\ballergic to ([a-z][a-z\s-]{1,30}?)(?:[.,;!?]|\band\b|$)/g,
  ))
    out.push(cap(m[1].trim()));
  return uniq(out);
}

function icd10For(text: string): Icd10Code[] {
  const lower = text.toLowerCase();
  return ICD10.filter((e) =>
    e.triggers.some((t) =>
      new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\']/g, "\\$&")}\\b`).test(
        lower,
      ),
    ),
  )
    .slice(0, 5)
    .map(({ code, description }) => ({ code, description }));
}

const YES =
  /^(yes|yeah|yep|correct|i do|i have|it is|true|sometimes|a little)\b/;
const NO = /^(no|nope|not really|never|i don'?t|i do not|none)\b/;

export interface OfflineNoteResult {
  note: ClinicalNote;
  /** Patient lines that could not be included because they have no English yet. */
  untranslatedPatientLines: number;
}

export function buildOfflineNote(
  c: Pick<Consultation, "utterances" | "reason">,
): OfflineNoteResult {
  const note = emptyNote("offline");
  const positive: string[] = [];
  const negative: string[] = [];
  const patientStatements: string[] = [];
  const doctorLines: { en: string; u: Utterance }[] = [];
  let untranslated = 0;
  const awaiting: string[] = [];
  let lastQuestion: string | null = null;

  for (const u of c.utterances) {
    const en = englishText(u);
    if (!en) {
      if (u.speaker === "patient") {
        untranslated++;
        if (u.original)
          awaiting.push(
            `[${lang(u.lang).name}, awaiting translation: “${u.original}”]`,
          );
      }
      continue;
    }
    if (u.speaker === "doctor") {
      doctorLines.push({ en, u });
      lastQuestion = /\?\s*$/.test(en) ? en : null;
      continue;
    }
    // Patient line. A bare yes/no answers the doctor's last question.
    const lower = en.toLowerCase().trim();
    if (
      lastQuestion &&
      (YES.test(lower) || NO.test(lower)) &&
      lower.split(" ").length <= 6
    ) {
      const asked = findSymptoms(lastQuestion);
      const found = [...asked.positive, ...asked.negative];
      (NO.test(lower) ? negative : positive).push(...found);
      if (found.length === 0)
        patientStatements.push(
          `${cap(lower.replace(/[.!]$/, ""))} (to: “${lastQuestion}”)`,
        );
    } else {
      const s = findSymptoms(en);
      positive.push(...s.positive);
      negative.push(...s.negative);
      patientStatements.push(en.trim());
    }
    lastQuestion = null;
  }

  const allText = [...patientStatements, ...doctorLines.map((d) => d.en)].join(
    "\n",
  );
  const patientText = patientStatements.join("\n");
  const doctorText = doctorLines.map((d) => d.en).join("\n");

  const pos = uniq(positive);
  const neg = uniq(negative).filter((n) => !pos.includes(n));
  const dur = duration(patientText) ?? duration(allText);

  note.chiefComplaint = pos.length
    ? `${cap(pos.slice(0, 3).join(", "))}${dur ? ` for ${dur}` : ""}`
    : c.reason ||
      (patientStatements[0] ? patientStatements[0].slice(0, 120) : "");

  note.historyOfPresentingIllness = [
    patientStatements.length
      ? `Patient reports: ${patientStatements.map((s) => s.replace(/\s+/g, " ")).join(" ")}`
      : "",
    // Kept word for word, so nothing the patient said is lost if the internet never returns.
    ...awaiting,
  ]
    .filter(Boolean)
    .join("\n");
  note.pertinentNegatives = neg.map((n) => `No ${n}`);
  note.medications = medications(patientText);
  note.allergies = allergies(allText);
  note.vitals = vitals(allText);

  const assessmentLines: string[] = [];
  const planLines: { en: string; u: Utterance }[] = [];
  for (const d of doctorLines) {
    for (const s of sentences(d.en)) {
      if (s.endsWith("?")) continue;
      const lower = s.toLowerCase();
      if (ASSESSMENT.test(lower)) assessmentLines.push(s);
      else if (PLAN.test(lower)) planLines.push({ en: s, u: d.u });
    }
  }
  note.assessment = assessmentLines.join(" ");
  note.plan = planLines.map((p) => p.en).join("\n");
  note.prescriptions = medications(planLines.map((p) => p.en).join("\n"));
  note.investigations = INVESTIGATIONS.filter((i) =>
    i.pattern.test(doctorText.toLowerCase()),
  ).map((i) => i.label);
  note.referrals = uniq(
    [
      ...doctorText.matchAll(
        /\brefer(?:ral|ring)?\s+(?:you\s+)?to\s+(?:a\s+|an\s+|the\s+)?([a-z][a-z\s-]{2,40}?)(?:[.,;!?]|\bfor\b|$)/gi,
      ),
    ].map((m) => cap(m[1].trim())),
  );
  const fu = doctorText.match(
    /\b(?:come back|follow[- ]up|review|see you)\b[^.?!]*?\b(?:in|after)\s+(\d+|a|an|one|two|three|four|five|six|couple of|few)\s+(days?|weeks?|months?)/i,
  );
  if (fu) {
    const n = NUMBER_WORDS[fu[1].toLowerCase().replace(" of", "")] ?? fu[1];
    note.followUp = `Review in ${n} ${n === "1" ? fu[2].replace(/s$/, "") : fu[2].endsWith("s") ? fu[2] : fu[2] + "s"}`;
  }

  // Red flags come from what the patient said positively and anything the doctor said.
  const flagText = [
    patientStatements.filter((s) => !NEGATION.test(s.toLowerCase())).join(" "),
    pos.join(" "),
  ]
    .join(" ")
    .toLowerCase();
  note.redFlags = RED_FLAGS.filter((r) => r.pattern.test(flagText)).map(
    (r) => r.label,
  );

  const codeText = [
    pos.join(". "),
    note.assessment,
    patientStatements.filter((s) => !NEGATION.test(s.toLowerCase())).join(". "),
  ].join(". ");
  note.icd10 = icd10For(codeText);

  note.patientInstructionsEn = planLines.map((p) => p.en).join(" ");
  note.patientInstructionsTranslated = uniq(
    planLines.map((p) => p.u.translation).filter((t): t is string => !!t),
  ).join(" ");

  return { note, untranslatedPatientLines: untranslated };
}
