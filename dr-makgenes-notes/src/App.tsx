import { useEffect } from "react";
import {
  BookOpen,
  ClipboardCheck,
  Home as HomeIcon,
  Lock,
  Settings as SettingsIcon,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useStore } from "./store";
import { APP_NAME } from "./lib/brand";
import Welcome from "./components/Welcome";
import Home from "./components/Home";
import Consult from "./components/Consult";
import SettingsPage from "./components/SettingsPage";
import PhrasebookPage from "./components/PhrasebookPage";
import LockScreen from "./components/LockScreen";
import CheckPage from "./components/CheckPage";

export default function App() {
  const {
    ready,
    firstRun,
    locked,
    view,
    online,
    hasPin,
    settings,
    toasts,
    init,
    setOnline,
    go,
    lock,
    dismissToast,
  } = useStore();

  useEffect(() => {
    void init();
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [init, setOnline]);

  // Lock after a period without use, so an unattended laptop doesn't expose patient data.
  useEffect(() => {
    if (!hasPin || locked || !settings.autoLockMinutes) return;
    let timer = setTimeout(lock, settings.autoLockMinutes * 60_000);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(lock, settings.autoLockMinutes * 60_000);
    };
    const events = ["pointerdown", "keydown", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [hasPin, locked, settings.autoLockMinutes, lock]);

  if (!ready)
    return (
      <div className="grid h-full place-items-center text-muted">Loading…</div>
    );
  if (locked) return <LockScreen />;
  if (firstRun) return <Welcome />;

  const nav = (
    name: "home" | "phrasebook" | "settings" | "check",
    label: string,
    Icon: typeof HomeIcon,
  ) => (
    <button
      className={`btn-ghost ${view.name === name ? "bg-black/5" : ""}`}
      onClick={() => go({ name } as never)}
      aria-current={view.name === name ? "page" : undefined}
      aria-label={label}
      title={label}
    >
      <Icon size={16} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );

  return (
    <div className="flex h-full flex-col">
      <header className="no-print flex items-center gap-2 border-b border-line bg-card/80 px-4 py-2 backdrop-blur">
        <button
          className="mr-2 flex items-center gap-2"
          onClick={() => go({ name: "home" })}
          aria-label={`${APP_NAME}: home`}
        >
          <img src="./icon.svg" alt="" className="h-7 w-7" />
          <span className="hidden whitespace-nowrap font-serif text-lg font-semibold tracking-tight text-brand sm:inline">
            {APP_NAME}
          </span>
        </button>
        <nav className="flex gap-1">
          {nav("home", "Consultations", HomeIcon)}
          {nav("phrasebook", "Phrasebook", BookOpen)}
          {nav("settings", "Settings", SettingsIcon)}
          {nav("check", "Check", ClipboardCheck)}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span
            className={`chip ${online ? "bg-brand-soft text-brand" : "bg-ochre-soft text-ochre"}`}
            title={
              online
                ? "Online: AI interpreting and notes available"
                : "Offline: phrasebook, typing, recording for later and offline notes"
            }
            data-testid="network-status"
          >
            {online ? <Wifi size={12} /> : <WifiOff size={12} />}
            {online ? "Online" : "Offline"}
          </span>
          {hasPin && (
            <button className="btn-ghost" onClick={lock} title="Lock now">
              <Lock size={16} />
            </button>
          )}
        </div>
      </header>

      <main className="min-h-0 flex-1">
        {view.name === "home" && <Home />}
        {view.name === "consult" && <Consult id={view.id} />}
        {view.name === "settings" && <SettingsPage />}
        {view.name === "phrasebook" && <PhrasebookPage />}
        {view.name === "check" && <CheckPage />}
      </main>

      <div
        className="no-print pointer-events-none fixed right-4 bottom-4 z-50 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2 rounded-lg px-3 py-2 text-sm shadow-lg ${
              t.kind === "error" ? "bg-danger text-white" : "bg-ink text-white"
            }`}
          >
            <span className="flex-1">{t.text}</span>
            <button onClick={() => dismissToast(t.id)} aria-label="Dismiss">
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
