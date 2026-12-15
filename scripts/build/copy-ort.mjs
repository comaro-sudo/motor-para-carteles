// Used to copy the ONNX Runtime Web WASM files into public/ort/. Since 2026-11-21 Vite bundles the
// runtime files the code imports (faces: plain WASM build; subject masks: WebGPU-capable build), so this
// only removes the old copy (it would ship the 15 MB runtime twice). Runs before `npm run dev`/`build`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
fs.rmSync(path.join(root, 'public/ort'), { recursive: true, force: true });
