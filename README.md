# Flyer Engine (Motor para Carteles)

Local-first Windows 11 desktop app for making gig flyers: Tauri v2 + React + Konva.

Enter the event info once, drop in a bunch of photos of the main band, and the engine generates a batch of different flyers to choose from (24 at a time, from 3 layout templates, with colour, B&W and duotone treatments). Tweak any of them on the canvas and export PNGs at true size for Instagram, stories or print.

```powershell
npm install
npm run tauri dev     # desktop app
npm test              # unit tests
```

Shortcut: after `npx tauri build --no-bundle`, run `scripts\setup\make-shortcut.ps1` to get `Flyer Engine.lnk` here.

Docs are in [`docs/`](docs/): [architecture](docs/architecture.md) · [generator](docs/generator.md) · [templates](docs/templates.md) · [file format](docs/file-format.md) · [dev guide](docs/dev-guide.md) · [plan](docs/plan.md) · [todo](docs/todo.md) · [done](docs/done.md) · [spec review](docs/spec-review.md) · [flyer research](docs/flyer-research.md) · [original spec](docs/architecture-spec.md) · [plans](docs/plans/) · [docs index](docs/README.md)
