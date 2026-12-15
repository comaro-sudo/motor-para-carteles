/**
 * "Band faces" dialog (docs/plans/faces/band-faces-plan.md §3.2 / §3.3b): the whole photo with every face box.
 * Green = band member, grey = other face (crowd, wall poster). Click a box to switch it, drag on the photo
 * to add a missed member, ✕ to remove a box that isn't a face. Save → `actions.setFaces` (the photo's
 * faces become exactly these members; its held-back flyers are rebuilt). Walks through `facesQueue`.
 */
import { useEffect, useRef, useState } from 'react';
import { actions } from '../lib/actions';
import { useAssetUrls } from '../lib/assets';
import { ensureFaceIds, recordKeptIdentityGuesses } from '../lib/faceLearning';
import { identityGuess, knownPeople } from '../model/faceIds';
import { facesUnsure, memberFaces } from '../model/mirror';
import type { Crop } from '../model/types';
import { useProject } from '../store/projectStore';

/** `match`: this face looks like someone the user marked in another photo (pre-marked that way). */
type Box = Crop & { member: boolean; match?: { member: boolean; photoName: string } };

const sameBox = (a: Crop, b: Crop) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.w - b.w) < 1e-6 && Math.abs(a.h - b.h) < 1e-6;

export function FacesDialog() {
  const queue = useProject((s) => s.facesQueue);
  const assets = useProject((s) => s.assets);
  const heldBack = useProject((s) => s.heldBack);
  const urls = useAssetUrls((s) => s.urls);
  const [i, setI] = useState(0);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const id = queue?.[Math.min(i, (queue?.length ?? 1) - 1)];
  const a = id ? assets[id] : undefined;

  const [touched, setTouched] = useState(false);
  const [idsReady, setIdsReady] = useState(0);

  // Load this photo's faces: the user's own if set, else the engine's guess (members vs the rest), where a
  // face that looks like someone the user marked in another photo of the show comes pre-marked the same way.
  const loadedFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!a) return;
    // A fingerprint refresh (idsReady) only reloads a photo the user hasn't changed yet.
    if (loadedFor.current === a.id && touched) return;
    loadedFor.current = a.id;
    setTouched(false);
    const faces = a.analysis?.faces ?? [];
    if (a.analysis?.facesManual) {
      setBoxes([...faces.map((f) => ({ ...f, member: true })), ...(a.analysis.otherFaces ?? []).map((f) => ({ ...f, member: false }))]);
    } else {
      const members = memberFaces(faces, a);
      const people = knownPeople(useProject.getState().assets);
      setBoxes(
        faces.map((f) => {
          const g = identityGuess(a, f, people);
          return { ...f, member: g ? g.member : members.some((m) => sameBox(m, f)), ...(g ? { match: { member: g.member, photoName: g.photoName } } : {}) };
        }),
      );
    }
  }, [id, idsReady]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setI(0), [queue]);

  // Projects made before fingerprints existed: compute them for the show's photos in the background, then
  // refresh this photo's pre-marks (unless the user already changed something).
  useEffect(() => {
    if (!queue) return;
    const { show, assets: all } = useProject.getState();
    const missing = show.photoIds.filter((p) => all[p]?.analysis?.faces?.length && !all[p]?.analysis?.faceIds?.length);
    if (!missing.length) return;
    let live = true;
    void ensureFaceIds(all, missing).then((next) => {
      if (!live || next === all) return;
      useProject.setState((s) => ({ assets: { ...s.assets, ...Object.fromEntries(missing.filter((p) => next[p]).map((p) => [p, next[p]])) } }));
      setIdsReady((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [queue]);

  if (!queue || !a) return null;
  const close = () => useProject.setState({ facesQueue: null });
  const reasons = [...new Set(heldBack.filter((h) => h.photoId === id).map((h) => h.reason))];
  const heldCount = heldBack.filter((h) => h.photoId === id).length;
  const unsureWhy = facesUnsure(a);
  const at = (e: React.MouseEvent) => {
    const r = frame.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const next = () => (i + 1 < queue.length ? setI(i + 1) : close());
  const save = async () => {
    // Pre-marked "same person" guesses the user kept: after 5 they apply by themselves (face-learning-plan.md Q3).
    recordKeptIdentityGuesses(boxes.filter((b) => b.match && b.match.member === b.member).length);
    const strip = ({ member: _m, match: _x, ...c }: Box): Crop => c;
    await actions.setFaces(a.id, boxes.filter((b) => b.member).map(strip), boxes.filter((b) => !b.member).map(strip));
    next();
  };
  const members = boxes.filter((b) => b.member).length;

  return (
    <div className="modal-backdrop" style={{ zIndex: 30 }} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal faces-dialog" role="dialog" aria-label="Band faces" data-testid="faces-dialog">
        <h2>
          Band faces <span className="hint">{a.name}{queue.length > 1 ? ` · ${i + 1} of ${queue.length}` : ''}</span>
        </h2>
        {reasons.length > 0 ? (
          <p className="faces-why" data-testid="faces-why">
            {heldCount} flyer{heldCount === 1 ? '' : 's'} held back: {reasons.join('; ')}.
          </p>
        ) : (
          unsureWhy && (
            <p className="faces-why" data-testid="faces-why">
              Worth checking: {unsureWhy}.
            </p>
          )
        )}
        <p className="hint">
          Green = band member, grey dashed = other face (crowd, poster). Click a box to switch it, drag on the photo to add a missed member; hover a box for ✕ to remove one that isn't a face.
        </p>
        <div
          className="faces-frame"
          ref={frame}
          data-testid="faces-frame"
          onMouseDown={(e) => {
            if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('faces-img')) return;
            const p = at(e);
            setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
          }}
          onMouseMove={(e) => drag && setDrag({ ...drag, ...((p) => ({ x1: p.x, y1: p.y }))(at(e)) })}
          onMouseUp={() => {
            if (!drag) return;
            const b = { x: Math.min(drag.x0, drag.x1), y: Math.min(drag.y0, drag.y1), w: Math.abs(drag.x1 - drag.x0), h: Math.abs(drag.y1 - drag.y0) };
            setDrag(null);
            if (b.w > 0.01 && b.h > 0.01) {
              setTouched(true);
              setBoxes((bs) => [...bs, { ...b, member: true }]);
            }
          }}
        >
          <img className="faces-img" src={urls[a.id] ?? ''} alt={a.name} draggable={false} />
          {boxes.map((b, k) => (
            <div
              key={k}
              className={`face-box ${b.member ? 'member' : 'other'}`}
              style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
              title={b.member ? 'Band member (click: not a member)' : 'Other face (click: band member)'}
              data-testid="face-box"
              data-member={b.member ? '1' : '0'}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => {
                setTouched(true);
                setBoxes((bs) => bs.map((x, j) => (j === k ? { ...x, member: !x.member } : x)));
              }}
            >
              {b.match && (
                <span className="face-match" title={`Looks like the ${b.match.member ? 'band member' : 'other face'} you marked in ${b.match.photoName}`}>
                  = {b.match.photoName.length > 22 ? `…${b.match.photoName.slice(-20)}` : b.match.photoName}
                </span>
              )}
              <button
                className="face-remove"
                title="Not a face"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setTouched(true);
                  setBoxes((bs) => bs.filter((_, j) => j !== k));
                }}
              >
                ✕
              </button>
            </div>
          ))}
          {drag && (
            <div
              className="face-box drawing"
              style={{ left: `${Math.min(drag.x0, drag.x1) * 100}%`, top: `${Math.min(drag.y0, drag.y1) * 100}%`, width: `${Math.abs(drag.x1 - drag.x0) * 100}%`, height: `${Math.abs(drag.y1 - drag.y0) * 100}%` }}
            />
          )}
        </div>
        <div className="faces-tools">
          <span className="hint" data-testid="faces-count">
            {members} band member{members === 1 ? '' : 's'} · {boxes.length - members} other face{boxes.length - members === 1 ? '' : 's'}
          </span>
          <button type="button" onClick={() => (setTouched(true), setBoxes((bs) => bs.map((b) => ({ ...b, member: true }))))}>All members</button>
          <button type="button" onClick={() => (setTouched(true), setBoxes((bs) => bs.map((b) => ({ ...b, member: false }))))}>None are members</button>
        </div>
        <div className="modal-actions">
          {queue.length > 1 && (
            <button type="button" disabled={i === 0} onClick={() => setI(i - 1)}>
              ‹ Previous
            </button>
          )}
          <button type="button" onClick={close} data-testid="faces-close">
            Close
          </button>
          {queue.length > 1 && (
            <button type="button" onClick={next} data-testid="faces-skip">
              Skip photo
            </button>
          )}
          <button type="button" className="primary" onClick={() => void save()} data-testid="faces-save">
            Save{queue.length > 1 && i + 1 < queue.length ? ' and next ›' : ''}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Above the gallery after the first batch: flyers held back for a face reason (band-faces-plan.md §3.3b).
 * "Check faces" opens the dialog on those photos; "Skip them" leaves a small chip to come back later.
 */
export function HeldBackBar() {
  const heldBack = useProject((s) => s.heldBack);
  const dismissed = useProject((s) => s.heldBackDismissed);
  const assets = useProject((s) => s.assets);
  const photoIds = useProject((s) => s.show.photoIds);
  // "Check faces" tag (band-faces-plan.md §3.3): photos whose member guess looks shaky, besides the held-back ones.
  const unsure = photoIds.filter((id) => assets[id] && facesUnsure(assets[id]));
  const toCheck = [...new Set([...heldBack.map((h) => h.photoId), ...unsure])];
  if (!toCheck.length) return null;
  const photos = new Set(heldBack.map((h) => h.photoId)).size;
  if (dismissed || !heldBack.length)
    return (
      <button
        className="held-chip"
        onClick={() => actions.openFaces(toCheck)}
        data-testid="held-chip"
        title={`${toCheck.length} photo${toCheck.length === 1 ? '' : 's'} where the engine isn't sure who the band members are${heldBack.length ? ` (${heldBack.length} flyers held back)` : ''}`}
      >
        Check faces ({toCheck.length})
      </button>
    );
  return (
    <div className="held-bar" data-testid="held-bar">
      <span>
        {photos} photo{photos === 1 ? '' : 's'} may be missing band members ({heldBack.length} flyer{heldBack.length === 1 ? '' : 's'} held back). Check their faces?
      </span>
      <button className="primary" onClick={() => actions.checkHeldBack()} data-testid="held-check">
        Check faces
      </button>
      <button onClick={() => actions.skipHeldBack()} data-testid="held-skip">
        Skip them
      </button>
    </div>
  );
}
