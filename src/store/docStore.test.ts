import { beforeEach, describe, expect, it } from 'vitest';
import { makeText, newDoc } from '../model/doc';
import { useDoc } from './docStore';

describe('editor group history', () => {
  beforeEach(() => useDoc.getState().loadDoc({ ...newDoc(), elements: [makeText({ id: 'a', x: 0.1 }), makeText({ id: 'b', x: 0.3 }), makeText({ id: 'locked', locked: true, x: 0.5 })] }, null));
  it('moves a selection atomically and skips locked layers and duplicate drag-end commits', () => {
    const s = useDoc.getState(); s.selectMany(['a', 'b', 'locked']);
    const moves = [{ id: 'a', x: 0.2, y: 0.4 }, { id: 'b', x: 0.4, y: 0.4 }, { id: 'locked', x: 0.6, y: 0.4 }];
    s.moveMany(moves); s.moveMany(moves);
    expect(useDoc.getState().past).toHaveLength(1);
    expect(useDoc.getState().doc.elements.map((e) => e.x)).toEqual([0.2, 0.4, 0.5]);
    s.undo();
    expect(useDoc.getState().doc.elements.map((e) => e.x)).toEqual([0.1, 0.3, 0.5]);
    s.redo();
    expect(useDoc.getState().doc.elements.map((e) => e.x)).toEqual([0.2, 0.4, 0.5]);
  });
  it('shift selection toggles members and deletion is one undo step', () => {
    const s = useDoc.getState(); s.select('a'); s.select('b', true);
    expect(useDoc.getState().selectedIds).toEqual(['a', 'b']);
    s.removeSelected();
    expect(useDoc.getState().doc.elements.map((e) => e.id)).toEqual(['locked']);
    s.undo();
    expect(useDoc.getState().doc.elements).toHaveLength(3);
  });

  it('merges rapid consecutive edits with the same mergeKey into a single undo step', () => {
    const s = useDoc.getState();
    s.updateElement('a', { x: 0.15 }, 'pos:a');
    s.updateElement('a', { x: 0.2 }, 'pos:a');
    s.updateElement('a', { x: 0.25 }, 'pos:a');
    expect(useDoc.getState().past).toHaveLength(1);
    expect((useDoc.getState().doc.elements[0] as any).x).toBe(0.25);

    // Different mergeKey creates a new step
    s.updateElement('a', { fontSize: 0.08 }, 'font:a');
    expect(useDoc.getState().past).toHaveLength(2);

    s.undo();
    expect((useDoc.getState().doc.elements[0] as any).fontSize).not.toBe(0.08);
    expect((useDoc.getState().doc.elements[0] as any).x).toBe(0.25);

    s.undo();
    expect((useDoc.getState().doc.elements[0] as any).x).toBe(0.1);
  });

  it('reorders layers and undoes/redoes correctly', () => {
    const s = useDoc.getState();
    expect(useDoc.getState().doc.elements.map((e) => e.id)).toEqual(['a', 'b', 'locked']);

    // Move 'a' up by 1 -> ['b', 'a', 'locked']
    s.moveElement('a', 1);
    expect(useDoc.getState().doc.elements.map((e) => e.id)).toEqual(['b', 'a', 'locked']);

    // Move 'a' to top -> ['b', 'locked', 'a']
    s.moveElement('a', 'top');
    expect(useDoc.getState().doc.elements.map((e) => e.id)).toEqual(['b', 'locked', 'a']);

    // Move 'a' to bottom -> ['a', 'b', 'locked']
    s.moveElement('a', 'bottom');
    expect(useDoc.getState().doc.elements.map((e) => e.id)).toEqual(['a', 'b', 'locked']);

    // Undo restores the 'top' state
    s.undo();
    expect(useDoc.getState().doc.elements.map((e) => e.id)).toEqual(['b', 'locked', 'a']);

    // Redo brings back the 'bottom' state
    s.redo();
    expect(useDoc.getState().doc.elements.map((e) => e.id)).toEqual(['a', 'b', 'locked']);
  });
});
