import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { registerServiceWorker } from "./pwa/registerServiceWorker";

// The live depot on its own lives at /view.html (its own entry, src/viewer), and a recorded lab day at /day.html
// (src/day). /view and /day are the short forms: hosting serves index.html for any unknown path, so send them on,
// keeping the query.
const page = { "/view": "/view.html", "/day": "/day.html" }[window.location.pathname.replace(/\/+$/, "")];
if (page) {
  window.location.replace(`${page}${window.location.search}`);
} else {
  createRoot(document.getElementById("root")!).render(<App />);
  registerServiceWorker();
}
