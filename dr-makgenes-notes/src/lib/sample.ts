/**
 * A finished example consultation, so a doctor trying the app can see a
 * conversation, a note and the documents without API keys or a patient.
 */
import { buildOfflineNote } from "./localNotes";
import type { Consultation, Speaker, Utterance } from "./types";
import { newId } from "./types";

const LINES: [Speaker, string, string][] = [
  // [speaker, what was said, its translation]
  [
    "doctor",
    "Good morning. What brings you here today?",
    "Sawubona. Yini ekulethe namuhla?",
  ],
  [
    "patient",
    "Ngiphethwe yikhanda nomkhuhlane kusukela izolo.",
    "I have had a headache and fever since yesterday.",
  ],
  [
    "doctor",
    "Do you have a cough or a sore throat?",
    "Uyakhwehlela noma umphimbo uyabuhlungu?",
  ],
  [
    "patient",
    "Ngiyakhwehlela kancane, umphimbo awubuhlungu.",
    "I am coughing a little, my throat is not sore.",
  ],
  [
    "doctor",
    "Any chest pain or difficulty breathing?",
    "Unobuhlungu esifubeni noma uphefumula kanzima?",
  ],
  [
    "patient",
    "Cha, isifuba asibuhlungu futhi ngiphefumula kahle.",
    "No, my chest is not sore and I am breathing well.",
  ],
  [
    "doctor",
    "Are you allergic to any medicine?",
    "Ingabe kukhona umuthi ongezwani nawo?",
  ],
  [
    "patient",
    "Cha, angazi muthi ongezwani nami.",
    "No, I don't know of any medicine I react to.",
  ],
  [
    "doctor",
    "Take paracetamol for the fever, drink plenty of water and rest. Call me if it gets worse or you struggle to breathe.",
    "Phuza i-paracetamol ngomkhuhlane, uphuze amanzi amaningi futhi uphumule. Ngishayele uma kuba kubi noma uphefumula kanzima.",
  ],
];

export const SAMPLE_NAME = "Sample patient (example)";

export function sampleConsultation(now = Date.now()): Consultation {
  const start = now - 12 * 60_000;
  const utterances: Utterance[] = LINES.map(
    ([speaker, original, translation], i) => ({
      id: newId(),
      speaker,
      at: start + i * 60_000,
      lang: speaker === "doctor" ? "en" : "zu",
      original,
      translationLang: speaker === "doctor" ? "zu" : "en",
      translation,
      translationSource: "example",
      status: "done",
    }),
  );
  const reason = "Headache and fever";
  const c: Consultation = {
    id: newId(),
    createdAt: start,
    updatedAt: now,
    endedAt: now - 2 * 60_000,
    patient: {
      name: SAMPLE_NAME,
      idNumber: "",
      folderNumber: "",
      age: "34",
      sex: "female",
    },
    patientLang: "zu",
    reason,
    utterances,
    note: null,
    documents: [],
    agentChat: [],
    status: "completed",
    channel: "phone",
  };
  c.note = buildOfflineNote(c).note;
  return c;
}
