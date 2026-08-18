import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@pi-desktop/desktop-ui/theme.css";
import "@pi-desktop/desktop-ui/i18n";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
