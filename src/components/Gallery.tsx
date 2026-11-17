import { useState } from 'react';
import { actions } from '../lib/actions';
import { faceOverlaps } from '../model/faceLayout';
import type { Treatment, Variant } from '../model/types';
import { measureText } from '../lib/measure';
import { getTemplate } from '../model/templates';
import { useProject, visibleVariants, type GalleryFilter } from '../store/projectStore';
import { useUi } from '../store/uiStore';

const TREATMENTS: { id: Treatment; label: string }[] = [
  { id: 'color', label: 'Colour' },
  { id: 'neon', label: 'Neon' },
  { id: 'bw', label: 'B&W' },
  { id: 'duotone', label: 'Duotone' },
];

const treatmentLabel = (t: Treatment) => TREATMENTS.find((x) => x.id === t)?.label ?? t;

type BandName = 'logo' | 'text' | 'none';

/** Same layout + photo with other style choices: treatment, and how the band name appears. */
function VariationsMenu({ v, hasLogo, hasEvent, onClose }: { v: Variant; hasLogo: boolean; hasEvent: boolean; onClose: () => void }) {
  const style = v.recipe!.style;
  const current: BandName = style.hideBandName && hasEvent ? 'none' : style.useLogo && hasLogo ? 'logo' : 'text';
  const [treatment, setTreatment] = useState<Treatment>(style.treatment);
  const [band, setBand] = useState<BandName>(current);
  const unchanged = treatment === style.treatment && band === current;
  const options: { id: BandName; label: string; title: string }[] = [
    ...(hasLogo ? [{ id: 'logo' as const, label: 'Logo', title: 'Band logo' }] : []),
    { id: 'text', label: 'Text', title: 'Band name typed' },
    ...(hasEvent ? [{ id: 'none' as const, label: 'None', title: 'No band name: the event name already has it' }] : []),
  ];
  return (
    <div className="variations" onMouseLeave={onClose} data-testid="variations-menu">
      <div className="var-title">Variation of this flyer</div>
      <div className="var-row">
        {TREATMENTS.map((t) => (
          <button key={t.id} className={treatment === t.id ? 'active' : ''} onClick={() => setTreatment(t.id)} data-treatment={t.id}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="var-title">Band name</div>
      <div className="var-row three">
        {options.map((o) => (
          <button key={o.id} className={band === o.id ? 'active' : ''} title={o.title} onClick={() => setBand(o.id)} data-band={o.id}>
            {o.label}
          </button>
        ))}
      </div>
      <button
        className="primary var-create"
        disabled={unchanged}
        onClick={() => {
          onClose();
          void actions.deriveVariant(v.id, { treatment, useLogo: band === 'logo', hideBandName: band === 'none' });
        }}
      >
        Create
      </button>
    </div>
  );
}

const FILTERS: { id: GalleryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'starred', label: '★ Starred' },
  { id: 'rejected', label: 'Rejected' },
];

export function Gallery() {
  const variants = useProject((s) => s.variants);
  const thumbs = useProject((s) => s.thumbs);
  const filter = useProject((s) => s.filter);
  const busy = useProject((s) => s.busy);
  const show = useProject((s) => s.show);
  const setP = useProject((s) => s.set);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const autoVar = useProject((s) => s.autoVariations);
  const missing = useProject((s) => s.missing);

  const list = visibleVariants(variants, filter);
  const starred = variants.filter((v) => v.starred && !v.rejected).length;
  const counts: Record<GalleryFilter, number> = {
    all: variants.filter((v) => !v.rejected).length,
    starred,
    rejected: variants.filter((v) => v.rejected).length,
  };

  return (
    <main className="gallery">
      <div className="gallery-bar">
        <div className="tabs">
          {FILTERS.map((f) => (
            <button key={f.id} className={filter === f.id ? 'active' : ''} onClick={() => setP({ filter: f.id })}>
              {f.label} <span className="n">{counts[f.id]}</span>
            </button>
          ))}
        </div>
        <label className="gallery-meta auto-var" title="When you star a flyer, the engine adds its other colour treatments and band-name versions next to it">
          <input type="checkbox" checked={autoVar} onChange={(e) => setP({ autoVariations: e.target.checked })} data-testid="auto-variations" /> Variations when starring
        </label>
        <span className="gallery-meta">
          {show.photoIds.length} photo{show.photoIds.length === 1 ? '' : 's'} in the pool
        </span>
        <div className="tb-spacer" />
        <button onClick={() => useUi.getState().openShowDialog('edit')}>Show details / photos</button>
        <button onClick={actions.generateMore} disabled={!!busy}>
          ⟳ Generate more
        </button>
        <button className="primary" onClick={() => actions.exportStarred()} disabled={!!busy || starred === 0} title="Export every starred flyer as PNG into one folder">
          Export starred ({starred})
        </button>
      </div>

      {busy && <div className="busy">{busy}</div>}
      {missing.length > 0 && !busy && (
        <div className="missing-banner" data-testid="missing-banner">
          {missing.length} photo{missing.length === 1 ? ' is' : 's are'} missing from this project.
          <button className="primary" onClick={actions.relink}>
            Relink… (pick the folder with the photos)
          </button>
        </div>
      )}

      {variants.length === 0 && !busy ? (
        <div className="empty">
          <p>No flyers yet.</p>
          <button className="primary" onClick={() => useUi.getState().openShowDialog('create')}>
            Enter show details and photos
          </button>
        </div>
      ) : (
        <div className="grid" data-testid="gallery-grid">
          {list.map((v) => {
            const t = v.recipe ? getTemplate(v.recipe.templateId) : undefined;
            return (
              <div key={v.id} className={`card${v.starred ? ' starred' : ''}${v.rejected ? ' rejected' : ''}`} data-variant={v.id}>
                <button className="thumb-btn" onClick={() => actions.openVariant(v.id)} title="Open in editor">
                  {thumbs[v.id] ? <img src={thumbs[v.id]} alt="" /> : <div className="thumb-loading">rendering…</div>}
                </button>
                <div className="card-bar">
                  <button className={`icon star${v.starred ? ' on' : ''}`} onClick={() => actions.toggleStar(v.id)} title="Star">
                    {v.starred ? '★' : '☆'}
                  </button>
                  <span className="card-label">
                    {t?.name ?? 'Custom'}
                    {v.recipe && <em> · {treatmentLabel(v.recipe.style.treatment)}{v.recipe.style.hideBandName ? ' · no band name' : v.recipe.style.useLogo ? ' · logo' : ''}</em>}
                    {v.edited && <em className="edited"> · edited</em>}
                    {faceOverlaps(v.doc, measureText).length > 0 && (
                      <em className="covers-face" title="Text or the logo covers a face on this flyer" data-testid="covers-face">
                        {' '}
                        · ⚠ covers a face
                      </em>
                    )}
                  </span>
                  {v.recipe && (
                    <button className="icon" onClick={() => actions.moreLikeThis(v.id)} title="More like this" disabled={!!busy}>
                      ⟳
                    </button>
                  )}
                  {v.recipe && (
                    <button className="icon" onClick={() => setMenuFor(menuFor === v.id ? null : v.id)} title="Variations: colour, neon, B&W, duotone, logo on/off" disabled={!!busy}>
                      ◐
                    </button>
                  )}
                  <button className="icon" onClick={() => actions.openVariant(v.id)} title="Edit">
                    ✎
                  </button>
                  <button className="icon reject" onClick={() => actions.toggleReject(v.id)} title={v.rejected ? 'Restore' : 'Reject'}>
                    {v.rejected ? '↺' : '✕'}
                  </button>
                </div>
                {menuFor === v.id && v.recipe && <VariationsMenu v={v} hasLogo={!!show.bandLogoId} hasEvent={!!show.eventName.trim()} onClose={() => setMenuFor(null)} />}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
