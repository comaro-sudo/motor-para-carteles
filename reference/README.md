# reference/

Study and test material. Nothing in here is shipped or imported by the app, and the contents are git-ignored.

| Folder | Contents | In git? |
|---|---|---|
| `repos/` | Shallow clones of the open-source repos named in the spec. Restore with `scripts/setup/clone-reference-repos.ps1`. | No |
| `flyers/` | Screenshots of real gig flyers used as design references. What they taught us is in `docs/flyer-research.md`. | No (third-party artwork) |
| `test-shows/<band>/` | Real shows for end-to-end testing: `source/` (photos, logo, `event info.txt`), `clean/` (photos with Instagram UI removed), `output/` (generated flyers for review). | No (photos of real people) |

Current test shows:
- `braille/`: BRAILLE (Monterrey metal), Nodriza Estudio, 16 Jan 2027. Run `npm run test:e2e:braille` and review `output/`.
