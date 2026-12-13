import { useRef, useState } from 'react';
import { actions } from '../lib/actions';
import { useFonts } from '../lib/fonts';
import { useDoc } from '../store/docStore';
import { useProject } from '../store/projectStore';
import { linkIn } from '../model/qr';
import { inTauri, printProfileName } from '../lib/backend';
import { modKey } from '../lib/platform';
import { AboutDialog } from './AboutDialog';

export function Toolbar() {
  const view = useProject((s) => s.view);
  const fileName = useProject((s) => s.fileName);
  const dirty = useProject((s) => s.dirty);
  const editorDirty = useDoc((s) => s.past.length > 0);
  const canUndo = useDoc((s) => s.past.length > 0);
  const canRedo = useDoc((s) => s.future.length > 0);
  const undo = useDoc((s) => s.undo);
  const redo = useDoc((s) => s.redo);
  const addText = useDoc((s) => s.addText);
  const fontStatus = useFonts((s) => s.status);
  const fontCount = useFonts((s) => s.families.length);
  const fileInput = useRef<HTMLInputElement>(null);
  const editing = view === 'editor';
  const [about, setAbout] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [pdfMenu, setPdfMenu] = useState<{ profile: string | null } | null>(null);

  return (
    <header className="toolbar">
      <div className="brand">FLYER ENGINE</div>
      <div className="tb-group">
        <button onClick={actions.newFile} title={`New show (${modKey('N')})`}>New</button>
        <button onClick={actions.open} title={`Open (${modKey('O')})`}>Open</button>
        <button onClick={() => actions.save()} title={`Save (${modKey('S')})`}>Save</button>
        <button onClick={() => actions.save(true)} title={`Save As (${modKey('Shift+S')})`}>Save As</button>
      </div>
      {editing && (
        <>
          <div className="tb-group">
            <button onClick={actions.backToGallery} title="Back to all flyers (Esc twice)">
              ← Gallery
            </button>
          </div>
          <div className="tb-group">
            <button onClick={() => addText()} title="Add text (T)">+ Text</button>
            <button
              onClick={() =>
                addText({ text: 'FREE', fontSize: 0.05, fill: '#111111', align: 'center', x: 0.68, y: 0.06, w: 0.22, rotation: -12, name: 'Badge', label: { shape: 'starburst', fill: '#facc15', padding: 0.45 } })
              }
              title="Add a starburst badge (FREE, 18+, 2x1…)"
              data-testid="add-badge"
            >
              + Badge
            </button>
            <button onClick={() => fileInput.current?.click()} title="Add image (or drop files on the canvas)">+ Image</button>
            <span className="qr-add">
              <button onClick={() => (setQr(qr === null ? linkIn(useProject.getState().show.tickets) : null))} title="Add a QR code (tickets link, Instagram, RSVP form)" data-testid="add-qr">
                + QR
              </button>
              {qr !== null && (
                <form
                  className="qr-pop"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void actions.addQr(qr);
                    setQr(null);
                  }}
                >
                  <input autoFocus placeholder="https://… (tickets, Instagram, RSVP)" value={qr} onChange={(e) => setQr(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQr(null)} data-testid="qr-text" />
                  <button type="submit" disabled={!qr.trim()} data-testid="qr-ok">
                    Add
                  </button>
                </form>
              )}
            </span>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) void actions.addImageFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
          <div className="tb-group">
            <button onClick={undo} disabled={!canUndo} title={`Undo (${modKey('Z')})`}>Undo</button>
            <button onClick={redo} disabled={!canRedo} title={`Redo (${modKey('Y')})`}>Redo</button>
          </div>
        </>
      )}
      <div className="tb-spacer" />
      <span className="tb-meta">{fontStatus === 'loading' ? 'Scanning fonts…' : `${fontCount} font families`}</span>
      <span className="tb-meta file">
        {fileName ?? 'Untitled'}
        {dirty || editorDirty ? ' •' : ''}
      </span>
      {editing && (
        <>
          <button onClick={actions.exportPdf} title="PDF for print: 300 dpi, trim and bleed boxes, crop marks on print sizes (RGB: most print shops convert it)" data-testid="export-pdf">
            Export PDF
          </button>
          <span className="qr-add">
            <button
              onClick={async () => {
                if (pdfMenu) return setPdfMenu(null);
                setPdfMenu({ profile: await printProfileName().catch(() => null) });
              }}
              title="CMYK PDF for print"
              data-testid="pdf-more"
            >
              ▾
            </button>
            {pdfMenu && (
              <div className="qr-pop pdf-menu" onMouseLeave={() => setPdfMenu(null)}>
                <button disabled={!inTauri || !pdfMenu.profile} onClick={() => (setPdfMenu(null), void actions.exportPdfCmyk())} data-testid="export-pdf-cmyk" title={inTauri ? 'PDF/X-1a in CMYK through the print profile' : 'Desktop app only'}>
                  CMYK PDF{pdfMenu.profile ? ` (${pdfMenu.profile})` : ''}
                </button>
                <button disabled={!inTauri} onClick={() => (setPdfMenu(null), void actions.choosePrintProfile())} data-testid="print-profile" title="Your print shop's CMYK profile (.icc). Without one: built-in US web coated (SWOP).">
                  Print profile…
                </button>
              </div>
            )}
          </span>
          <button className="primary" onClick={actions.exportPng} title={`Export this flyer as PNG (${modKey('E')})`}>
            Export PNG
          </button>
        </>
      )}
      <button onClick={() => setAbout(true)} title="Version and licences" data-testid="about">
        About
      </button>
      {about && <AboutDialog onClose={() => setAbout(false)} />}
    </header>
  );
}
