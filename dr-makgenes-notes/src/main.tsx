import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import PatientScreen from "./components/PatientScreen";

const isPatientScreen =
  new URLSearchParams(location.search).get("view") === "patient";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {isPatientScreen ? <PatientScreen /> : <App />}
  </React.StrictMode>,
);

// Offline support: the service worker is built with the app (see vite.config.ts).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .catch((e) => console.warn("Offline mode unavailable:", e));
  });
}
