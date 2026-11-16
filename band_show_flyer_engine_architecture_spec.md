# Local Band Show Flyer Engine (Windows 11) — Architecture & Implementation Spec

## 1. Executive Summary
The **Band Show Flyer Engine** is a local-first, offline-capable desktop/web-hybrid application designed for Windows 11. It enables promoters, venues, and musicians to rapidly generate print-ready (300 DPI CMYK/RGB) and social-media-optimized (1080x1920, 1080x1350, 1080x1080) gig flyers using procedural layouts, generative/shader-based textures, customizable typography, and automated band/venue asset management.

---

## 2. Core System Requirements (Windows 11)
* **OS:** Windows 11 (22H2 or newer) with WSL2 (optional, for Linux-native build tools) or native Windows PowerShell 7+.
* **Runtime Environments:**
  * **Node.js (v20+ LTS):** For the UI, canvas rendering engine, and local web server.
  * **Python (3.11+):** For local background removal, image upscaling, halftone/dither processing, and batch PDF/CMYK conversion.
* **Graphics/GPU:** DirectX 12 compatible GPU (for WebGL/WebGPU shaders and optional local AI background removal/generation).
* **System Fonts:** Direct access to `C:\Windows\Fonts` and `%LOCALAPPDATA%\Microsoft\Windows\Fonts` so users can use their installed local typefaces without manual uploads.

---

## 3. Recommended Open-Source Repositories to Clone
To avoid reinventing the wheel, clone and integrate the following battle-tested repositories as submodules or reference architectures:

### A. Canvas & Visual Editor Foundations
1. **Polotno / Konva.js (`lavrton/konva` & `lavrton/react-konva`)**
   * **URL:** `https://github.com/lavrton/konva`
   * **Why clone:** High-performance 2D HTML5 Canvas framework with built-in object snapping, rotation, bounding boxes, layer management, and high-DPI export (`pixelRatio: 4` for 300 DPI print).
2. **Fabric.js (`fabricjs/fabric.js`)** *(Alternative to Konva)*
   * **URL:** `https://github.com/fabricjs/fabric.js`
   * **Why clone:** Superior built-in text-on-path, curved text, and SVG-to-canvas parsing—critical for punk, metal, and psych-rock flyer typography.
3. **Suika Editor (`F-star/suika`)**
   * **URL:** `https://github.com/F-star/suika`
   * **Why clone:** A lightweight, open-source Figma-like 2D canvas editor written in TypeScript. Great boilerplate for infinite canvas zooming, artboard presets, and keyboard shortcuts.

### B. Aesthetic Effects, Textures & Halftones (Crucial for Gig Flyers)
4. **Ditherpunk / Image Dithering (`ytiurin/ditherjs` or `cyril-m/dither-me-this`)**
   * **URL:** `https://github.com/ytiurin/ditherjs`
   * **Why clone:** Instant Floyd-Steinberg, Atkinson, and Bayer matrix dithering to turn clean band photos into gritty xerox/zine-style punk/hardcore graphics.
5. **GLFX.js (`evanw/glfx.js`)**
   * **URL:** `https://github.com/evanw/glfx.js`
   * **Why clone:** Real-time WebGL image effects (halftone dots, ink bleed, lens distortion, noise, vignette, RGB split) running at 60fps on Windows 11 GPUs.
6. **Paper.js (`paperjs/paper.js`)**
   * **URL:** `https://github.com/paperjs/paper.js`
   * **Why clone:** Vector geometry scripting for generating procedural sunbursts, distressed borders, wavy dividers, and psychedelic grids.

### C. Local Image Processing & Automation (Python Backend)
7. **Rembg (`danielgatis/rembg`)**
   * **URL:** `https://github.com/danielgatis/rembg`
   * **Why clone:** One-click local AI background removal (U2-Net/BiRefNet) for cutting out band members, vocalists, or instruments from live concert photos with zero cloud dependency.
8. **Pillow (`python-pillow/Pillow`) & ReportLab**
   * **URL:** `https://github.com/python-pillow/Pillow`
   * **Why clone:** Handles ICC color profile conversion (sRGB to CMYK US Web Coated SWOP v2) and generates bleed/crop marks for local print shops.

