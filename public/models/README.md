# Bundled models

| File | What | Source | License |
|---|---|---|---|
| `ultraface-RFB-320.onnx` | Face detector (Ultra-Light-Fast-Generic-Face-Detector-1MB, RFB-320, 1.2 MB). Used at photo import so crops aim for faces; candidates down to a score of 0.5 are kept for learning (face-learning-plan.md §2.3). | github.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB | MIT, see `ultraface-LICENSE.txt` |
| `u2netp.onnx` | Subject mask (U²-Net small, 4.6 MB): which parts of a photo are the band (people + instruments). Used at import for clutter scoring and keeping text off the band. Chosen 2026-11-21 over silueta (44 MB) and MODNet (26 MB) on the BRAILLE photos (`subject-detection-plan.md`). | github.com/xuebinqin/U-2-Net (ONNX export from github.com/danielgatis/rembg releases v0.0.0) | Apache-2.0, see `u2netp-LICENSE.txt` |
| `migan-pipeline-v2.onnx` | Inpainting (MI-GAN pipeline v2, 28 MB): image + mask (255 keep, 0 fill) at any size → filled image. Clean… → "Preview AI fill". Loaded only when used. | github.com/Picsart-AI-Research/MI-GAN (ONNX: huggingface.co/andraniksargsyan/migan) | MIT, see `migan-LICENSE.txt` |
| `ppocr-det.onnx` | Text detector (PP-OCRv4 det, 4.7 MB): probability map of text. Clean… → "Find text (AI)". Loaded only when used. | github.com/PaddlePaddle/PaddleOCR (ONNX: huggingface.co/SWHL/RapidOCR) | Apache-2.0, see `ppocr-LICENSE.txt` |
| `face_detection_yunet_2023mar.onnx` | YuNet face detector (0.23 MB), used only for its 5 face points (eyes, nose, mouth corners) to line faces up before SFace. Input 1×3×640×640 BGR. Added 2026-12-14 (face-learning-plan.md §2.1). | huggingface.co/opencv/face_detection_yunet (OpenCV Zoo) | MIT, see `yunet-LICENSE.txt` |
| `face_recognition_sface_2021dec_int8.onnx` | SFace face recognition, int8 (9.9 MB): a 128-number fingerprint per aligned 112×112 face, to recognise the same people across a show's photos. Computed in the face workers in the background after a batch; fingerprints stay in the project. Added 2026-12-14. (The `int8bq` variant needs its weights fed as inputs and isn't used.) | huggingface.co/opencv/face_recognition_sface (OpenCV Zoo) | Apache-2.0, see `sface-LICENSE.txt` |

Runtime: ONNX Runtime Web, bundled by Vite (faces: plain WASM build; subject masks: the WebGPU-capable build, CPU fallback). Since 2026-11-22 there is no separate `public/ort/` copy.
