import { describe, expect, it } from "vitest";
import { buildOfflineNote } from "../../src/lib/localNotes";
import type { Utterance } from "../../src/lib/types";

let n = 0;
const doc = (en: string, translation?: string): Utterance => ({
  id: String(n++),
  speaker: "doctor",
  at: n,
  lang: "en",
  original: en,
  translationLang: "zu",
  translation,
  status: "done",
});
const pat = (zu: string, en?: string): Utterance => ({
  id: String(n++),
  speaker: "patient",
  at: n,
  lang: "zu",
  original: zu,
  translationLang: "en",
  translation: en,
  status: en ? "done" : "awaiting-translation",
});

describe("buildOfflineNote", () => {
  const utterances = [
    doc("Good day, how can I help you today?"),
    pat(
      "Ngikhwehlela",
      "I have had a cough and a fever for three days. I also have a headache.",
    ),
    doc("Do you have chest pain?"),
    pat("Cha", "No."),
    doc("Are you taking any medicine?"),
    pat(
      "...",
      "I take metformin 500mg for my diabetes and I am allergic to penicillin.",
    ),
    doc("Your temperature is 38.5 degrees and BP 132/84."),
    doc("I think this is most likely an upper respiratory infection."),
    doc(
      "Take paracetamol 1g four times a day and drink lots of fluids.",
      "Phuza i-paracetamol...",
    ),
    doc(
      "We will do a full blood count. Come back in 5 days if you are not better.",
    ),
    pat("Ngiyabonga"),
  ];
  const { note, untranslatedPatientLines } = buildOfflineNote({
    utterances,
    reason: "",
  });

  it("finds the complaint with its duration", () => {
    expect(note.chiefComplaint).toBe("Cough, fever, headache for 3 days");
  });
  it("turns a bare 'no' into a pertinent negative for the question asked", () => {
    expect(note.pertinentNegatives).toContain("No chest pain");
    expect(note.redFlags).toEqual([]);
  });
  it("extracts medication, allergy and vitals", () => {
    expect(note.medications).toEqual(["Metformin 500mg"]);
    expect(note.allergies).toEqual(["Penicillin"]);
    expect(note.vitals).toEqual(
      expect.arrayContaining(["BP 132/84 mmHg", "Temp 38.5 °C"]),
    );
  });
  it("builds assessment, plan, investigations and follow-up", () => {
    expect(note.assessment).toMatch(/upper respiratory infection/);
    expect(note.prescriptions).toEqual(["Paracetamol 1g"]);
    expect(note.investigations).toContain("Full blood count");
    expect(note.followUp).toBe("Review in 5 days");
    expect(note.patientInstructionsTranslated).toBe("Phuza i-paracetamol...");
  });
  it("suggests ICD-10 codes from positive findings only", () => {
    const codes = note.icd10.map((c) => c.code);
    expect(codes).toEqual(expect.arrayContaining(["R05", "R50.9", "R51"]));
    expect(codes).not.toContain("R07.4");
  });
  it("counts patient lines still waiting for English", () => {
    expect(untranslatedPatientLines).toBe(1);
    expect(note.historyOfPresentingIllness).toContain(
      "[isiZulu, awaiting translation: “Ngiyabonga”]",
    );
  });
  it("raises red flags", () => {
    const r = buildOfflineNote({
      reason: "",
      utterances: [pat("x", "I have chest pain and I fainted yesterday.")],
    });
    expect(r.note.redFlags.length).toBe(2);
  });
});

describe("durations", () => {
  it("reads relative times", () => {
    const r = buildOfflineNote({
      reason: "",
      utterances: [pat("x", "I have had a headache since yesterday.")],
    });
    expect(r.note.chiefComplaint).toBe("Headache for 1 day");
  });
});
