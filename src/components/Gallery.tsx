import { useMemo, useState } from 'react';
import { FINISHES, knownFinish, type Finish } from '../model/effects/grit';
import { assetUrl } from '../lib/assets';
import { actions } from '../lib/actions';
import { faceOverlaps } from '../model/faceLayout';
import { DEFAULT_FACETS, galleryView, lookOf, rankScores, type Card, type GalleryFacets } from '../model/gallery';
import type { MirrorFaceStyle, Recipe, Treatment, Variant } from '../model/types';
import { DEFAULT_MIRROR_FACE_STYLE, MIRROR_FACE_STYLES } from '../model/effects/mirrorFaces';
import { HeldBackBar } from './FacesDialog';
import { measureText } from '../lib/measure';
import { LOW_RES, photoResolution } from '../model/photoMetrics';
import { ALL_TEMPLATES, getTemplate } from '../model/templates';
import { runningOrderRows, setTimeRows } from '../model/setTimes';
import { parseComunicado } from '../model/comunicado';
import { useProject, visibleVariants, type GalleryFilter } from '../store/projectStore';
import { useUi } from '../store/uiStore';

const TREATMENTS: { id: Treatment; label: string }[] = [
  { id: 'color', label: 'Colour' },
  { id: 'neon', label: 'Neon' },
  { id: 'bw', label: 'B&W' },
  { id: 'duotone', label: 'Duotone' },
];

const treatmentLabel = (t: Treatment) => TREATMENTS.find((x) => x.id === t)?.label ?? t;
const FINISH_LABEL: Record<Finish, string> = { clean: 'Clean', grain: 'Grain', folds: 'Folds', paper_folds: 'Paper + Folds' };
/** One shared empty list: a selector returning a new `[]` each time re-renders forever (React error 185). */
const NO_IDS: string[] = [];
const finishOf = (v: Variant): Finish => knownFinish(v.recipe?.style.finish);
const lookLabel = (v: Variant) =>
  (v.recipe?.style.darkTwin ? 'Dark' : v.recipe ? treatmentLabel(v.recipe.style.treatment) : 'Custom') +
  (v.recipe?.style.mainColor === 2 ? ' · colour 2' : '') +
  (v.recipe?.style.zoomIn ? ' · zoomed in' : '') +
  (finishOf(v) !== 'clean' ? ` ${FINISH_LABEL[finishOf(v)].toLowerCase()}` : '');

type BandName = 'logo' | 'text' | 'none';

/** How the upside-down faces in a mirrored floor are hidden (user, 2026-12-13). */
const MIRROR_FACE_LABEL: Record<MirrorFaceStyle, string> = { 'vhs-light': 'VHS', 'vhs-medium': 'VHS+', 'blur-soft': 'Blur' };
const MIRROR_FACE_TITLE: Record<MirrorFaceStyle, string> = {
  'vhs-light': 'Light VHS scanlines (default)',
  'vhs-medium': 'Stronger VHS scanlines',
  'blur-soft': 'Soft blur',
};

