import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { renderPng } from "./canvas/render";
import { actions } from "./lib/actions";
import { importImageFile } from "./lib/assets";
import { useDoc } from "./store/docStore";
import { useProject } from "./store/projectStore";

// Handle for automated end-to-end tests and debugging in devtools.
(window as unknown as { __flyer: unknown }).__flyer = { useProject, useDoc, actions, renderPng, importImage: importImageFile };

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
