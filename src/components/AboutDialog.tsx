import { useEffect, useState } from 'react';
import { bundledFonts } from '../lib/fonts';
import { learnedSummary, learnedThresholdFit, resetFaceLabels } from '../lib/faceLearning';
import { DEFAULT_FACE_THRESHOLD, getMemberModel, MIN_FACES, MIN_PHOTOS, MIN_THRESHOLD_EVIDENCE } from '../model/memberModel';

/** Third-party parts shipped with the app, besides the fonts (listed from public/fonts/fonts.json). */
const OTHER = [
  { name: 'UltraFace RFB-320 face detector', license: 'MIT', file: '/models/ultraface-LICENSE.txt' },
  { name: 'U²-Net small (u2netp) subject mask', license: 'Apache-2.0', file: '/models/u2netp-LICENSE.txt' },
  { name: 'RTMO-s pose model, 8-bit (OpenMMLab MMPose, band members\' heads)', license: 'Apache-2.0', file: '/models/rtmo-LICENSE.txt' },
  { name: 'D-FINE small Objects365, 8-bit (instruments and who plays them)', license: 'Apache-2.0', file: '/models/dfine-LICENSE.txt' },
  { name: 'YuNet face landmarks (OpenCV Zoo, face alignment)', license: 'MIT', file: '/models/yunet-LICENSE.txt' },
  { name: 'SFace face recognition, int8 (OpenCV Zoo, same people across photos)', license: 'Apache-2.0', file: '/models/sface-LICENSE.txt' },
  { name: 'MI-GAN inpainting (clean-up AI fill)', license: 'MIT', file: '/models/migan-LICENSE.txt' },
  { name: 'PP-OCRv4 text detector (clean-up Find text)', license: 'Apache-2.0', file: '/models/ppocr-LICENSE.txt' },
  { name: 'ONNX Runtime & ONNX Runtime Web', license: 'MIT', file: null },
  { name: 'Microsoft DirectML (Windows GPU acceleration)', license: 'Microsoft Redistribution', file: '/licenses/directml-LICENSE.txt' },
  { name: 'Little CMS (CMYK print PDF colour conversion)', license: 'MIT', file: '/licenses/littlecms-LICENSE.txt' },
  { name: 'Compact ICC Profiles — CGATS001Compat-v2-micro (default CMYK profile)', license: 'CC0-1.0 (Public Domain)', file: '/licenses/compact-icc-LICENSE.txt' },
  { name: 'QR Code Generator (qrcode-generator)', license: 'MIT', file: null },
  { name: 'Tauri, React, Konva, zustand', license: 'MIT / Apache-2.0', file: null },
];

/** One line on the learned band-member guess (face-learning-plan.md §2.2). */
function modelStatus(): string {
  const m = getMemberModel();
  if (!m || m.photos < MIN_PHOTOS || m.faces < MIN_FACES)
    return `Band-member guess: still using the built-in rules; it starts learning after ${MIN_PHOTOS} checked photos with ${MIN_FACES} faces (now ${m?.photos ?? 0} photos, ${m?.faces ?? 0} faces).`;
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  return m.active
    ? `Band-member guess: learned from your choices, in use: right ${pct(m.accuracy)} of the time on photos it hadn't seen, vs ${pct(m.rulesAccuracy)} for the built-in rules.`
    : `Band-member guess: learned ${pct(m.accuracy)} vs ${pct(m.rulesAccuracy)} for the built-in rules; not better yet, so the rules stay.`;
}

/** One line on the learned detector sensitivity (face-learning-plan.md §2.3). */
function thresholdStatus(): string {
  const t = learnedThresholdFit();
  if (t.threshold === DEFAULT_FACE_THRESHOLD)
    return `Face detector: built-in sensitivity (score ${DEFAULT_FACE_THRESHOLD}); ${t.evidence} of ${MIN_THRESHOLD_EVIDENCE} corrections needed to tune it (faces you drew that it almost found, boxes you removed).`;
  return `Face detector: tuned to your corrections, score ${t.threshold} instead of ${DEFAULT_FACE_THRESHOLD} (${t.errors} mistakes instead of ${t.errorsDefault} on your checked photos). Used for photos added from now on.`;
}

/** "About": version and the licences of what ships inside the app (installer-plan.md §6). */
export function AboutDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState<{ title: string; body: string } | null>(null);
  const [learned, setLearned] = useState(() => learnedSummary());
  const fonts = [...new Map(bundledFonts().map((f) => [f.family, f])).values()];

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const show = async (title: string, file: string) => {
    try {
      setText({ title, body: await (await fetch(file)).text() });
    } catch {
      setText({ title, body: 'Licence text not found.' });
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal about-dialog" data-testid="about-dialog">
        <h2>Flyer Engine {__APP_VERSION__}</h2>
        <p className="hint">Works fully offline. Fonts shipped with the app keep flyers looking the same on every PC.</p>
        <h3>What the engine has learned</h3>
        <p className="hint" data-testid="learned-summary">
          {learned.photos === 0
            ? 'Nothing yet. Every time you save a photo in "Band faces…", its faces are kept here as examples (on this PC only: box positions, no images, no face fingerprints).'
            : `${learned.faces} faces from ${learned.photos} photos you checked: ${learned.members} band members, ${learned.others} other faces, ${learned.notFaces} boxes that weren't faces, ${learned.drawn} faces the detector missed, ${learned.guessFixed} guesses you corrected. Kept on this PC only (box positions, no images, no face fingerprints).`}{' '}
          {learned.photos > 0 && (
            <button
              className="link"
              onClick={() => {
                resetFaceLabels();
                setLearned(learnedSummary());
              }}
              data-testid="learned-reset"
            >
              Reset
            </button>
          )}
        </p>
        {learned.photos > 0 && (
          <p className="hint" data-testid="learned-model">
            {modelStatus()}
            <br />
            {thresholdStatus()}
          </p>
        )}
        <h3>Fonts</h3>
        <ul>
          {fonts.map((f) => (
            <li key={f.family}>
              <span style={{ fontFamily: `"${f.family}"` }}>{f.family}</span> · SIL Open Font License 1.1 ·{' '}
              <button className="link" onClick={() => void show(f.family, `/fonts/${f.license}`)}>
                licence
              </button>
            </li>
          ))}
        </ul>
        <h3>Other components</h3>
        <ul>
          {OTHER.map((o) => (
            <li key={o.name}>
              {o.name} · {o.license}
              {o.file && (
                <>
                  {' · '}
                  <button className="link" onClick={() => void show(o.name, o.file)}>
                    licence
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        {text && (
          <>
            <h3>{text.title}</h3>
            <pre className="license-text">{text.body}</pre>
          </>
        )}
        <div className="modal-actions">
          <button className="primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
