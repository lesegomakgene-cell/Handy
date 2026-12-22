import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import PatientScreen from "./components/PatientScreen";
import AdminPage from "./components/AdminPage";
import { installAccountHeaders } from "./lib/hosted";

installAccountHeaders();

const isPatientScreen =
  new URLSearchParams(location.search).get("view") === "patient";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {isPatientScreen ? (
      <PatientScreen />
    ) : location.hash === "#admin" ? (
      <AdminPage />
    ) : (
      <App />
    )}
  </React.StrictMode>,
);

// Ask the browser to keep the records even when the disk runs low: without
// this, Chrome may clear a site's stored data to free space.
void navigator.storage?.persist?.().catch(() => false);

// Offline support: the service worker is built with the app (see vite.config.ts).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .catch((e) => console.warn("Offline mode unavailable:", e));
  });
}