/** Same layout + photo with other style choices: treatment, and how the band name appears. */
function VariationsMenu({ v, hasLogo, hasEvent, onClose }: { v: Variant; hasLogo: boolean; hasEvent: boolean; onClose: () => void }) {
  const style = v.recipe!.style;
  const current: BandName = style.hideBandName && hasEvent ? 'none' : style.useLogo && hasLogo ? 'logo' : 'text';
  const [treatment, setTreatment] = useState<Treatment>(style.treatment);
  const [band, setBand] = useState<BandName>(current);
  const [finish, setFinish] = useState<Finish>(knownFinish(style.finish));
  const [format, setFormat] = useState<NonNullable<Recipe['format']>>(v.recipe!.format ?? 'ig-3x4');
  const faceStyle0 = style.mirrorFaces ?? DEFAULT_MIRROR_FACE_STYLE;
  const [faceStyle, setFaceStyle] = useState<MirrorFaceStyle>(faceStyle0);
  // Only flyers whose mirrored floor shows (hidden) faces get the choice.
  const hasMirrorFaces = v.doc.elements.some((e) => e.type === 'image' && !!e.mirrorFaces);
  // Only a set-times photo narrower than its strip has sides to fill.
  const hasSides = v.recipe!.templateId === 'settimes' && style.backdrop === 'split' && v.doc.elements.some((e) => e.bind === 'mainPhoto' && e.w < 0.999);
  const [sides, setSides] = useState(style.photoSides);
  const locks = useProject((s) => s.locks);
  const [kitName, setKitName] = useState('');
  const unchanged =
    treatment === style.treatment && band === current && finish === knownFinish(style.finish) && format === (v.recipe!.format ?? 'ig-3x4') && faceStyle === faceStyle0 && sides === style.photoSides;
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
      <div className="var-title">Finish</div>
      <div className="var-row">
        <button data-format="ig-3x4" className={format === 'ig-3x4' ? 'active' : ''} onClick={() => setFormat('ig-3x4')}>3:4</button>
        <button data-format="portrait-9x16" className={format === 'portrait-9x16' ? 'active' : ''} onClick={() => setFormat('portrait-9x16')}>9:16</button>
      </div>
      <div className="var-row">
        {FINISHES.map((f) => (
          <button key={f} className={finish === f ? 'active' : ''} onClick={() => setFinish(f)} data-finish={f}>
            {FINISH_LABEL[f]}
          </button>
        ))}
      </div>
      {hasMirrorFaces && (
        <>
          <div className="var-title">Mirrored faces</div>
          <div className="var-row three">
            {MIRROR_FACE_STYLES.map((s) => (
              <button key={s} className={faceStyle === s ? 'active' : ''} onClick={() => setFaceStyle(s)} data-mirror-faces={s} title={MIRROR_FACE_TITLE[s]}>
                {MIRROR_FACE_LABEL[s]}
              </button>
            ))}
          </div>
        </>
      )}
      {hasSides && (
        <>
          <div className="var-title">Photo sides</div>
          <div className="var-row">
            <button className={!sides ? 'active' : ''} onClick={() => setSides(undefined)} data-photo-sides="plain" title="Background colour (default)">
              Plain
            </button>
            <button className={sides === 'blur' ? 'active' : ''} onClick={() => setSides('blur')} data-photo-sides="blur" title="The same photo, blurred and darker">
              Blurred
            </button>
          </div>
        </>
      )}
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
          void actions.deriveVariant(
            v.id,
            { treatment, useLogo: band === 'logo', hideBandName: band === 'none', finish, mirrorFaces: faceStyle === DEFAULT_MIRROR_FACE_STYLE ? undefined : faceStyle, photoSides: sides },
            format,
          );
        }}
      >
        Create
      </button>
      {v.recipe!.templateId !== 'settimes' && (
        <>
          <div className="var-title">Set times (carousel)</div>
          <button
            className="var-create"
            onClick={() => {
              onClose();
              void actions.makeSetTimes(v.id);
            }}
            title="Set-times images in this flyer's photo, fonts, colours and format, next to it (needs start times in Show details → Lineup)"
            data-testid="set-times-from"
          >
            Set times in this look
          </button>
        </>
      )}
      {!['settimes', 'runsheet', 'comunicado'].includes(v.recipe!.templateId) && (
        <>
          <div className="var-title">Comunicado (statement)</div>
          <button
            className="var-create"
            onClick={() => {
              onClose();
              void actions.makeComunicado(v.id);
            }}
            title="The band's statement in this flyer's photo, fonts and colours, next to it (needs the text in Show details → Comunicado)"
            data-testid="comunicado-from"
          >
            Comunicado in this look
          </button>
        </>
      )}
      <div className="var-title">Save as brand kit</div>
      <div className="var-row kit-row">
        <input placeholder="Kit name" value={kitName} onChange={(e) => setKitName(e.target.value)} data-testid="kit-name" />
        <button disabled={!kitName.trim()} onClick={() => (actions.saveBrandKit(v.id, kitName), setKitName(''))} data-testid="kit-save" title="Fonts, colours and layout of this flyer, reusable for any show">
          Save
        </button>
      </div>
      <div className="var-title">Lock for "Generate more"</div>
      <div className="var-row three">
        <button className={locks.treatment === style.treatment ? 'active' : ''} title="New flyers use this flyer's look" onClick={() => actions.toggleLock('treatment', locks.treatment === style.treatment ? undefined : v.id)} data-lock="treatment">
          Look
        </button>
        <button className={locks.fontPairId === style.fontPairId ? 'active' : ''} title="New flyers use this flyer's fonts" onClick={() => actions.toggleLock('fontPairId', locks.fontPairId === style.fontPairId ? undefined : v.id)} data-lock="fontPairId">
          Fonts
        </button>
        <button className={locks.colors?.bg === style.bg && locks.colors?.accent === style.accent ? 'active' : ''} title="New flyers use this flyer's colours" onClick={() => actions.toggleLock('colors', locks.colors?.bg === style.bg && locks.colors?.accent === style.accent ? undefined : v.id)} data-lock="colors">
          Colours
        </button>
      </div>
    </div>
  );
}

