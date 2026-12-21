import { useState } from "react";
import { Lock } from "lucide-react";
import { useStore } from "../store";
import { APP_NAME } from "../lib/brand";

export default function LockScreen() {
  const unlock = useStore((s) => s.unlock);
  const wipe = useStore((s) => s.wipe);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const ok = await unlock(pin);
    setBusy(false);
    if (!ok) {
      setError("That PIN is not right.");
      setPin("");
    }
  }

  return (
    <div className="grid h-full place-items-center p-6">
      <form
        onSubmit={submit}
        className="card w-full max-w-sm p-8 text-center shadow-sm"
      >
        <img src="./icon.svg" alt="" className="mx-auto mb-4 h-14 w-14" />
        <h1 className="font-serif text-2xl font-semibold text-brand">
          {APP_NAME}
        </h1>
        <p className="mt-1 mb-6 text-sm text-muted">
          Patient records on this device are encrypted. Enter your PIN.
        </p>
        <input
          className="input text-center text-lg tracking-[0.4em]"
          type="password"
          inputMode="numeric"
          autoFocus
          value={pin}
          onChange={(e) => {
            setPin(e.target.value);
            setError("");
          }}
          aria-label="PIN"
        />
        {error && <p className="mt-2 text-sm text-danger">{error}</p>}
        <button className="btn-primary mt-4 w-full" disabled={!pin || busy}>
          <Lock size={16} /> {busy ? "Unlocking…" : "Unlock"}
        </button>
        <button
          type="button"
          className="mt-6 text-xs text-muted underline"
          onClick={async () => {
            if (
              confirm(
                "Forgot your PIN? The only way back in is to ERASE every consultation and setting on this device. Erase everything?",
              )
            )
              await wipe();
          }}
        >
          Forgot PIN
        </button>
      </form>
    </div>
  );
}
