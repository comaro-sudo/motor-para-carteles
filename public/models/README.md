# Bundled models

| File | What | Source | License |
|---|---|---|---|
| `ultraface-RFB-320.onnx` | Face detector (Ultra-Light-Fast-Generic-Face-Detector-1MB, RFB-320, 1.2 MB). Used at photo import so crops aim for faces. | github.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB | MIT, see `ultraface-LICENSE.txt` |

Runtime: ONNX Runtime Web (WASM, CPU), copied into `public/ort/` by `scripts/copy-ort.mjs` (git-ignored).
