# Bundled models

| File | What | Source | License |
|---|---|---|---|
| `ultraface-RFB-320.onnx` | Face detector (Ultra-Light-Fast-Generic-Face-Detector-1MB, RFB-320, 1.2 MB). Used at photo import so crops aim for faces. | github.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB | MIT, see `ultraface-LICENSE.txt` |

Runtime: ONNX Runtime Web, bundled by Vite (faces: plain WASM build; subject masks: the WebGPU-capable build, CPU fallback). Since 2026-11-22 there is no separate `public/ort/` copy.
| `u2netp.onnx` | Subject mask (U²-Net small, 4.6 MB): which parts of a photo are the band (people + instruments). Used at import for clutter scoring and keeping text off the band. Chosen 2026-11-21 over silueta (44 MB) and MODNet (26 MB) on the BRAILLE photos (`subject-detection-plan.md`). | github.com/xuebinqin/U-2-Net (ONNX export from github.com/danielgatis/rembg releases v0.0.0) | Apache-2.0, see `u2netp-LICENSE.txt` |