/** The card's photo: swap for another photo from the pool, don't use it for new flyers, or remove it. */
function PhotoMenu({ variantId, photoId, unused, onClose }: { variantId: string; photoId: string; unused: boolean; onClose: () => void }) {
  const show = useProject((s) => s.show);
  const assets = useProject((s) => s.assets);
  const others = show.photoIds.filter((id) => id !== photoId && assets[id]);
  return (
    <div className="variations photo-menu" onMouseLeave={onClose} data-testid="photo-menu">
      {others.length > 0 && (
        <>
          <div className="var-title">Try another photo</div>
          <div className="photo-swap-grid" data-testid="photo-swap">
            {others.slice(0, 12).map((id) => (
              <button
                key={id}
                className="photo-swap-btn"
                title={`Make a copy with ${assets[id]?.name ?? id}`}
                onClick={() => {
                  onClose();
                  void actions.swapPhoto(variantId, id);
                }}
              >
                <img src={assetUrl(id) ?? ''} alt={assets[id]?.name ?? ''} />
              </button>
            ))}
          </div>
        </>
      )}
      <div className="var-title">This flyer's photo</div>
      <button
        onClick={() => {
          onClose();
          actions.openFaces([photoId]);
        }}
        data-photo-action="faces"
        title="Mark which faces are the band members (crowd and poster faces are 'other')"
      >
        Band faces…
      </button>
      <button
        onClick={() => {
          onClose();
          actions.setPhotoUsed(photoId, unused);
        }}
        data-photo-action="toggle"
      >
        {unused ? 'Use this photo again' : "Don't use this photo"}
      </button>
      <button
        className="danger"
        onClick={() => {
          onClose();
          void actions.removePhoto(photoId);
        }}
        data-photo-action="remove"
      >
        Remove photo and its flyers
      </button>
    </div>
  );
}

