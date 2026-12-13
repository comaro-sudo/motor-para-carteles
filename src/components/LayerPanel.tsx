import { useDoc } from '../store/docStore';
import { modKey } from '../lib/platform';

export function LayerPanel() {
  const elements = useDoc((s) => s.doc.elements);
  const selectedId = useDoc((s) => s.selectedId);
  const selectedIds = useDoc((s) => s.selectedIds);
  const select = useDoc((s) => s.select);
  const update = useDoc((s) => s.updateElement);
  const move = useDoc((s) => s.moveElement);
  const remove = useDoc((s) => s.removeElement);
  const duplicate = useDoc((s) => s.duplicateElement);

  const topFirst = [...elements].reverse();

  return (
    <aside className="panel layers">
      <h3>Layers</h3>
      {topFirst.length === 0 && <p className="hint">Add text or drop images on the canvas.</p>}
      <ul>
        {topFirst.map((el) => (
          <li
            key={el.id}
            className={selectedIds.includes(el.id) ? 'selected' : ''}
            onMouseDown={(e) => select(el.id, e.shiftKey)}
          >
            <span className="kind">{el.type === 'text' ? 'T' : '▣'}</span>
            <span className={`lname${el.visible ? '' : ' muted'}`}>
              {el.type === 'text' ? el.text.split('\n')[0] || el.name : el.name}
            </span>
            <button
              className="icon"
              title={el.visible ? 'Hide' : 'Show'}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => update(el.id, { visible: !el.visible })}
            >
              {el.visible ? '◉' : '○'}
            </button>
            <button
              className="icon"
              title={el.locked ? 'Unlock' : 'Lock'}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => update(el.id, { locked: !el.locked })}
            >
              {el.locked ? '🔒' : '🔓'}
            </button>
          </li>
        ))}
      </ul>
      {selectedId && (
        <div className="layer-actions">
          <button onClick={() => move(selectedId, 'top')} title="Bring to front">⤒</button>
          <button onClick={() => move(selectedId, 1)} title={`Bring forward (${modKey(']')})`}>↑</button>
          <button onClick={() => move(selectedId, -1)} title={`Send backward (${modKey('[')})`}>↓</button>
          <button onClick={() => move(selectedId, 'bottom')} title="Send to back">⤓</button>
          <button onClick={() => duplicate(selectedId)} title={`Duplicate (${modKey('D')})`}>⧉</button>
          <button onClick={() => remove(selectedId)} title="Delete (Del)">✕</button>
        </div>
      )}
    </aside>
  );
}
