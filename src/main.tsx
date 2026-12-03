import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { renderPng, renderThumbnail } from "./canvas/render";
import { actions, batchTimings, buildEnv, ensureCutouts, openFromJson, prepTimings } from "./lib/actions";
import { buildFlyer, cutsFaces } from "./model/generator";
import { findText, inpaint } from "./lib/ai";
import { importImageFile, importTimings } from "./lib/assets";
import { cleanLogo, cleanPhoto, dupes } from "./lib/clean";
import { compareBackends, subjectBackend, subjectStats } from "./lib/subject";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { measureText } from "./lib/measure";
import { ensureFamily } from "./lib/fonts";
import { blockOverlaps, faceOverlaps, textBox } from "./model/faceLayout";
import { photoResolution } from "./model/photoMetrics";
import { clutterOf } from "./model/subject";
import * as experimental from "./model/effects/experimental";
import { useDoc } from "./store/docStore";
import { useProject } from "./store/projectStore";

// Handle for automated end-to-end tests and debugging in devtools.
(window as unknown as { __flyer: unknown }).__flyer = { ensureFamily, experimental, buildFlyer, cutsFaces, buildEnv, ensureCutouts, ai: { findText, inpaint }, closeWindow: () => getCurrentWindow().close(), compareBackends, subjectBackend, subjectStats, clutterOf, clean: { cleanPhoto, cleanLogo, dupes }, photoResolution, useProject, useDoc, actions, renderPng, renderThumbnail, importImage: importImageFile, importTimings, batchTimings, prepTimings, openFromJson, coversFace: (doc: Parameters<typeof faceOverlaps>[0]) => faceOverlaps(doc, measureText).length > 0, faceOverlaps: (doc: Parameters<typeof faceOverlaps>[0]) => faceOverlaps(doc, measureText), textBox: (el: Parameters<typeof textBox>[0], W: number, H: number) => textBox(el, W, H, measureText), blockOverlaps: (doc: Parameters<typeof blockOverlaps>[0]) => blockOverlaps(doc, measureText) };

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
