import { useEffect, useRef, useState, type ReactNode } from 'react';
import { actions } from '../lib/actions';
import { assetUrl, importFolderImages, importImageFile, importImageFiles, useAssetUrls } from '../lib/assets';
import { inTauri, pickSourceFolder, rescanSourceFolder } from '../lib/backend';
import { cleanLogo, cleanPhoto, describeEdits, dupes } from '../lib/clean';
import { loadBrandKits } from '../lib/brandKits';
import { prefetchSubjects } from '../lib/subject';
import { prefetchHeads } from '../lib/pose';
import { parseComunicado } from '../model/comunicado';
import { bandInEventName, findVenue, isLogoFileName, isMirrorFileName, isScreenshotFileName, parseEventInfo, VENUES } from '../model/eventInfo';
import { DEFAULT_BATCH, firstBatch } from '../model/generator';
import { TEMPLATES } from '../model/templates';
import { resolveFontPairs } from '../model/fontPairs';
import { emptyShow } from '../model/doc';
import { formatShowDate, localeFor } from '../model/showLayout';
import { applyRunningOrder, formatSetTime, type AppliedOrder } from '../model/setTimes';

import { looksLikeLogo } from '../model/photoMetrics';
import type { Act, Asset, BatchOptions, DateStyle, FlyerLanguage, RunningOrderItem, ShowInfo, TourDate, BrandKit } from '../model/types';
import { useProject } from '../store/projectStore';
import { useUi } from '../store/uiStore';
import { CleanPanel } from './CleanPanel';

/** Font pairs for counting only (fonts never change how many flyers a batch has). */
const countPairs = resolveFontPairs([]);

type TextFields = Omit<ShowInfo, 'support' | 'photoIds' | 'logoIds' | 'bandLogoId' | 'batch' | 'unusedPhotoIds' | 'findSubject' | 'language' | 'dateStyle' | 'freeWithRsvp' | 'tourDates' | 'brandKit' | 'runningOrder'>;

interface Form extends TextFields {
  dateStyle: DateStyle;
  language: FlyerLanguage;
  findSubject: boolean;
  freeWithRsvp: boolean;
  tourDates: TourDate[];
  brandKit?: BrandKit;
  runningOrder?: RunningOrderItem[];
  /** Originals of cleaned copies (kept for Revert, and saved with the project). */
  originals: Asset[];
  batch: BatchOptions;
  unusedPhotoIds: string[];
  support: Act[];
  photos: Asset[];
  logos: Asset[];
  bandLogo: Asset | null;
  /** Support acts' logos by asset id (Act.logoId points here). */
  actLogos: Record<string, Asset>;
}

type Required = 'photos' | 'date' | 'venue' | 'headline';

