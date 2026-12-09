import { createRoot } from "react-dom/client";
import "./styles/kanu.css";
import { App } from "./App";

// Sin StrictMode: el arranque (init) y los lienzos WebGL deben crearse una sola vez, como antes.
createRoot(document.getElementById("root")!).render(<App />);
