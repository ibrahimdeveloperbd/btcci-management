import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import "./i18n";
import { applyBranding } from "./core/branding";
import App from "./App";

applyBranding(null, null); // platform defaults until a tenant's branding loads

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
