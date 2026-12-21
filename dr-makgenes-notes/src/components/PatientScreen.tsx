import { useEffect, useState } from "react";
import { Stethoscope, User } from "lucide-react";
import { CAPTION_CHANNEL, type CaptionMessage } from "../store";
import { lang, type LangCode } from "../lib/languages";
import { APP_NAME } from "../lib/brand";

interface Caption {
  speaker: "doctor" | "patient";
  text: string;
  at: number;
}

/**
 * The patient's screen. The doctor opens it in its own window and shares that
 * window in the video call: the patient sees the doctor's words in their own
 * language, large, as the conversation happens. It reads nothing from storage.
 */
export default function PatientScreen() {
  const [patientLang, setPatientLang] = useState<LangCode>("en");
  const [doctorName, setDoctorName] = useState("");
  const [captions, setCaptions] = useState<Caption[]>([]);

  useEffect(() => {
    document.title = `Patient screen · ${APP_NAME}`;
    const ch = new BroadcastChannel(CAPTION_CHANNEL);
    ch.onmessage = (e: MessageEvent<CaptionMessage>) => {
      const m = e.data;
      if (m.type === "session") {
        setPatientLang(m.patientLang);
        setDoctorName(m.doctorName);
      } else if (m.type === "clear") {
        setCaptions([]);
      } else if (m.type === "caption") {
        setPatientLang(m.lang);
        setCaptions((cs) =>
          [
            ...cs.filter((c) => c.at !== m.at || c.speaker !== m.speaker),
            { speaker: m.speaker, text: m.text, at: m.at },
          ].slice(-5),
        );
      }
    };
    return () => ch.close();
  }, []);

  const l = lang(patientLang);
  const latest = captions.at(-1);

  return (
    <div className="flex h-full flex-col bg-brand-dark text-white">
      <header className="flex items-center gap-3 px-8 py-5 text-white/80">
        <img src="./icon.svg" alt="" className="h-8 w-8" />
        <span className="font-serif text-lg">
          {doctorName || "Your doctor"}
        </span>
        <span className="ml-auto rounded-full bg-white/10 px-3 py-1 text-sm">
          {l.native}
        </span>
      </header>
      <main
        className="flex flex-1 flex-col justify-end gap-6 overflow-hidden px-8 pb-10"
        aria-live="polite"
      >
        {captions.length === 0 && (
          <div className="m-auto text-center">
            <p className="font-serif text-6xl">{l.greeting}</p>
            <p className="mt-4 text-xl text-white/60">{l.native}</p>
          </div>
        )}
        {captions.map((c) => {
          const isLatest = c === latest;
          return (
            <div
              key={`${c.speaker}-${c.at}`}
              className={`flex items-start gap-4 transition-opacity ${isLatest ? "opacity-100" : "opacity-45"}`}
            >
              <span
                className={`mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full ${c.speaker === "doctor" ? "bg-white text-brand" : "bg-ochre text-white"}`}
              >
                {c.speaker === "doctor" ? (
                  <Stethoscope size={20} />
                ) : (
                  <User size={20} />
                )}
              </span>
              <p
                className={`leading-tight ${c.speaker === "doctor" ? (isLatest ? "text-5xl font-semibold" : "text-3xl") : "text-2xl text-white/80 italic"}`}
              >
                {c.text}
              </p>
            </div>
          );
        })}
      </main>
    </div>
  );
}
