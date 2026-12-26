import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { renderPng, renderThumbnail } from "./canvas/render";
import { actions, backfillFaceIds, batchTimings, buildEnv, ensureCutouts, openFromJson, prepTimings, thumbsIdle } from "./lib/actions";
import { buildFlyer, cutsFaces } from "./model/generator";
import { findText, inpaint } from "./lib/ai";
import { importImageFile, importTimings } from "./lib/assets";
import { cleanLogo, cleanPhoto, dupes } from "./lib/clean";
import { clearSubjectCache, compareBackends, subjectBackend, subjectFor, subjectStats } from "./lib/subject";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { measureText } from "./lib/measure";
import { ensureFamily } from "./lib/fonts";
import { blockOverlaps, faceOverlaps, textBox } from "./model/faceLayout";
import { photoResolution } from "./model/photoMetrics";
import { clutterOf } from "./model/subject";
import * as experimental from "./model/effects/experimental";
import { useDoc } from "./store/docStore";
import { useProject } from "./store/projectStore";
import { refreshMemberModel } from "./lib/faceLearning";
import { fingerprintFaces, setEdgeSearch, setTileSearch } from "./lib/faces";
import { outputsAtOnce, pngOf, thumbOf } from "./canvas/output";
import { closeRenderPool, renderInWorker } from "./canvas/renderPool";
import { mirrorCacheStats } from "./canvas/attrs";
import { searchEdges } from "./lib/faceDetect";
import { computeFaceIds, webModels as webFaceIdModels } from "./lib/faceIds";
import { aiSface, aiYunet } from "./lib/backend";
import { initImagingWasm, isImagingWasmReady, runWasmCutoutAlpha, runWasmFolds, runWasmGrain, runWasmPaper, runWasmPatchFill, runWasmSnap } from "./lib/imagingWasm";
import { snap, snapTargets } from "./model/snap";
import { initModelWasm, isModelWasmReady, wasmParseProject, wasmSerializeProject } from "./lib/modelWasm";
import { parseProject, serializeProject } from "./model/doc";
import { rustAb, setRustAb } from "./lib/rustAb";
import { assetMemoryStats, clearAssets, getBlob, importFolderImages, makeMirrorAsset } from "./lib/assets";
import { exportBatchPngsNative, exportCacheAsset, exportClearCache, exportRgbPdf, pickSourceFolder, renderThumbsBatchNative, thumbCacheAsset, writeExport } from "./lib/backend";
import { cutoutAlpha } from "./model/effects/cutout";
import { folds, grain, paper } from "./model/effects/grit";
import { patchFill } from "./model/imaging/repair";
import { printPdf } from "./model/pdf";
import { memberFaces, mirroredFaces, setSoftFaces } from "./model/mirror";
import { extraHeads, mayBeCrowd, setHeads } from "./model/heads";
import { clearHeadsCache, clearInstrumentsCache, headsFor, instrumentsFor, instrumentStats, poseStats, setHeadSearch, setInstrumentSearch } from "./lib/pose";
import { crowdLimits, setCrowdRule } from "./model/instruments";
import { setRunsheetColumns } from "./model/templates/runsheet";

void initImagingWasm();
void initModelWasm();
// The member guess learned from this PC's Faces-dialog labels (used only once it beats the fixed rules).
refreshMemberModel();

// Handle for automated end-to-end tests and debugging in devtools.
(window as unknown as { __flyer: unknown }).__flyer = {
  ensureFamily, experimental, buildFlyer, cutsFaces, buildEnv, ensureCutouts,
  ai: { findText, inpaint },
  closeWindow: () => getCurrentWindow().close(),
  compareBackends, subjectBackend, subjectStats, clutterOf,
  clean: { cleanPhoto, cleanLogo, dupes },
  photoResolution, useProject, useDoc, actions, renderPng, renderThumbnail, pngOf, thumbOf, outputsAtOnce,
  importImage: importImageFile, importTimings, batchTimings, prepTimings, openFromJson,
  isImagingWasmReady, backfillFaceIds, setSoftFaces, setTileSearch, setEdgeSearch,
  setHeads, extraHeads, headsFor, poseStats, clearHeadsCache, setHeadSearch,
  instrumentsFor, instrumentStats, clearInstrumentsCache, setInstrumentSearch, setCrowdRule, crowdLimits, memberFaces, mayBeCrowd, setRunsheetColumns,
  ab: {
    flags: rustAb, setFlags: setRustAb, initImagingWasm,
    ts: { grain, paper, folds, cutoutAlpha, patchFill, printPdf, snap, snapTargets },
    wasm: { grain: runWasmGrain, paper: runWasmPaper, folds: runWasmFolds, cutoutAlpha: runWasmCutoutAlpha, patchFill: runWasmPatchFill, snap: runWasmSnap },
    model: { ready: isModelWasmReady, parseProject: wasmParseProject, serializeProject: wasmSerializeProject },
    tsModel: { parseProject, serializeProject },
    pickSourceFolder, importFolderImages, makeMirrorAsset, mirroredFaces, clearAssets, exportRgbPdf,
    subjectFor, clearSubjectCache, headsFor, clearHeadsCache, instrumentsFor, clearInstrumentsCache, thumbsIdle, getBlob, thumbCacheAsset, renderThumbsBatchNative,
    exportCacheAsset, exportClearCache, exportBatchPngsNative, writeExport, assetMemoryStats, mirrorCacheStats, searchEdges, renderInWorker, closeRenderPool, fingerprintFaces, computeFaceIds, webFaceIdModels, aiYunet, aiSface,
  },
  coversFace: (doc: Parameters<typeof faceOverlaps>[0]) => faceOverlaps(doc, measureText).length > 0,
  faceOverlaps: (doc: Parameters<typeof faceOverlaps>[0]) => faceOverlaps(doc, measureText),
  textBox: (el: Parameters<typeof textBox>[0], W: number, H: number) => textBox(el, W, H, measureText),
  blockOverlaps: (doc: Parameters<typeof blockOverlaps>[0]) => blockOverlaps(doc, measureText),
};

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