function DropZone({
  label,
  testId,
  onFiles,
  folder,
  className = '',
  children,
}: {
  label: string;
  testId: string;
  onFiles: (assets: Asset[]) => void;
  folder?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [loading, setLoading] = useState(0);

  const take = async (files: FileList | File[]) => {
    const list = [...files];
    setLoading(list.length);
    try {
      onFiles(await importImageFiles(list));
    } finally {
      setLoading(0);
    }
  };

  return (
    <div
      className={`photo-drop ${className}${over ? ' over' : ''}`}
      onClick={() => input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void take(e.dataTransfer.files);
      }}
    >
      {loading ? <span>Importing {loading} image(s)…</span> : (children ?? <span>{label}</span>)}
      {folder && (
        <button
          type="button"
          className="folder-btn"
          onClick={(e) => {
            e.stopPropagation();
            dirInput.current?.click();
          }}
        >
          Choose a folder…
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-testid={testId}
        onChange={(e) => {
          if (e.target.files) void take(e.target.files);
          e.target.value = '';
        }}
      />
      {folder && (
        <input
          ref={dirInput}
          type="file"
          hidden
          // @ts-expect-error non-standard but supported by WebView2/Chromium
          webkitdirectory=""
          onChange={(e) => {
            if (e.target.files) void take(e.target.files);
            e.target.value = '';
          }}
        />
      )}
    </div>
  );
}

/** Short side below this (px): the photo is fine on Instagram but soft full-page or printed. */
const SMALL_PHOTO = 900;

function Thumbs({
  items,
  onRemove,
  contain,
  unused,
  onToggleUse,
  onRevert,
  dupOf,
  onClean,
}: {
  items: Asset[];
  onRemove: (i: number) => void;
  contain?: boolean;
  unused?: string[];
  onToggleUse?: (id: string) => void;
  /** Cleaned copies: back to the original. */
  onRevert?: (i: number) => void;
  /** Near-duplicates: id → the photo number (1-based) it duplicates. */
  dupOf?: Record<string, number>;
  onClean?: (asset: Asset) => void;
}) {
  useAssetUrls((s) => s.urls); // re-render when pixels arrive
  return (
    <>
      {items.map((p, i) => (
        <div key={p.id} className={`thumb${contain ? ' contain' : ''}${unused?.includes(p.id) ? ' unused' : ''}`}>
          <img src={assetUrl(p.id)} alt={p.name} title={`${p.name}: ${p.width} × ${p.height} px`} />
          {onClean && <button type="button" style={{ position: 'absolute', bottom: 0, left: 0, zIndex: 2 }} onClick={() => onClean(p)} data-testid="photo-clean">Clean…</button>}
          {!contain && Math.min(p.width, p.height) < SMALL_PHOTO && (
            <span className="thumb-small" title={`${p.width} × ${p.height} px: fine for Instagram, soft when printed or used full-page`} data-testid="photo-small">
              small
            </span>
          )}
          {p.derivedFrom && (
            <span className="thumb-clean" title={`Cleaned automatically: ${describeEdits(p.edits)}`} data-testid="photo-cleaned">
              cleaned
              {onRevert && (
                <button type="button" title="Revert to the original" onClick={() => onRevert(i)} data-testid="photo-revert">
                  ↺
                </button>
              )}
            </span>
          )}
          {dupOf?.[p.id] && (
            <span className="thumb-dup" title={`Near-duplicate of photo ${dupOf[p.id]}: not used for new flyers (click "not used" to use it anyway)`} data-testid="photo-dup">
              dup of #{dupOf[p.id]}
            </span>
          )}
          {onToggleUse && (
            <button type="button" className="thumb-use" title={unused?.includes(p.id) ? 'Not used for new flyers: click to use it' : 'Used for new flyers: click to stop'} onClick={() => onToggleUse(p.id)} data-testid="photo-use">
              {unused?.includes(p.id) ? 'not used' : 'used'}
            </button>
          )}
          <button type="button" className="thumb-x" title="Remove" onClick={() => onRemove(i)}>
            ✕
          </button>
        </div>
      ))}
    </>
  );
}

function Field({ label, required, children, className = '' }: { label: string; required?: boolean; children: ReactNode; className?: string }) {
  return (
    <label className={`field ${className}`}>
      <span className="field-label">
        {label} {required && <em>*</em>}
      </span>
      {children}
    </label>
  );
}

/** One line under the comunicado box: what the parser found (title, paragraphs, sign-off). */
function comunicadoNote(text: string): string {
  const c = parseComunicado(text);
  if (!c.paragraphs.length) return 'Optional. Paste the statement here (or put comunicado.md in the source folder), then use 📣 Comunicado in the gallery. A first line "# Title" sets the title; "— NAME" at the end is the sign-off.';
  const words = c.paragraphs.join(' ').split(/\s+/).filter(Boolean).length;
  return [c.title ? `Title: ${c.title}` : 'Title: COMUNICADO', `${c.paragraphs.length} paragraph${c.paragraphs.length === 1 ? '' : 's'}, ${words} words`, c.signOff ? `signed ${c.signOff.replace(/^[—–-]\s*/, '')}` : 'no sign-off'].join(' · ');
}

export function ShowDialog() {
  const mode = useUi((s) => s.showDialog);
  const close = useUi((s) => s.closeShowDialog);
  const [form, setForm] = useState<Form | null>(null);
  const [touched, setTouched] = useState(false);
  const [folderNote, setFolderNote] = useState<string | null>(null);
  /** No logo.* file, but one image looks like a logo: asked before it becomes the band logo (P3). */
  const [logoGuess, setLogoGuess] = useState<Asset | null>(null);
  const dupSeen = useRef(new Set<string>());
  const [folderBusy, setFolderBusy] = useState(false);
  const [cleaning, setCleaning] = useState<Asset | null>(null);
  /** Pasted running order and what reading it did (kept rows, crew rows left out). */
  const [order, setOrder] = useState('');
  const [orderNote, setOrderNote] = useState<Omit<AppliedOrder<unknown>, 'show'> | null>(null);

  // Load the current show info whenever the dialog opens.
  useEffect(() => {
    if (!mode) return setForm(null);
    const { show, assets } = useProject.getState();
    const { photoIds, logoIds, support, bandLogoId, batch, unusedPhotoIds, findSubject, language, dateStyle, freeWithRsvp, tourDates, brandKit, runningOrder, ...textFields } = show;
    setForm({
      ...textFields,
      freeWithRsvp: freeWithRsvp ?? false,
      tourDates: tourDates ?? [],
      brandKit,
      runningOrder,
      language: language ?? 'auto',
      dateStyle: dateStyle ?? { preset: 'template' },
      bandLogo: bandLogoId ? (assets[bandLogoId] ?? null) : null,
      batch: { ...DEFAULT_BATCH, ...batch },
      originals: Object.values(assets).filter((a) => Object.values(assets).some((b) => b.derivedFrom === a.id)),
      unusedPhotoIds: unusedPhotoIds ?? [],
      findSubject: findSubject !== false, // on by default (user, 2026-11-21)
      support: support.length ? support : [{ name: '', origin: '' }],
      photos: photoIds.map((id) => assets[id]).filter(Boolean),
      logos: logoIds.map((id) => assets[id]).filter(Boolean),
      actLogos: Object.fromEntries(support.flatMap((a) => (a.logoId && assets[a.logoId] ? [[a.logoId, assets[a.logoId]]] : []))),
    });
    setTouched(false);
    setFolderNote(null);
    setLogoGuess(null);
    setCleaning(null);
    setOrder('');
    setOrderNote(null);
  }, [mode]);

  if (!mode || !form) return null;

  /** Near-duplicates found for the first time are set to "not used" (once: the user can turn them back on). */
  function withDupes(f: Form): Form {
    const fresh = dupes(f.photos).filter((d) => !dupSeen.current.has(d.id));
    fresh.forEach((d) => dupSeen.current.add(d.id));
    return fresh.length ? { ...f, unusedPhotoIds: [...new Set([...f.unusedPhotoIds, ...fresh.map((d) => d.id)])] } : f;
  }

  const set = (patch: Partial<Form>) => setForm((prev) => (prev ? { ...prev, ...patch } : prev));

  /** Automatic clean-up of new photos (user: safe fixes apply by themselves, with Revert). */
  const cleanAll = async (as: Asset[]) => {
    const photos: Asset[] = [];
    const originals: Asset[] = [];
    for (const a of as) {
      const c = await cleanPhoto(a).catch(() => null);
      photos.push(c ?? a);
      if (c) originals.push(a);
    }
    return { photos, originals };
  };
  const addPhotos = async (as: Asset[]) => {
    const { photos, originals } = await cleanAll(as);
    if (form.findSubject) { prefetchSubjects(photos.map((p) => p.id)); prefetchHeads(photos.map((p) => p.id)); }
    setForm((prev) => prev && withDupes({ ...prev, photos: [...prev.photos, ...photos], originals: [...prev.originals, ...originals] }));
  };
  const setBandLogo = async (a: Asset | null) => {
    const c = a ? await cleanLogo(a).catch(() => null) : null;
    setForm((prev) => prev && { ...prev, bandLogo: c ?? a, originals: c && a ? [...prev.originals, a] : prev.originals });
  };
  const revert = (cleaned: Asset) => {
    const original = form.originals.find((o) => o.id === cleaned.derivedFrom) ?? useProject.getState().assets[cleaned.derivedFrom!];
    if (!original) return;
    setForm((prev) =>
      prev && {
        ...prev,
        photos: prev.photos.map((p) => (p.id === cleaned.id ? original : p)),
        bandLogo: prev.bandLogo?.id === cleaned.id ? original : prev.bandLogo,
      },
    );
  };
  const dupOf = Object.fromEntries(dupes(form.photos).map((d) => [d.id, form.photos.findIndex((p) => p.id === d.of) + 1]));

  /** One folder → photos, band logo (logo.*) and event info (.txt) pre-filled for the user to check. */
  const fromFolder = async () => {
    const src = await pickSourceFolder();
    if (!src) return;
    setFolderBusy(true);
    try {
      const logoFile = src.images.find((f) => isLogoFileName(f.name));
      const screenshotFiles = src.images.filter((f) => isScreenshotFileName(f.name));
      const photoFiles = src.images.filter((f) => f !== logoFile && !screenshotFiles.includes(f) && !isMirrorFileName(f.name));
      const toFile = async (f: (typeof src.images)[number]) => {
        const blob = await f.read();
        return new File([blob], f.name, { type: blob.type });
      };
      const imported: Asset[] = await importFolderImages(photoFiles);
      // Screenshots: kept only when the app UI can be cleaned off (else skipped, as before).
      const screenshots: Asset[] = [];
      let skippedShots = 0;
      for (const f of screenshotFiles) {
        const a = await importImageFile(await toFile(f));
        const c = await cleanPhoto(a).catch(() => null);
        if (c) screenshots.push(a);
        else skippedShots++;
      }
      const cleaned = await cleanAll([...imported, ...screenshots]);
      const photos = cleaned.photos;
      // Start finding the band in the background while the details are checked.
      if (form?.findSubject !== false) { prefetchSubjects(photos.map((p) => p.id)); prefetchHeads(photos.map((p) => p.id)); }
      const rawLogo = logoFile ? await importImageFile(await toFile(logoFile)) : null;
      const keyed = rawLogo ? await cleanLogo(rawLogo).catch(() => null) : null;
      const bandLogo = keyed ?? rawLogo;
      setLogoGuess(!bandLogo ? (photos.find(looksLikeLogo) ?? null) : null);
      const comFile = src.texts.find((t) => /^comunicado|^statement/i.test(t.name));
      const infoTexts = src.texts.filter((t) => t !== comFile);
      const infoFile = infoTexts.find((t) => /event|evento|info/i.test(t.name)) ?? infoTexts[0];
      const comunicado = comFile ? (await comFile.read()).trim() : '';
      const parsed = infoFile ? parseEventInfo(await infoFile.read()) : {};
      const filled = Object.fromEntries(Object.entries(parsed).filter(([, v]) => v !== undefined && v !== ''));
      setForm(
        (prev) =>
          prev &&
          withDupes({
            ...prev,
            ...filled,
            support: parsed.support?.length ? parsed.support : prev.support,
            ...(comunicado ? { comunicado } : {}),
            photos: [...prev.photos, ...photos],
            bandLogo: bandLogo ?? prev.bandLogo,
            originals: [...prev.originals, ...cleaned.originals, ...(keyed && rawLogo ? [rawLogo] : [])],
          }),
      );
      setFolderNote(
        [
          `From “${src.folder}”: ${photos.length} photo${photos.length === 1 ? '' : 's'}`,
          bandLogo ? `band logo (${logoFile!.name})` : 'no logo.* file',
          infoFile ? `event info from ${infoFile.name}` : 'no event info .txt',
          comFile ? `comunicado from ${comFile.name}` : '',
          screenshots.length ? `${screenshots.length} screenshot${screenshots.length === 1 ? '' : 's'} cleaned of app UI` : '',
          skippedShots ? `skipped ${skippedShots} screenshot${skippedShots === 1 ? '' : 's'} (app UI not recognised)` : '',
          cleaned.originals.length ? `${cleaned.originals.length} photo${cleaned.originals.length === 1 ? '' : 's'} cleaned automatically (↺ to revert)` : '',
          keyed ? 'logo background made transparent' : '',
        ]
          .filter(Boolean)
          .join(' · ') + '. Check the details below, then generate.',
      );
    } finally {
      setFolderBusy(false);
    }
  };
  /** Desktop: photos added to the remembered source folder since (P3); names already in the project are skipped. */
  const addNewFromFolder = async () => {
    setFolderBusy(true);
    try {
      const files = await rescanSourceFolder();
      if (!files) {
        setFolderNote('This project has no remembered source folder (it was not started from a folder, or the folder moved). Use “Start from a folder…” or add photos below.');
        return;
      }
      const base = (n: string) => n.replace(/\.[^.]+$/, '').toLowerCase();
      const known = new Set([...Object.values(useProject.getState().assets), ...form!.photos, ...(form!.bandLogo ? [form!.bandLogo] : [])].map((a) => a.name.toLowerCase()));
      const fresh = files.filter((f) => !known.has(base(f.name)) && !isLogoFileName(f.name) && !isScreenshotFileName(f.name) && !isMirrorFileName(f.name));
      const photos: Asset[] = await importFolderImages(fresh);
      await addPhotos(photos);
      setFolderNote(photos.length ? `Added ${photos.length} new photo${photos.length === 1 ? '' : 's'} from the source folder: ${fresh.map((f) => f.name).join(', ')}.` : 'No new photos in the source folder.');
    } finally {
      setFolderBusy(false);
    }
  };
  // Live size of the first batch (same planning as the generator; fonts don't change the count).
  const canHideBand = bandInEventName(form);
  const batchCount = form.photos.length
    ? firstBatch(
        {
          ...emptyShow(),
          ...form,
          support: form.support.filter((a) => a.name.trim()),
          photoIds: form.photos.map((p) => p.id),
          logoIds: [],
          bandLogoId: form.bandLogo?.id ?? null,
          batch: form.batch,
        },
        Object.fromEntries([...form.photos, ...(form.bandLogo ? [form.bandLogo] : [])].map((a) => [a.id, a])),
        countPairs,
        1,
      ).length
    : null;
  const errors: Record<Required, boolean> = {
    photos: form.photos.length === 0,
    date: !form.date,
    venue: !form.venue.trim(),
    headline: !form.headliner.trim() && !form.eventName.trim(),
  };
  const valid = !Object.values(errors).some(Boolean);
  const err = (k: Required) => (touched && errors[k] ? 'invalid' : '');

  const input = (key: keyof TextFields, placeholder = '', extra: React.InputHTMLAttributes<HTMLInputElement> & { req?: Required } = {}) => {
    const { req, ...rest } = extra;
    return (
      <input
        name={key}
        placeholder={placeholder}
        value={form[key]}
        className={req ? err(req) : ''}
        onChange={(e) => set({ [key]: e.target.value } as Partial<Form>)}
        {...rest}
      />
    );
  };

  const kits = loadBrandKits();
  const setTour = (i: number, patch: Partial<TourDate>) =>
    setForm((prev) => prev && { ...prev, tourDates: prev.tourDates.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const setAct = (i: number, patch: Partial<Act>) =>
    set({ support: form.support.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  /** Pasted running order → start/end times on the lineup + full runningOrder (acts + crew) for bands. */
  const readOrder = () => {
    const r = applyRunningOrder(
      { headliner: form.headliner, headlinerStart: form.headlinerStart, headlinerEnd: form.headlinerEnd, support: form.support.filter((a) => a.name.trim()), runningOrder: form.runningOrder },
      order,
    );
    set({
      headlinerStart: r.show.headlinerStart ?? '',
      headlinerEnd: r.show.headlinerEnd ?? '',
      support: r.show.support.length ? r.show.support : [{ name: '', origin: '' }],
      runningOrder: r.show.runningOrder,
    });
    setOrderNote({ kept: r.kept, dropped: r.dropped });
  };
  /** A support act's logo: cleaned like the band logo (transparent, trimmed). */
  const setActLogo = async (i: number, a: Asset | null) => {
    const c = a ? await cleanLogo(a).catch(() => null) : null;
    const logo = c ?? a;
    setForm(
      (prev) =>
        prev && {
          ...prev,
          support: prev.support.map((x, j) => (j === i ? { ...x, logoId: logo?.id } : x)),
          actLogos: logo ? { ...prev.actLogos, [logo.id]: logo } : prev.actLogos,
          originals: c && a ? [...prev.originals, a] : prev.originals,
        },
    );
  };

  const submit = async () => {
    setTouched(true);
    if (!valid) return;
    const { photos, logos, support, bandLogo, batch, unusedPhotoIds, originals, findSubject, language, dateStyle, freeWithRsvp, tourDates, brandKit, runningOrder, actLogos, ...textFields } = form;
    const trimmed = Object.fromEntries(Object.entries(textFields).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])) as TextFields;
    const show: ShowInfo = {
      ...trimmed,
      freeWithRsvp: !!freeWithRsvp,
      brandKit,
      ...(runningOrder?.length ? { runningOrder } : {}),
      tourDates: tourDates.map((t) => ({ date: t.date, venue: t.venue.trim(), city: t.city.trim() })).filter((t) => t.date && (t.venue || t.city)),
      support: support
        .map((a) => ({
          name: a.name.trim(),
          origin: a.origin.trim(),
          ...(a.logoId && actLogos[a.logoId] ? { logoId: a.logoId } : {}),
          ...(a.start ? { start: a.start } : {}),
          ...(a.end ? { end: a.end } : {}),
        }))
        .filter((a) => a.name),
      photoIds: photos.map((p) => p.id),
      logoIds: logos.map((p) => p.id),
      bandLogoId: bandLogo?.id ?? null,
      language: language === 'auto' ? undefined : language,
      dateStyle: dateStyle.preset === 'template' ? undefined : dateStyle,
      batch,
      unusedPhotoIds: unusedPhotoIds.filter((id) => photos.some((p) => p.id === id)),
      findSubject,
    };
    close();
    const keptActLogos = show.support.flatMap((a) => (a.logoId ? [actLogos[a.logoId]] : []));
    await actions.applyShow(show, [...photos, ...logos, ...(bandLogo ? [bandLogo] : []), ...keptActLogos, ...originals], mode);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      {cleaning && <CleanPanel asset={cleaning} original={form.originals.find((a) => a.id === cleaning.derivedFrom)} donors={form.photos.filter((a) => a.id !== cleaning.id)} onClose={() => setCleaning(null)} onApply={(fixed) => {
        setForm((prev) => prev && { ...prev, photos: prev.photos.map((a) => a.id === cleaning.id ? fixed : a), bandLogo: prev.bandLogo?.id === cleaning.id ? fixed : prev.bandLogo, originals: [...prev.originals, cleaning], unusedPhotoIds: prev.unusedPhotoIds.map((id) => id === cleaning.id ? fixed.id : id) });
        if (form.findSubject) { prefetchSubjects([fixed.id]); prefetchHeads([fixed.id]); }
        setCleaning(null);
      }} />}
      <form
        className="modal show-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        onKeyDown={(e) => e.key === 'Escape' && close()}
      >
        <h2>{mode === 'create' ? 'New show' : 'Show details'}</h2>
        <p className="hint">
          Fill in the event once and add as many photos of the main band as you like. The engine puts every photo into every
          layout that fits the show, so you can pick from all of them. Fields marked * are required; the rest are optional.
        </p>

        <div className="from-folder">
          <button type="button" className="primary" onClick={fromFolder} disabled={folderBusy} data-testid="from-folder">
            {folderBusy ? 'Reading the folder…' : 'Start from a folder…'}
          </button>
          {inTauri && mode === 'edit' && (
            <button type="button" onClick={addNewFromFolder} disabled={folderBusy} data-testid="add-from-folder" title="Photos added to the project's source folder since it was made">
              Add new photos from the folder
            </button>
          )}
          <span className="hint">One folder with the band photos, <code>logo.png</code> and an event info <code>.txt</code> (plus <code>comunicado.md</code> for a statement): everything gets filled in.</span>
        </div>
        {folderNote && <p className="folder-note" data-testid="folder-note">{folderNote}</p>}
        {logoGuess && (
          <p className="folder-note logo-guess" data-testid="logo-guess">
            <img src={assetUrl(logoGuess.id) ?? ''} alt="" /> “{logoGuess.name}” looks like a logo. Use it as the band logo?{' '}
            <button
              type="button"
              className="primary"
              onClick={() => {
                setForm((prev) => prev && { ...prev, photos: prev.photos.filter((a) => a.id !== logoGuess.id) });
                void setBandLogo(logoGuess);
                setLogoGuess(null);
              }}
              data-testid="logo-guess-yes"
            >
              Use as logo
            </button>{' '}
            <button type="button" onClick={() => setLogoGuess(null)}>
              No, it's a photo
            </button>
          </p>
        )}

        {/* ---- Photos ---- */}
        <fieldset>
          <legend>Band photos</legend>
          <div className={`field photo-pool ${err('photos')}`}>
            <span className="field-label">
              Photos of the main band <em>*</em> <span className="count">{form.photos.length ? `${form.photos.length} added` : ''}</span>
            </span>
            <div className="photo-row">
              <Thumbs
                items={form.photos}
                onClean={setCleaning}
                onRemove={(i) => set({ photos: form.photos.filter((_, j) => j !== i) })}
                unused={form.unusedPhotoIds}
                onRevert={(i) => revert(form.photos[i])}
                dupOf={dupOf}
                onToggleUse={(id) => set({ unusedPhotoIds: form.unusedPhotoIds.includes(id) ? form.unusedPhotoIds.filter((x) => x !== id) : [...form.unusedPhotoIds, id] })}
              />
              <DropZone
                label="+ Drop photos or click"
                testId="photos-input"
                folder
                className="pool-drop"
                onFiles={(as) => void addPhotos(as)}
              />
            </div>
          </div>
        </fieldset>

        {/* ---- Lineup ---- */}
        <fieldset>
          <legend>Lineup</legend>
          <div className="grid-band with-start gap">
            <Field label="Main band" required>
              {input('headliner', 'Headliner', { req: 'headline' })}
            </Field>
            <Field label="Origin">{input('headlinerOrigin', 'e.g. Atlanta, EU')}</Field>
            <Field label="Set starts">
              <input type="time" name="headlinerStart" value={form.headlinerStart ?? ''} onChange={(e) => set({ headlinerStart: e.target.value, runningOrder: undefined })} title="When the main band's set starts (for set times & running order; optional)" />
            </Field>
            <Field label="Set ends">
              <input type="time" name="headlinerEnd" value={form.headlinerEnd ?? ''} onChange={(e) => set({ headlinerEnd: e.target.value, runningOrder: undefined })} title="When the main band's set ends (for the bands' running order; gaps become stage changes)" />
            </Field>
          </div>
          <div className="field">
            <span className="field-label">Band logo (optional): used instead of the typed name on most flyers, recoloured to fit</span>
            <div className="photo-row band-logo">
              {form.bandLogo && <Thumbs items={[form.bandLogo]} contain onClean={setCleaning} onRemove={() => set({ bandLogo: null })} onRevert={() => revert(form.bandLogo!)} />}
              {!form.bandLogo && <DropZone label="+ Logo" testId="band-logo-input" onFiles={([a]) => a && void setBandLogo(a)} />}
            </div>
          </div>
          <Field label="Release note">
            {input('releaseNote', 'e.g. Presentando nuevo álbum, New album out now')}
          </Field>
          <Field label="Support acts label">
            {input('supportLabel', 'e.g. Invitados especiales, with special guests', { list: 'support-labels' })}
          </Field>
          <datalist id="support-labels">
            <option value="Invitados especiales" />
            <option value="Bandas invitadas" />
            <option value="Junto a" />
            <option value="With special guests" />
            <option value="With support from" />
          </datalist>
          <div className="field">
            <span className="field-label">Support acts</span>
            {form.support.map((a, i) => (
              <div key={i} className="support-row">
                <input name={`support-${i}`} placeholder={`Support act ${i + 1}`} value={a.name} onChange={(e) => setAct(i, { name: e.target.value })} />
                <input
                  name={`support-origin-${i}`}
                  className="origin"
                  placeholder="Origin (optional)"
                  value={a.origin}
                  onChange={(e) => setAct(i, { origin: e.target.value })}
                />
                <input
                  type="time"
                  name={`support-start-${i}`}
                  className="start"
                  value={a.start ?? ''}
                  onChange={(e) => set({ support: form.support.map((x, j) => (j === i ? { ...x, start: e.target.value || undefined } : x)), runningOrder: undefined })}
                  title="When this act's set starts (optional)"
                />
                <input
                  type="time"
                  name={`support-end-${i}`}
                  className="end"
                  value={a.end ?? ''}
                  onChange={(e) => set({ support: form.support.map((x, j) => (j === i ? { ...x, end: e.target.value || undefined } : x)), runningOrder: undefined })}
                  title="When this act's set ends (for the bands' running order; gaps become stage changes)"
                />
                <span className="act-logo" title="This act's logo (optional): the logo-wall layout shows it instead of the name">
                  {a.logoId && form.actLogos[a.logoId] ? (
                    <Thumbs items={[form.actLogos[a.logoId]]} contain onRemove={() => setAct(i, { logoId: undefined })} />
                  ) : (
                    <DropZone label="+ Logo" testId={`act-logo-${i}`} onFiles={([x]) => x && void setActLogo(i, x)} />
                  )}
                </span>
                <button type="button" title="Remove" onClick={() => set({ support: form.support.filter((_, j) => j !== i) })}>
                  ✕
                </button>
              </div>
            ))}
            <button type="button" className="add-support" onClick={() => set({ support: [...form.support, { name: '', origin: '' }] })}>
              + Add support act
            </button>
          </div>
          <details className="running-order" data-testid="running-order">
            <summary>Set times: paste the running order…</summary>
            <p className="hint">
              Paste the night's schedule as it is (copied from a doc or chat): the start times go on the acts above. Stage changes, soundcheck, closing and
              similar rows are left out; acts not in the lineup yet are added. Used by the gallery's <b>🕗 Set times</b> images for fans.
            </p>
            <textarea rows={4} value={order} onChange={(e) => setOrder(e.target.value)} placeholder={'8:00 – 8:35 PM Dependientes 35 min\n8:35 – 8:50 PM Cambio de escenario 15 min\n…'} data-testid="running-order-text" />
            <button type="button" onClick={readOrder} disabled={!order.trim()} data-testid="running-order-read">
              Read times
            </button>
            {orderNote && (
              <p className="folder-note" data-testid="running-order-note">
                {orderNote.kept.length ? (
                  <>
                    For fans: {orderNote.kept.map((k) => `${formatSetTime(k.start)} ${k.name}${k.added ? ' (added to the lineup)' : ''}`).join(' · ')}
                  </>
                ) : (
                  'No times found.'
                )}
                {orderNote.dropped.length > 0 && <> — left out: {orderNote.dropped.join(' · ')}</>}
              </p>
            )}
          </details>
          <Field label="Notas para bandas (itinerario)">
            {input('bandNotes', 'e.g. Load-in 7:00 PM · Backline compartido · Prueba de sonido 7:15 PM')}
          </Field>
        </fieldset>

        {/* ---- Event ---- */}
        <fieldset>
          <legend>Event</legend>
          <div className="grid2 gap">
            <Field label="Tour / event name">{input('eventName', 'e.g. Fall Tour 2026, Emo Nite', { req: 'headline' })}</Field>
            <Field label="Presented by">{input('presenter', 'e.g. Resound, Negative Days')}</Field>
          </div>
          <Field label="Extras / notes">
            {input('extras', 'e.g. + VIP meet & greet, Matinee, Costume contest', { list: 'event-extras' })}
          </Field>
          <Field label="For fans of">{input('fansOf', 'e.g. Turnstile, Fugazi, Drug Church')}</Field>
          <datalist id="event-extras">
            <option value="+ VIP meet & greet" />
            <option value="Matinee" />
            <option value="Costume contest" />
            <option value="Giveaways" />
          </datalist>
          <Field label="Flyer language">
            <select value={form.language} onChange={(e) => set({ language: e.target.value as FlyerLanguage })} data-testid="show-language">
              <option value="auto">System language</option>
              <option value="es-MX">Spanish</option>
              <option value="en-US">English</option>
            </select>
          </Field>
          <p className="hint">Controls printed words and date order only; flyer detail can still be minimal or full.</p>
          <p className="hint">No main band (themed night, party)? Leave it empty and fill in the event name: it becomes the headline.</p>
          <div className="grid4 gap">
            <Field label="Date" required>
              {input('date', '', { type: 'date', req: 'date' })}
            </Field>
            <Field label="Doors">{input('doorsTime', '', { type: 'time' })}</Field>
            <Field label="Show">{input('showTime', '', { type: 'time' })}</Field>
            <Field label="Age limit">{input('ageLimit', '+18', { list: 'age-limits' })}</Field>
          </div>
          <datalist id="age-limits">
            <option value="+18" />
            <option value="+21" />
            <option value="All ages" />
            <option value="Todas las edades" />
          </datalist>
          <Field label="Date style">
            <select data-testid="date-style" value={form.dateStyle.preset} onChange={(e) => set({ dateStyle: { preset: e.target.value as DateStyle['preset'] } })}>
              <option value="template">Template default</option>
              <option value="dots">Dots</option><option value="plain">Plain</option>
              <option value="long">Long</option><option value="numeric">Numeric</option>
            </select>
          </Field>
          {form.dateStyle.preset !== 'template' && <>
            <div className="version-row">
              <label><input type="checkbox" checked={form.dateStyle.weekday ?? form.dateStyle.preset === 'long'} onChange={(e) => set({ dateStyle: { ...form.dateStyle, weekday: e.target.checked } })} /> Weekday</label>
              <label><input type="checkbox" checked={form.dateStyle.year ?? form.dateStyle.preset !== 'long'} onChange={(e) => set({ dateStyle: { ...form.dateStyle, year: e.target.checked } })} /> Year</label>
              <label><input type="checkbox" checked={form.dateStyle.ordinals ?? false} onChange={(e) => set({ dateStyle: { ...form.dateStyle, ordinals: e.target.checked } })} /> English ordinals</label>
            </div>
            <div className="grid3 gap">
              <Field label="Month"><select value={form.dateStyle.month ?? (form.dateStyle.preset === 'long' ? 'long' : 'short')} onChange={(e) => set({ dateStyle: { ...form.dateStyle, month: e.target.value as 'short' | 'long' } })}><option value="short">Short</option><option value="long">Long</option></select></Field>
              <Field label="Separator"><select value={form.dateStyle.separator ?? 'default'} onChange={(e) => set({ dateStyle: { ...form.dateStyle, separator: e.target.value === 'default' ? undefined : e.target.value } })}><option value="default">Default</option><option value=" ">Space</option><option value=" . ">Dots</option><option value="/">Slash</option><option value="-">Dash</option></select></Field>
              <Field label="Case"><select value={form.dateStyle.case ?? 'upper'} onChange={(e) => set({ dateStyle: { ...form.dateStyle, case: e.target.value as 'upper' | 'title' } })}><option value="upper">Uppercase</option><option value="title">Natural case</option></select></Field>
            </div>
          </>}
          <p className="hint" data-testid="date-preview">{formatShowDate(form.date, localeFor(form, navigator.language), 'dots', form.dateStyle)}</p>
        </fieldset>

        {/* ---- Comunicado ---- */}
        <fieldset>
          <legend>Comunicado (band statement)</legend>
          <textarea
            rows={6}
            value={form.comunicado ?? ''}
            onChange={(e) => set({ comunicado: e.target.value })}
            placeholder={'# Comunicado\n\nQueremos contarles que…\n\n— BRAILLE'}
            data-testid="comunicado-text"
          />
          <p className="hint" data-testid="comunicado-preview">{comunicadoNote(form.comunicado ?? '')}</p>
        </fieldset>

        {/* ---- Brand kit ---- */}
        <fieldset>
          <legend>Brand kit</legend>
          <div className="grid2 gap">
            <Field label="Kit">
              <select
                value={form.brandKit?.name ?? ''}
                onChange={(e) => {
                  const kit = kits.find((k) => k.name === e.target.value);
                  setForm((prev) => prev && { ...prev, brandKit: kit ? { ...kit, onlyLayout: prev.brandKit?.onlyLayout } : undefined, tickets: kit?.footer && !prev.tickets.trim() ? kit.footer : prev.tickets });
                }}
                data-testid="brand-kit"
              >
                <option value="">None</option>
                {[...kits, ...(form.brandKit && !kits.some((k) => k.name === form.brandKit!.name) ? [form.brandKit] : [])].map((k) => (
                  <option key={k.name} value={k.name}>
                    {k.name}
                  </option>
                ))}
              </select>
            </Field>
            {form.brandKit && (
              <label className="field">
                <span className="field-label">&nbsp;</span>
                <span>
                  <input type="checkbox" checked={!!form.brandKit.onlyLayout} onChange={(e) => setForm((prev) => prev && prev.brandKit ? { ...prev, brandKit: { ...prev.brandKit, onlyLayout: e.target.checked } } : prev)} data-testid="kit-only-layout" /> Only its layout
                </span>
              </label>
            )}
          </div>
          {kits.length === 0 && !form.brandKit && <p className="hint">Save one from a flyer you like: ◐ → Save as brand kit.</p>}
        </fieldset>

        {/* ---- Venue ---- */}
        <fieldset>
          <legend>Venue</legend>
          <div className="grid2 gap">
            <Field label="Saved venue">
              <select
                value={findVenue(form.venue)?.name ?? ''}
                onChange={(e) => {
                  const preset = VENUES.find((venue) => venue.name === e.target.value);
                  if (preset) set({ venue: preset.name, address: preset.address, city: preset.city, state: preset.state });
                }}
                data-testid="venue-preset"
              >
                <option value="">Custom venue</option>
                {VENUES.map((venue) => (
                  <option key={venue.name} value={venue.name}>
                    {venue.name} — {venue.city}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Venue" required>
              {input('venue', 'e.g. Nodriza Estudio, Paper Tiger', { req: 'venue' })}
            </Field>
            <Field label="Room / stage">
              {input('room', 'e.g. Side Room, Small Room, Main Stage', { list: 'room-stages' })}
            </Field>
            <datalist id="room-stages">
              <option value="Side Room" />
              <option value="Small Room" />
              <option value="Main Stage" />
            </datalist>
            <Field label="Address">{input('address', 'e.g. 2410 N St Mary’s St')}</Field>
            <Field label="City">{input('city', 'e.g. Monterrey, San Antonio')}</Field>
            <Field label="State">{input('state', 'e.g. N.L., TX')}</Field>
          </div>
          <div className="field tour-dates" data-testid="tour-dates">
            <span className="field-label">More dates (tour) — the date and venue above are the first stop</span>
            {form.tourDates.map((t, i) => (
              <div key={i} className="tour-row">
                <input type="date" value={t.date} onChange={(e) => setTour(i, { date: e.target.value })} data-tour={`date-${i}`} />
                <input placeholder="City" value={t.city} onChange={(e) => setTour(i, { city: e.target.value })} data-tour={`city-${i}`} />
                <input placeholder="Venue" value={t.venue} onChange={(e) => setTour(i, { venue: e.target.value })} data-tour={`venue-${i}`} />
                <button type="button" className="icon" title="Remove this date" onClick={() => setForm((prev) => prev && { ...prev, tourDates: prev.tourDates.filter((_, j) => j !== i) })}>
                  ✕
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setForm((prev) => prev && { ...prev, tourDates: [...prev.tourDates, { date: '', city: '', venue: '' }] })} data-testid="add-tour-date">
              + Add a date
            </button>
          </div>
        </fieldset>

        {/* ---- Tickets ---- */}
        <fieldset>
          <legend>Tickets</legend>
          <div className="grid3 gap">
            <Field label="Where to buy">{input('tickets', 'e.g. Passline, resoundpresents.com')}</Field>
            <Field label="Presale price">{input('pricePresale', 'e.g. $150')}</Field>
            <Field label="Door price">{input('priceDoor', 'e.g. $200')}</Field>
          </div>
          <div className="row gap" style={{ marginTop: '0.5rem' }}>
            <label>
              <input
                type="checkbox"
                data-testid="free-with-rsvp"
                checked={form.freeWithRsvp ?? false}
                onChange={(e) => set({ freeWithRsvp: e.target.checked })}
              /> Free with RSVP
            </label>
          </div>
        </fieldset>

        {/* ---- Logos ---- */}
        <fieldset>
          <legend>Logos</legend>
          <div className="field">
            <span className="field-label">Promoter, sponsor and ticketing logos (strip at the bottom, on fuller flyers)</span>
            <div className="photo-row">
              <Thumbs items={form.logos} contain onRemove={(i) => set({ logos: form.logos.filter((_, j) => j !== i) })} />
              <DropZone label="+ Add" testId="logos-input" onFiles={(as) => set({ logos: [...form.logos, ...as] })} />
            </div>
          </div>
        </fieldset>

        <fieldset className="versions" data-testid="versions">
          <legend>Versions</legend>
          <label><input type="checkbox" checked={form.batch.portrait916 ?? false} onChange={(e) => set({ batch: { ...form.batch, portrait916: e.target.checked } })} data-version="portrait916" /> Also as 9:16 (1080×1920)</label>
          <div className="field">
            <span className="field-label">
              Every photo goes into every layout that fits. Each one can also come in these versions
              {mode === 'edit' ? ' (used when the flyers are generated again)' : ''}:
            </span>
            <div className="version-row">
              <label>
                <input type="checkbox" checked={form.batch.twins} onChange={(e) => set({ batch: { ...form.batch, twins: e.target.checked } })} data-version="twins" /> Colour + B&amp;W twin
              </label>
              <label title="Light house and editorial flyers also with a dark background">
                <input type="checkbox" checked={form.batch.dark} onChange={(e) => set({ batch: { ...form.batch, dark: e.target.checked } })} data-version="dark" /> Dark version (house, editorial)
              </label>
              <label title="Photos whose two main colours are about equally strong: every colour flyer also with those two colours exchanged">
                <input type="checkbox" checked={form.batch.secondColour !== false} onChange={(e) => set({ batch: { ...form.batch, secondColour: e.target.checked } })} data-version="secondColour" /> Both main colours (photos with two equal colours)
              </label>
              <label title="Posters come with film grain by default (uncheck for clean, no-grain posters)">
                <input type="checkbox" checked={form.batch.grain !== false} onChange={(e) => set({ batch: { ...form.batch, grain: e.target.checked } })} data-version="grain" /> Film grain on posters
              </label>
              {canHideBand && (
                <label title="The event name already has the band's name">
                  <input type="checkbox" checked={form.batch.noBand} onChange={(e) => set({ batch: { ...form.batch, noBand: e.target.checked } })} data-version="noBand" /> Also without the band name
                </label>
              )}
            </div>
            <span className="field-label">Layouts in batches:</span>
            <div className="version-row" data-testid="layouts">
              {TEMPLATES.map((t) => {
                const skipped = (form.batch.skipLayouts ?? []).includes(t.id);
                return (
                  <label key={t.id} title={t.description}>
                    <input
                      type="checkbox"
                      checked={!skipped}
                      onChange={(e) => {
                        const rest = (form.batch.skipLayouts ?? []).filter((id) => id !== t.id);
                        set({ batch: { ...form.batch, skipLayouts: e.target.checked ? rest : [...rest, t.id] } });
                      }}
                      data-layout={t.id}
                    />{' '}
                    {t.name}
                  </label>
                );
              })}
            </div>
            <label className="find-subject" title="Uses a small AI model on this PC (offline). Poster text then avoids the band's bodies and instruments, not only faces.">
              <input
                type="checkbox"
                checked={form.findSubject}
                onChange={(e) => {
                  set({ findSubject: e.target.checked });
                  if (e.target.checked) { prefetchSubjects(form.photos.map((p) => p.id)); prefetchHeads(form.photos.map((p) => p.id)); }
                }}
                data-testid="find-subject"
              />{' '}
              Find the band's shape in each photo (keeps poster text off bodies and instruments; starts in the background as photos are added)
            </label>
            <span className="hint" data-testid="batch-count">
              {batchCount === null ? 'Add photos to see how many flyers.' : `≈ ${batchCount} flyers`}
            </span>
          </div>
        </fieldset>

        {touched && !valid && (
          <p className="form-error">
            Required: {[errors.photos && 'at least one photo', errors.headline && 'main band or event name', errors.date && 'date', errors.venue && 'venue'].filter(Boolean).join(', ')}.
          </p>
        )}

        <div className="modal-actions">
          {mode === 'create' ? (
            <button
              type="button"
              onClick={() => {
                close();
                actions.startBlank();
              }}
            >
              Skip — blank canvas
            </button>
          ) : (
            <button type="button" onClick={close}>
              Cancel
            </button>
          )}
          <button type="submit" className="primary">
            {mode === 'create' ? 'Generate flyers' : 'Apply to all flyers'}
          </button>
        </div>
      </form>
    </div>
  );
}
