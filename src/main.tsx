import { createRoot } from "react-dom/client";
import "./lib/linkDeAcesso";
import BackendMissing from "./components/layout/BackendMissing";
import "./index.css";
import { informarBackend } from './lib/via';
informarBackend();

const root = createRoot(document.getElementById("root")!);

// O App importa o cliente do Supabase, que estoura sem URL. Só carrega o App quando o banco existe.
if (import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) {
  import("./App.tsx").then(({ default: App }) => root.render(<App />));
} else {
  root.render(<BackendMissing />);
}