### D. Desktop Packaging & Local Font Access
9. **Tauri (`tauri-apps/tauri`)**
   * **URL:** `https://github.com/tauri-apps/tauri`
   * **Why clone:** Packages the web-based flyer engine into a native Windows 11 `.exe` (~10MB installer vs. Electron's ~150MB) using WebView2, while giving Rust/JS direct access to the Windows local filesystem and `C:\Windows\Fonts`.
10. **Local Font Access / OpenType.js (`opentypejs/opentype.js`)**
    * **URL:** `https://github.com/opentypejs/opentype.js`
    * **Why clone:** Parses `.ttf` and `.otf` files directly from the Windows font directory to convert text into editable vector paths (allowing custom distressing, warping, and outlining).

---

## 4. System Architecture

```text
+-------------------------------------------------------------------+
|                     Windows 11 Host Environment                   |
|                                                                   |
|  +-------------------------------------------------------------+  |
|  |                  Tauri Desktop Shell (Rust)                 |  |
|  |  - Native File Dialogs (Save/Load .flyer JSON projects)     |  |
|  |  - Windows Font Enumeration (C:\Windows\Fonts)              |  |
|  |  - Local Asset Folder Watcher (Logos, Textures, Overlays)   |  |
|  +------------------------------+------------------------------+  |
|                                 | IPC / Localhost API             |
|  +------------------------------v------------------------------+  |
|  |               Frontend Flyer Canvas (React/TS)              |  |
|  |  - Konva / Fabric.js Stage (Multi-Artboard: IG, Story, A4)  |  |
|  |  - WebGL Shader Pipeline (Halftone, Xerox, Grain, Duo-tone) |  |
|  |  - Auto-Layout Engine (Headliner / Support / Venue Grid)    |  |
|  +------------------------------+------------------------------+  |
|                                 | Local REST / Subprocess         |
|  +------------------------------v------------------------------+  |
|  |            Python Sidecar Worker (FastAPI / CLI)            |  |
|  |  - rembg (Offline Band Photo Cutouts)                       |  |
|  |  - Pillow + LittleCMS (300 DPI CMYK + Bleed/Crop Marks)     |  |
|  |  - QR Code Generator (Ticket Link / Spotify Playlist)       |  |
|  +-------------------------------------------------------------+  |
+-------------------------------------------------------------------+
```

---

## 5. Key Engine Features & Modules

### 5.1 Smart Lineup & Hierarchy Engine
Instead of manually dragging text boxes every time, the engine uses a structured **Show Data Schema** (`show.json`):
* **Tier 1 (Headliner):** Auto-scales to fill 80–90% of safe width; supports `.png`/`.svg` transparent band logos *or* fallback display font.
* **Tier 2 (Direct Support):** Scaled to 55–65% of Headliner visual weight.
* **Tier 3 (Local Openers):** Auto-arranged in balanced horizontal rows separated by customizable glyphs (`•`, `//`, `†`, `★`, `|`).
* **Metadata Block:** Date, Day of Week, Venue Name, Address, Doors/Show Time, Age Limit (`ALL AGES`, `18+`, `21+`), Ticket Price (`$15 ADV / $20 DOS`), and Promoter Logo.

### 5.2 Multi-Format Simultaneous Sync (Master -> Variants)
Design once on a **Master Artboard** (e.g., `4:5 Instagram Portrait - 1080x1350px`), and the engine automatically reflows elements into linked child artboards:
* **Instagram Story / TikTok (`9:16` - `1080x1920px`)**
* **Square Post (`1:1` - `1080x1080px`)**
* **Print Handbill (`A5 / Half-Letter` - `1748x2480px @ 300 DPI` + `3mm` bleed)**
* **Facebook Event Banner (`16:9` - `1920x1005px`)**

### 5.3 Procedural Texture & "Grit" Stack
Non-destructive adjustment layers applied over the composite or individual band layers:
* **Xerox / Photocopy Simulator:** High-contrast threshold + toner dust + edge burn.
* **Duotone / Risograph Mapper:** Maps luminance values to two user-selectable ink colors (e.g., *Fluorescent Pink + Black* or *Acid Yellow + Royal Blue*) with multiply blend modes.
* **Paper & Fold Overlays:** Built-in library of scanned folded paper creases, wheatpaste glue wrinkles, tape strips, and vinyl ringwear with `Multiply` / `Screen` blending.

### 5.4 Local Asset Vault
A structured directory on the user's Windows drive (`Documents\FlyerEngine\Vault\`):
* `/bands/` — Drop a band's `.png` or `.svg` logo once; typing the band's name in future flyers automatically pulls their logo and social handle.
* `/venues/` — Pre-configured venue presets (address, capacity, default age restriction, venue logo).
* `/textures/` — High-res PNG overlays (halftones, grunge, borders, skulls, stars, lightning).

---

## 6. Directory Structure & Setup Script (Windows 11)

### Target Project Layout
```text
band-flyer-engine/
├── src-tauri/                 # Rust backend (Windows filesystem, font scanner)
├── src/
│   ├── canvas/                # Konva/Fabric stage, snapping, alignment guides
│   ├── shaders/               # WebGL halftone, dither, and duotone shaders
│   ├── layout-engine/         # Auto-hierarchy algorithm for band names/logos
│   ├── templates/             # Genre presets (Hardcore, Indie, Synthwave, Metal, Jazz)
│   └── components/            # Inspector UI, Layer Tree, Export Modal
├── worker/                    # Python sidecar (rembg, CMYK PDF export, QR generator)
│   ├── main.py
│   └── requirements.txt
├── vendor/                    # Cloned reference repos
└── package.json
```

### Quick-Start Cloning Script (PowerShell)
Run this in Windows Terminal (PowerShell) to scaffold the workspace and pull the core dependencies:

```powershell
# Create workspace
mkdir C:\Dev\band-flyer-engine
cd C:\Dev\band-flyer-engine
mkdir vendor

# Clone essential reference & engine repositories
git clone https://github.com/lavrton/konva.git vendor/konva
git clone https://github.com/evanw/glfx.js.git vendor/glfx
git clone https://github.com/ytiurin/ditherjs.git vendor/ditherjs
git clone https://github.com/opentypejs/opentype.js.git vendor/opentypejs
git clone https://github.com/danielgatis/rembg.git vendor/rembg

# Initialize Tauri + React + TypeScript frontend
npm create tauri-app@latest . -- --template react-ts --manager npm

# Install core canvas & typography packages
npm install konva react-konva opentype.js qrcode lucide-react zustand

# Set up Python worker virtual environment for background removal & CMYK print export
python -m venv worker\.venv
.\worker\.venv\Scripts\Activate.ps1
pip install fastapi uvicorn pillow rembg[cpu] reportlab
```

---

## 7. Export Pipeline Specifications

| Export Target | Dimensions | Color Space | Format | Notes |
| :--- | :--- | :--- | :--- | :--- |
| **IG / Social Feed** | `1080 x 1350 px` | sRGB (8-bit) | `.png` / `.jpg` (92%) | Includes auto-generated `@handle` caption copy to clipboard. |
| **IG Story / Reel Cover** | `1080 x 1920 px` | sRGB (8-bit) | `.png` | Displays safe-zone guides for UI overlays (top/bottom 250px). |
| **Print Handbill (A5)** | `1748 x 2480 px` | CMYK (SWOP v2) | `.pdf` (PDF/X-1a) | Includes `0.125"` (`3mm`) bleed and crop marks via ReportLab. |
| **Poster (11" x 17")** | `3300 x 5100 px` | CMYK / sRGB | `.pdf` / `.tiff` | 300 DPI lossless export; vector text preserved where possible. |

---

## 8. Development Roadmap (Phased)
* **Phase 1 (MVP Canvas):** Tauri window + Konva stage + Windows system font loader + basic drag-and-drop image/text layers + PNG export.
* **Phase 2 (Lineup Automation):** Build the JSON-driven Band/Venue vault so typing band names auto-populates logos and balances font sizes.
* **Phase 3 (Shader & Grit Pipeline):** Integrate WebGL halftone, threshold xerox, duotone ink mapping, and blend-mode texture overlays.
* **Phase 4 (Python Print & AI Sidecar):** Hook up `rembg` for one-click photo cutouts and `ReportLab`/`Pillow` for 300 DPI CMYK PDFs with crop marks.