/** One card; with twins collapsed, small buttons switch between the flyer's looks (Colour / B&W / Dark). */
function FlyerCard({ card, menuFor, setMenuFor }: { card: Card; menuFor: string | null; setMenuFor: (id: string | null) => void }) {
  const [dropHover, setDropHover] = useState(false);
  const busy = useProject((s) => s.busy);
  const show = useProject((s) => s.show);
  const [pick, setPick] = useState<string | null>(null);
  const [photoMenu, setPhotoMenu] = useState(false);
  const v = card.twins.find((x) => x.id === pick) ?? card.v;
  const photoUnused = useProject((s) => !!v.recipe && (s.show.unusedPhotoIds ?? []).includes(v.recipe.photoId));
  // Only this card's thumbnail: a new thumbnail elsewhere doesn't re-render every card.
  const thumb = useProject((s) => s.thumbs[v.id]);
  const coversFace = useMemo(() => faceOverlaps(v.doc, measureText).length > 0, [v.doc]);
  const res = useMemo(() => photoResolution(v.doc), [v.doc]);
  const lowRes = !!res && res.scale < LOW_RES;
  const t = v.recipe ? getTemplate(v.recipe.templateId) : undefined;
  return (
    <div
      className={`card${v.starred ? ' starred' : ''}${v.rejected ? ' rejected' : ''}${photoUnused ? ' photo-unused' : ''}${dropHover ? ' drop-target' : ''}`}
      data-variant={v.id}
      draggable={!!v.recipe}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-flyer-variant', v.id);
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onDragOver={(e) => {
        if (!v.recipe || !e.dataTransfer.types.includes('application/x-flyer-variant')) return;
        e.preventDefault();
        setDropHover(true);
      }}
      onDragLeave={() => setDropHover(false)}
      onDrop={(e) => {
        setDropHover(false);
        const src = e.dataTransfer.getData('application/x-flyer-variant');
        if (src && src !== v.id) {
          e.preventDefault();
          void actions.dropPhotoOn(src, v.id);
        }
      }}
      title={v.recipe ? 'Drag onto another flyer to put this photo in that layout' : undefined}
    >
      <button className="thumb-btn" onClick={() => actions.openVariant(v.id)} title="Open in editor">
        {thumb ? <img src={thumb} alt="" /> : <div className="thumb-loading">rendering…</div>}
      </button>
      {card.twins.length > 1 && (
        <div className="twin-row" data-testid="twins">
          {card.twins.map((x) => (
            <button key={x.id} className={`twin${x.id === v.id ? ' active' : ''}`} onClick={() => setPick(x.id)} title="Show this version" data-twin={x.id}>
              {lookLabel(x)}{x.doc.artboard.presetId === 'portrait-9x16' ? ' · 9:16' : ''}
              {x.starred ? ' ★' : ''}
            </button>
          ))}
        </div>
      )}
      <div className="card-bar">
        <button className={`icon star${v.starred ? ' on' : ''}`} onClick={() => actions.toggleStar(v.id)} title="Star">
          {v.starred ? '★' : '☆'}
        </button>
        <span className="card-label">
          {t?.name ?? 'Custom'}
          {v.recipe?.templateId === 'runsheet' && <em> · {v.recipe.style.backdrop === 'color' ? 'Colour' : 'Black'}</em>}
          {v.doc.artboard.presetId === 'portrait-9x16' && <em> · 9:16</em>}
          {v.recipe && v.recipe.templateId !== 'runsheet' && <em> · {lookLabel(v)}{v.recipe.style.hideBandName ? ' · no band name' : v.recipe.style.useLogo ? ' · logo' : ''}</em>}
          {v.edited && <em className="edited"> · edited</em>}
          {photoUnused && <em className="unused" data-testid="photo-unused"> · photo not used</em>}
          {lowRes && (
            <em className="low-res" title={`The photo shows ${res!.haveW} px across a ${res!.needW} px wide frame: it will look soft, especially printed.`} data-testid="low-res">
              {' '}
              · ⚠ low-res
            </em>
          )}
          {coversFace && (
            <em className="covers-face" title="Text or the logo covers a face on this flyer" data-testid="covers-face">
              {' '}
              · ⚠ covers a face
            </em>
          )}
        </span>
        {v.recipe?.templateId === 'runsheet' && (
          <button
            className="icon"
            onClick={() => void actions.copyRunsheetText()}
            title="Copy as text (WhatsApp)"
            data-testid="copy-runsheet-text"
          >
            📋
          </button>
        )}
        {v.recipe && !['settimes', 'runsheet', 'comunicado'].includes(v.recipe.templateId) && (
          <button className="icon" onClick={() => actions.moreLikeThis(v.id)} title="More like this" disabled={!!busy}>
            ⟳
          </button>
        )}
        {v.recipe && v.recipe.templateId !== 'runsheet' && (
          <button className="icon" onClick={() => setMenuFor(menuFor === v.id ? null : v.id)} title="Variations: colour, neon, B&W, duotone, logo on/off" disabled={!!busy}>
            ◐
          </button>
        )}
        {v.recipe && v.recipe.templateId !== 'runsheet' && (
          <button className="icon" onClick={() => setPhotoMenu(!photoMenu)} title="Photo: don't use it, or remove it" data-testid="photo-menu-btn">
            ▣
          </button>
        )}
        <button className="icon" onClick={() => actions.openVariant(v.id)} title="Edit">
          ✎
        </button>
        <button className="icon reject" onClick={() => actions.toggleReject(v.id)} title={v.rejected ? 'Restore' : 'Reject'}>
          {v.rejected ? '↺' : '✕'}
        </button>
      </div>
      {photoMenu && v.recipe && <PhotoMenu variantId={v.id} photoId={v.recipe.photoId} unused={photoUnused} onClose={() => setPhotoMenu(false)} />}
      {menuFor === v.id && v.recipe && <VariationsMenu v={v} hasLogo={!!show.bandLogoId} hasEvent={!!show.eventName.trim()} onClose={() => setMenuFor(null)} />}
    </div>
  );
}

