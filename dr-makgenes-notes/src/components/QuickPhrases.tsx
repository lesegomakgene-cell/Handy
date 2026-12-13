import { CircleCheck, CircleHelp } from "lucide-react";
import { useStore } from "../store";
import { lang } from "../lib/languages";
import type { Consultation, Utterance } from "../lib/types";
import { newId } from "../lib/types";

/** Tap a phrase to say it: works offline, with no speech recognition needed. */
export default function QuickPhrases({ c }: { c: Consultation }) {
  const {
    phrases,
    updateConsultation,
    useTranslation: apply,
    addSpeech,
    online,
    go,
  } = useStore();
  const target = c.patientLang;

  function say(en: string, translated: string | undefined, verified: boolean) {
    if (!translated) {
      // No offline translation for this language: send it to the interpreter instead.
      addSpeech(c.id, "doctor", en);
      return;
    }
    const u: Utterance = {
      id: newId(),
      speaker: "doctor",
      at: Date.now(),
      lang: "en",
      original: en,
      translationLang: target,
      status: "awaiting-translation",
      flags: verified
        ? []
        : [`Offline phrase not yet checked by a ${lang(target).name} speaker.`],
    };
    updateConsultation(c.id, (x) => x.utterances.push(u));
    apply(c.id, u.id, translated, "phrasebook");
  }

  const groups = Object.entries(
    phrases.reduce<Record<string, typeof phrases>>(
      (acc, p) => ((acc[p.category] ??= []).push(p), acc),
      {},
    ),
  );

  return (
    <div className="h-full overflow-auto p-4">
      <p className="mb-3 text-xs text-muted">
        Tap to say it to the patient in {lang(target).name}. Phrases with a
        translation work offline.
        {!online && " Phrases without one wait for the internet."}{" "}
        <button
          className="text-brand underline"
          onClick={() => go({ name: "phrasebook" })}
        >
          Edit phrasebook
        </button>
      </p>
      {groups.map(([cat, ps]) => (
        <section key={cat} className="mb-4">
          <h3 className="label">{cat}</h3>
          <ul className="space-y-1.5">
            {ps.map((p) => {
              const t = target === "en" ? p.en : p.t[target];
              const verified = target === "en" || !!p.verified[target];
              return (
                <li key={p.id}>
                  <button
                    disabled={c.status !== "active"}
                    onClick={() =>
                      say(p.en, target === "en" ? p.en : p.t[target], verified)
                    }
                    className="card w-full px-3 py-2 text-left hover:border-brand disabled:opacity-50"
                  >
                    <span className="block text-sm">{p.en}</span>
                    {t ? (
                      <span className="mt-0.5 flex items-center gap-1 text-sm font-medium text-brand">
                        {verified ? (
                          <CircleCheck size={12} />
                        ) : (
                          <CircleHelp size={12} className="text-ochre" />
                        )}
                        {t}
                      </span>
                    ) : (
                      <span className="mt-0.5 block text-xs text-muted">
                        No offline {lang(target).name} yet:{" "}
                        {online
                          ? "the AI will interpret"
                          : "waits for internet"}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
