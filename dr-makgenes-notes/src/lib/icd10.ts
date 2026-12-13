/**
 * A small offline list of ICD-10 codes common in South African primary care
 * and telehealth. Used by the offline note engine for suggestions and by the
 * note editor's search. The AI note can suggest any code; these are the
 * ones available with no network. Always confirm the final code.
 */
import type { Icd10Code } from "./types";

export interface Icd10Entry extends Icd10Code {
  /** Lower-case words or phrases in an English transcript that point to this code. */
  triggers: string[];
}

export const ICD10: Icd10Entry[] = [
  {
    code: "J06.9",
    description: "Acute upper respiratory infection, unspecified",
    triggers: [
      "sore throat",
      "runny nose",
      "blocked nose",
      "flu",
      "cold",
      "sneezing",
    ],
  },
  {
    code: "J02.9",
    description: "Acute pharyngitis, unspecified",
    triggers: ["pharyngitis", "painful swallowing", "throat is sore"],
  },
  {
    code: "J01.9",
    description: "Acute sinusitis, unspecified",
    triggers: ["sinus", "sinusitis", "facial pain"],
  },
  {
    code: "J20.9",
    description: "Acute bronchitis, unspecified",
    triggers: ["bronchitis", "chesty cough"],
  },
  {
    code: "J18.9",
    description: "Pneumonia, unspecified organism",
    triggers: ["pneumonia"],
  },
  {
    code: "J45.9",
    description: "Asthma, unspecified",
    triggers: ["asthma", "wheeze", "wheezing", "inhaler", "asthma pump"],
  },
  { code: "R05", description: "Cough", triggers: ["cough", "coughing"] },
  {
    code: "R50.9",
    description: "Fever, unspecified",
    triggers: ["fever", "feverish", "high temperature", "hot body"],
  },
  {
    code: "R51",
    description: "Headache",
    triggers: ["headache", "head is sore", "head pain"],
  },
  {
    code: "G43.9",
    description: "Migraine, unspecified",
    triggers: ["migraine"],
  },
  {
    code: "I10",
    description: "Essential (primary) hypertension",
    triggers: [
      "hypertension",
      "high blood pressure",
      "high blood",
      "bp is high",
    ],
  },
  {
    code: "E11.9",
    description: "Type 2 diabetes mellitus without complications",
    triggers: [
      "diabetes",
      "diabetic",
      "sugar diabetes",
      "high sugar",
      "metformin",
    ],
  },
  {
    code: "E78.5",
    description: "Hyperlipidaemia, unspecified",
    triggers: ["cholesterol", "statin", "simvastatin", "atorvastatin"],
  },
  {
    code: "B20",
    description: "HIV disease",
    triggers: ["hiv", "arvs", "arv", "antiretroviral", "tld", "viral load"],
  },
  {
    code: "Z21",
    description: "Asymptomatic HIV infection status",
    triggers: ["hiv positive", "living with hiv"],
  },
  {
    code: "A15.9",
    description: "Respiratory tuberculosis, unspecified",
    triggers: ["tb", "tuberculosis", "night sweats"],
  },
  {
    code: "R10.4",
    description: "Other and unspecified abdominal pain",
    triggers: [
      "stomach pain",
      "abdominal pain",
      "tummy pain",
      "stomach ache",
      "stomach is sore",
    ],
  },
  {
    code: "K30",
    description: "Functional dyspepsia",
    triggers: ["indigestion", "heartburn", "dyspepsia"],
  },
  {
    code: "K21.9",
    description: "Gastro-oesophageal reflux disease without oesophagitis",
    triggers: ["reflux", "acid reflux", "gerd"],
  },
  {
    code: "A09",
    description: "Diarrhoea and gastroenteritis of presumed infectious origin",
    triggers: [
      "diarrhoea",
      "diarrhea",
      "running stomach",
      "gastro",
      "loose stools",
    ],
  },
  {
    code: "R11",
    description: "Nausea and vomiting",
    triggers: ["vomiting", "nausea", "nauseous", "throwing up"],
  },
  {
    code: "N39.0",
    description: "Urinary tract infection, site not specified",
    triggers: [
      "uti",
      "burning urine",
      "burning when urinating",
      "bladder infection",
      "pain when passing urine",
    ],
  },
  {
    code: "N76.0",
    description: "Acute vaginitis",
    triggers: ["vaginal discharge", "discharge"],
  },
  {
    code: "M54.5",
    description: "Low back pain",
    triggers: ["back pain", "lower back", "backache"],
  },
  {
    code: "M25.5",
    description: "Pain in joint",
    triggers: ["joint pain", "knee pain", "painful joints"],
  },
  {
    code: "M79.1",
    description: "Myalgia",
    triggers: ["body aches", "muscle pain", "body pains"],
  },
  {
    code: "L30.9",
    description: "Dermatitis, unspecified",
    triggers: ["rash", "itchy skin", "eczema", "dermatitis"],
  },
  {
    code: "B35.9",
    description: "Dermatophytosis, unspecified",
    triggers: ["ringworm", "fungal infection", "athlete's foot"],
  },
  {
    code: "H10.9",
    description: "Conjunctivitis, unspecified",
    triggers: ["red eye", "pink eye", "conjunctivitis", "itchy eyes"],
  },
  {
    code: "H66.9",
    description: "Otitis media, unspecified",
    triggers: ["ear pain", "earache", "ear infection"],
  },
  {
    code: "F41.9",
    description: "Anxiety disorder, unspecified",
    triggers: ["anxiety", "anxious", "panic"],
  },
  {
    code: "F32.9",
    description: "Depressive episode, unspecified",
    triggers: ["depression", "depressed", "feeling down", "hopeless"],
  },
  {
    code: "G47.0",
    description: "Insomnia",
    triggers: ["insomnia", "can't sleep", "cannot sleep", "trouble sleeping"],
  },
  {
    code: "R42",
    description: "Dizziness and giddiness",
    triggers: ["dizzy", "dizziness", "light headed"],
  },
  {
    code: "R53",
    description: "Malaise and fatigue",
    triggers: ["tired", "fatigue", "weak", "no energy"],
  },
  {
    code: "R07.4",
    description: "Chest pain, unspecified",
    triggers: ["chest pain", "chest is sore", "tight chest"],
  },
  {
    code: "R06.0",
    description: "Dyspnoea",
    triggers: [
      "shortness of breath",
      "short of breath",
      "difficulty breathing",
      "can't breathe",
    ],
  },
  {
    code: "Z34.9",
    description: "Supervision of normal pregnancy, unspecified",
    triggers: ["pregnant", "pregnancy", "antenatal"],
  },
  {
    code: "Z30.0",
    description: "General counselling and advice on contraception",
    triggers: [
      "contraception",
      "family planning",
      "injection prevention",
      "the pill",
    ],
  },
  {
    code: "Z76.0",
    description: "Issue of repeat prescription",
    triggers: [
      "repeat script",
      "repeat prescription",
      "chronic medication refill",
      "need more tablets",
    ],
  },
  {
    code: "Z02.7",
    description: "Issue of medical certificate",
    triggers: ["sick note", "medical certificate", "doctor's note"],
  },
  {
    code: "U07.1",
    description: "COVID-19, virus identified",
    triggers: ["covid", "corona"],
  },
];

export function searchIcd10(query: string, limit = 12): Icd10Entry[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  return ICD10.filter(
    (e) =>
      e.code.toLowerCase().startsWith(q) ||
      e.description.toLowerCase().includes(q) ||
      e.triggers.some((t) => t.includes(q)),
  ).slice(0, limit);
}
