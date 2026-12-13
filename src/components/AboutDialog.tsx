import { useEffect, useState } from 'react';
import { bundledFonts } from '../lib/fonts';

/** Third-party parts shipped with the app, besides the fonts (listed from public/fonts/fonts.json). */
const OTHER = [
  { name: 'UltraFace RFB-320 face detector', license: 'MIT', file: '/models/ultraface-LICENSE.txt' },
  { name: 'U²-Net small (u2netp) subject mask', license: 'Apache-2.0', file: '/models/u2netp-LICENSE.txt' },
  { name: 'MI-GAN inpainting (clean-up AI fill)', license: 'MIT', file: '/models/migan-LICENSE.txt' },
  { name: 'PP-OCRv4 text detector (clean-up Find text)', license: 'Apache-2.0', file: '/models/ppocr-LICENSE.txt' },
  { name: 'ONNX Runtime & ONNX Runtime Web', license: 'MIT', file: null },
  { name: 'Microsoft DirectML (Windows GPU acceleration)', license: 'Microsoft Redistribution', file: '/licenses/directml-LICENSE.txt' },
  { name: 'Little CMS (CMYK print PDF colour conversion)', license: 'MIT', file: '/licenses/littlecms-LICENSE.txt' },
  { name: 'Compact ICC Profiles — CGATS001Compat-v2-micro (default CMYK profile)', license: 'CC0-1.0 (Public Domain)', file: '/licenses/compact-icc-LICENSE.txt' },
  { name: 'QR Code Generator (qrcode-generator)', license: 'MIT', file: null },
  { name: 'Tauri, React, Konva, zustand', license: 'MIT / Apache-2.0', file: null },
];

/** "About": version and the licences of what ships inside the app (installer-plan.md §6). */
export function AboutDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState<{ title: string; body: string } | null>(null);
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
