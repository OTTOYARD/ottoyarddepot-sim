// The recorded day's own entry (day.html): the depot scene, a day's file and its controls, without the cockpit around it.
import { createRoot } from "react-dom/client";
import DayPage from "./DayPage";
import "../index.css";

createRoot(document.getElementById("root")!).render(<DayPage />);
