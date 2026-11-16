import { actions } from '../lib/actions';
import { getTemplate } from '../model/templates';
import { useProject, visibleVariants, type GalleryFilter } from '../store/projectStore';
import { useUi } from '../store/uiStore';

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
                    {v.recipe && <em> · {v.recipe.style.treatment === 'bw' ? 'B&W' : v.recipe.style.treatment}</em>}
                    {v.edited && <em className="edited"> · edited</em>}
                  </span>
                  {v.recipe && (
                    <button className="icon" onClick={() => actions.moreLikeThis(v.id)} title="More like this" disabled={!!busy}>
                      ⟳
                    </button>
                  )}
                  <button className="icon" onClick={() => actions.openVariant(v.id)} title="Edit">
                    ✎
                  </button>
                  <button className="icon reject" onClick={() => actions.toggleReject(v.id)} title={v.rejected ? 'Restore' : 'Reject'}>
                    {v.rejected ? '↺' : '✕'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