/** Filters for big batches: photo, layout, look, band name; twins; group; sort. */
/** Active locks for "Generate more" / "More like this", each with ✕. */
function LockChips() {
  const locks = useProject((s) => s.locks);
  const chips = [
    locks.treatment && { axis: 'treatment' as const, label: `Look: ${treatmentLabel(locks.treatment)}` },
    locks.fontPairId && { axis: 'fontPairId' as const, label: `Fonts: ${locks.fontPairId}` },
    locks.colors && { axis: 'colors' as const, label: 'Colours', swatch: [locks.colors.bg, locks.colors.fg, locks.colors.accent] },
  ].filter(Boolean) as { axis: 'treatment' | 'fontPairId' | 'colors'; label: string; swatch?: string[] }[];
  if (!chips.length) return null;
  return (
    <div className="lock-chips" data-testid="lock-chips">
      <span className="gallery-meta">Generate more keeps:</span>
      {chips.map((c) => (
        <span key={c.axis} className="lock-chip" data-chip={c.axis}>
          🔒 {c.label}
          {c.swatch?.map((col, i) => <i key={i} style={{ background: col }} />)}
          <button onClick={() => actions.toggleLock(c.axis)} title="Unlock">✕</button>
        </span>
      ))}
    </div>
  );
}

function FacetBar({ variants }: { variants: Variant[] }) {
  const facets = useProject((s) => s.facets);
  const assets = useProject((s) => s.assets);
  const unused = useProject((s) => s.show.unusedPhotoIds ?? NO_IDS);
  const setP = useProject((s) => s.set);
  const set = (patch: Partial<GalleryFacets>) => setP({ facets: { ...facets, ...patch } });
  const photos = [...new Set(variants.flatMap((v) => (v.recipe ? [v.recipe.photoId] : [])))];
  const layouts = [...new Set(variants.flatMap((v) => (v.recipe ? [v.recipe.templateId] : [])))];
  const looks = [...new Set(variants.flatMap((v) => { const l = lookOf(v); return l ? [l] : []; }))];
  const changed = JSON.stringify(facets) !== JSON.stringify(DEFAULT_FACETS);
  return (
    <div className="facet-bar" data-testid="facet-bar">
      <select value={facets.format} onChange={(e) => set({ format: e.target.value })} data-facet="format" title="Format">
        <option value="all">All formats</option><option value="ig-3x4">3:4</option><option value="portrait-9x16">9:16</option>
      </select>
      <select value={facets.photo} onChange={(e) => set({ photo: e.target.value })} data-facet="photo" title="Photo">
        <option value="all">All photos ({photos.length})</option>
        {photos.map((id, i) => (
          <option key={id} value={id}>
            {i + 1}. {assets[id]?.name ?? id}
            {unused.includes(id) ? ' (not used)' : ''}
          </option>
        ))}
      </select>
      <select value={facets.layout} onChange={(e) => set({ layout: e.target.value })} data-facet="layout" title="Layout">
        <option value="all">All layouts</option>
        {ALL_TEMPLATES.filter((t) => layouts.includes(t.id)).map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <select value={facets.look} onChange={(e) => set({ look: e.target.value as GalleryFacets['look'] })} data-facet="look" title="Look">
        <option value="all">All looks</option>
        {looks.map((l) => (
          <option key={l} value={l}>
            {l === 'dark' ? 'Dark' : treatmentLabel(l)}
          </option>
        ))}
      </select>
      <select value={facets.finish} onChange={(e) => set({ finish: e.target.value as GalleryFacets['finish'] })} data-facet="finish" title="Finish">
        <option value="all">Any finish</option>
        {FINISHES.map((f) => (
          <option key={f} value={f}>
            {FINISH_LABEL[f]}
          </option>
        ))}
      </select>
      <select value={facets.band} onChange={(e) => set({ band: e.target.value as GalleryFacets['band'] })} data-facet="band" title="Band name">
        <option value="all">Band name: any</option>
        <option value="logo">Logo</option>
        <option value="text">Typed name</option>
        <option value="none">No band name</option>
      </select>
      <label title="One card per flyer; switch between its colour, B&W and dark versions on the card">
        <input type="checkbox" checked={facets.collapseTwins} onChange={(e) => set({ collapseTwins: e.target.checked })} data-facet="twins" /> One card per flyer
      </label>
      <select value={facets.group} onChange={(e) => set({ group: e.target.value as GalleryFacets['group'] })} data-facet="group" title="Group">
        <option value="none">No grouping</option>
        <option value="photo">Group by photo</option>
        <option value="layout">Group by layout</option>
      </select>
      <select value={facets.sort} onChange={(e) => set({ sort: e.target.value as GalleryFacets['sort'] })} data-facet="sort" title="Order">
        <option value="batch">Batch order</option>
        <option value="best">Best first</option>
      </select>
      {changed && (
        <button onClick={() => set(DEFAULT_FACETS)} data-facet="reset">
          Reset
        </button>
      )}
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
  const filter = useProject((s) => s.filter);
  const busy = useProject((s) => s.busy);
  const show = useProject((s) => s.show);
  const setP = useProject((s) => s.set);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [setTimesMenu, setSetTimesMenu] = useState(false);
  const autoVar = useProject((s) => s.autoVariations);
  const hasTimes = setTimeRows(show).length >= 2 || runningOrderRows(show).length >= 1;
  const hasComunicado = parseComunicado(show.comunicado ?? '').paragraphs.length > 0;
  const missing = useProject((s) => s.missing);

  const facets = useProject((s) => s.facets);
  const assets = useProject((s) => s.assets);
  const list = visibleVariants(variants, filter);
  const scores = useMemo(
    () => (facets.sort === 'best' ? rankScores(variants, assets, show.photoIds, measureText, show.unusedPhotoIds) : undefined),
    [facets.sort, variants, assets, show.photoIds, show.unusedPhotoIds],
  );
  const sections = galleryView(list, facets, { photo: (id) => assets[id]?.name ?? id, layout: (id) => getTemplate(id)?.name ?? id }, scores);
  const shownCount = sections.reduce((s, x) => s + x.cards.length, 0);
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
        <div className="set-times-wrap" onMouseLeave={() => setSetTimesMenu(false)}>
          <button
            onClick={() => setSetTimesMenu((o) => !o)}
            disabled={!!busy}
            title={hasTimes ? 'Horarios para fans (Instagram) o itinerario para las bandas' : 'Add set times first (Show details → Lineup)'}
            data-testid="set-times"
          >
            🕗 Set times ▾
          </button>
          {setTimesMenu && (
            <div className="set-times-menu" data-testid="set-times-menu">
              <button
                onClick={() => {
                  setSetTimesMenu(false);
                  void actions.makeSetTimes();
                }}
                data-testid="set-times-fans"
              >
                Para fans (Instagram)
              </button>
              <button
                onClick={() => {
                  setSetTimesMenu(false);
                  void actions.makeRunsheet();
                }}
                data-testid="set-times-bands"
              >
                Itinerario para las bandas
              </button>
            </div>
          )}
        </div>
        <button
          onClick={() => void actions.makeComunicado()}
          disabled={!!busy}
          title={hasComunicado ? 'Comunicado de la banda en el estilo del show (2–3 slides si el texto es largo)' : 'Write the statement first (Show details → Comunicado)'}
          data-testid="comunicado"
        >
          📣 Comunicado
        </button>
        <button className="primary" onClick={() => actions.exportStarred()} disabled={!!busy || starred === 0} title="Export every starred flyer as PNG into one folder">
          Export starred ({starred})
        </button>
      </div>

      {variants.length > 0 && <FacetBar variants={variants} />}
      <LockChips />
      <HeldBackBar />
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
        <div className="sections">
          {shownCount < list.length && (
            <div className="gallery-meta shown-count" data-testid="shown-count">
              {shownCount} card{shownCount === 1 ? '' : 's'} of {list.length} flyers
            </div>
          )}
          {sections.map((sec) => (
            <section key={sec.key}>
              {sec.title && (
                <h3 className="section-title">
                  {sec.title} <span className="n">{sec.cards.length}</span>
                </h3>
              )}
              <div className="grid" data-testid="gallery-grid">
                {sec.cards.map((c) => (
                  <FlyerCard key={c.v.id} card={c} menuFor={menuFor} setMenuFor={setMenuFor} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
