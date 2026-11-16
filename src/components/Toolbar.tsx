import { useRef } from 'react';
import { actions } from '../lib/actions';
import { useFonts } from '../lib/fonts';
import { useUi } from '../store/uiStore';
import { useDoc } from '../store/docStore';

export function Toolbar() {
  const fileName = useDoc((s) => s.fileName);
  const dirty = useDoc((s) => s.dirty);
  const canUndo = useDoc((s) => s.past.length > 0);
  const canRedo = useDoc((s) => s.future.length > 0);
  const undo = useDoc((s) => s.undo);
  const redo = useDoc((s) => s.redo);
  const addText = useDoc((s) => s.addText);
  const fontStatus = useFonts((s) => s.status);
  const fontCount = useFonts((s) => s.families.length);
  const fileInput = useRef<HTMLInputElement>(null);

  return (
    <header className="toolbar">
      <div className="brand">FLYER ENGINE</div>
      <div className="tb-group">
        <button onClick={actions.newFile} title="New (Ctrl+N)">New</button>
        <button onClick={actions.open} title="Open (Ctrl+O)">Open</button>
        <button onClick={() => actions.save()} title="Save (Ctrl+S)">Save</button>
        <button onClick={() => actions.save(true)} title="Save As (Ctrl+Shift+S)">Save As</button>
      </div>
      <div className="tb-group">
        <button onClick={() => useUi.getState().openShowDialog('edit')} title="Photos, date, venue, bands">
          Show details
        </button>
      </div>
      <div className="tb-group">
        <button onClick={() => addText()} title="Add text (T)">+ Text</button>
        <button onClick={() => fileInput.current?.click()} title="Add image (or drop files on the canvas)">+ Image</button>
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
        <button onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">Undo</button>
        <button onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)">Redo</button>
      </div>
      <div className="tb-spacer" />
      <span className="tb-meta">
        {fontStatus === 'loading' ? 'Scanning fonts…' : `${fontCount} font families`}
      </span>
      <span className="tb-meta file">
        {fileName ?? 'Untitled'}
        {dirty ? ' •' : ''}
      </span>
      <button className="primary" onClick={actions.exportPng} title="Export PNG (Ctrl+E)">Export PNG</button>
    </header>
  );
}
