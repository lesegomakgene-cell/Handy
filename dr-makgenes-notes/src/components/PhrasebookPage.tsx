import { useMemo, useState } from "react";
import { CircleCheck, CircleHelp, Plus, Sparkles, Trash2 } from "lucide-react";
import { useStore } from "../store";
import { LANGUAGES, lang, type LangCode } from "../lib/languages";
import type { Phrase } from "../lib/phrasebook";
import { newId } from "../lib/types";

/**
 * The offline phrasebook. A phrase counts as checked only when a first-language
 * speaker has confirmed it: unchecked phrases still work, with a warning.
 */
export default function PhrasebookPage() {
  const { phrases, savePhrase, deletePhrase, translateNow, online, settings } =
    useStore();
  const [target, setTarget] = useState<LangCode>(
    settings.defaultPatientLang === "en" ? "zu" : settings.defaultPatientLang,
  );
  const [newEn, setNewEn] = useState("");
  const [filling, setFilling] = useState(false);
  const others = LANGUAGES.filter((l) => l.code !== "en");
  const stats = useMemo(() => {
    const total = phrases.length;
    const has = phrases.filter((p) => p.t[target]).length;
    const ok = phrases.filter((p) => p.verified[target]).length;
    return { total, has, ok };
  }, [phrases, target]);

  async function fillMissing() {
    setFilling(true);
    for (const p of phrases.filter((x) => !x.t[target])) {
      const r = await translateNow(p.en, "en", target, "doctor");
      if (r)
        await savePhrase({
          ...p,
          t: { ...p.t, [target]: r.text },
          verified: { ...p.verified, [target]: false },
        });
    }
    setFilling(false);
  }

  return (
    <div className="mx-auto h-full max-w-4xl overflow-auto p-4 md:p-8">
      <h1 className="font-serif text-2xl font-semibold">Offline phrasebook</h1>
      <p className="mt-1 mb-5 text-sm text-muted">
        These phrases work with no internet. Starter translations are drafts:
        ask a first-language speaker (a nurse, interpreter or the patient's
        family) to check them, then tick them. Corrections you make during
        consultations are remembered too.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select
          className="input w-auto"
          value={target}
          onChange={(e) => setTarget(e.target.value as LangCode)}
        >
          {others.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
        <span className="text-sm text-muted">
          {stats.has}/{stats.total} translated · {stats.ok} checked
        </span>
        <button
          className="btn-outline ml-auto"
          disabled={!online || filling || stats.has === stats.total}
          onClick={() => void fillMissing()}
        >
          <Sparkles size={15} />{" "}
          {filling
            ? "Translating…"
            : `Fill missing ${lang(target).name} with AI`}
        </button>
      </div>

      <form
        className="mb-5 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!newEn.trim()) return;
          const p: Phrase = {
            id: newId(),
            category: "history",
            en: newEn.trim(),
            t: {},
            verified: {},
            custom: true,
          };
          const r = online
            ? await translateNow(p.en, "en", target, "doctor")
            : null;
          if (r) p.t[target] = r.text;
          await savePhrase(p);
          setNewEn("");
        }}
      >
        <input
          className="input"
          placeholder="Add a phrase you say often, in English…"
          value={newEn}
          onChange={(e) => setNewEn(e.target.value)}
        />
        <button className="btn-primary" disabled={!newEn.trim()}>
          <Plus size={16} /> Add
        </button>
      </form>

      <ul className="space-y-2">
        {phrases.map((p) => (
          <PhraseRow
            key={p.id}
            p={p}
            target={target}
            onSave={savePhrase}
            onDelete={p.custom ? () => void deletePhrase(p.id) : undefined}
          />
        ))}
      </ul>
    </div>
  );
}

function PhraseRow({
  p,
  target,
  onSave,
  onDelete,
}: {
  p: Phrase;
  target: LangCode;
  onSave: (p: Phrase) => Promise<void>;
  onDelete?: () => void;
}) {
  const [text, setText] = useState(p.t[target] ?? "");
  const [lastTarget, setLastTarget] = useState(target);
  if (lastTarget !== target) {
    setLastTarget(target);
    setText(p.t[target] ?? "");
  }
  const verified = !!p.verified[target];
  const dirty = text !== (p.t[target] ?? "");

  return (
    <li className="card grid gap-2 p-3 sm:grid-cols-[1fr_1.3fr_auto] sm:items-center">
      <span className="text-sm">{p.en}</span>
      <input
        className="input"
        value={text}
        placeholder={`${lang(target).name}…`}
        onChange={(e) => setText(e.target.value)}
        onBlur={() =>
          dirty &&
          void onSave({
            ...p,
            t: { ...p.t, [target]: text.trim() || undefined },
            verified: { ...p.verified, [target]: false },
          })
        }
      />
      <div className="flex items-center gap-1">
        <button
          className={`chip px-2 py-1 ${verified ? "bg-brand-soft text-brand" : "bg-ochre-soft text-ochre"}`}
          disabled={!text.trim()}
          onClick={() =>
            void onSave({
              ...p,
              t: { ...p.t, [target]: text.trim() },
              verified: { ...p.verified, [target]: !verified },
            })
          }
          title={
            verified
              ? "Checked by a first-language speaker. Click to undo."
              : "Not yet checked. Click when a first-language speaker confirms it."
          }
        >
          {verified ? <CircleCheck size={13} /> : <CircleHelp size={13} />}
          {verified ? "Checked" : "Check"}
        </button>
        {onDelete && (
          <button
            className="btn-ghost px-2"
            onClick={onDelete}
            aria-label="Delete phrase"
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </li>
  );
}
