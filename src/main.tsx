import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/600.css";
import "@fontsource/space-grotesk/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app/App";
import { startAppearance } from "@/shared/ui";
// Order matters: tokens and base components, then feature styles, then variants.
import "./styles/global.css";
import "./styles/features.css";
import "./styles/components.css";

// Before the first paint, so the window never flashes the default theme or mode.
startAppearance();

const root = document.getElementById("root");
if (!root) throw new Error("index.html needs an element with the id root");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
