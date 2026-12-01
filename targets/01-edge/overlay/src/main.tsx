// THE NAIVE WAY. This file replaces the app's main.tsx only when you run with NAIVE=1.
// It calls the model from the browser, so the build tool copies the key into the page script.
import "@fontsource-variable/bricolage-grotesque/standard.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

async function summarise(text: string) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: AbortSignal.timeout(30_000),
    headers: {
      "x-api-key": import.meta.env.VITE_ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 500, messages: [{ role: "user", content: text }] }),
  });
  return response.json();
}

Object.assign(window, { summarise });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
