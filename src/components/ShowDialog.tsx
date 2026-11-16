import { useEffect, useRef, useState, type ReactNode } from 'react';
import { actions } from '../lib/actions';
import { isImageFile, readImageFile } from '../lib/images';
import { makeAsset } from '../model/doc';
import type { Act, Asset, ShowInfo } from '../model/types';
import { useDoc } from '../store/docStore';
import { useUi } from '../store/uiStore';

type TextFields = Omit<ShowInfo, 'support' | 'mainPhotoId' | 'photoIds' | 'logoIds'>;

interface Form extends TextFields {
  support: Act[];
  mainPhoto: Asset | null;
  photos: Asset[];
  logos: Asset[];
}

const REQUIRED = ['mainPhoto', 'date', 'venue', 'headliner'] as const;
type Required = (typeof REQUIRED)[number];

async function filesToAssets(files: FileList | File[]): Promise<Asset[]> {
  const out: Asset[] = [];
  for (const f of [...files].filter(isImageFile)) {
    const img = await readImageFile(f);
    out.push(makeAsset(img.src, img.aspect, img.name));
  }
  return out;
}

function PhotoDrop({
  label,
  multiple,
  testId,
  onFiles,
  children,
}: {
  label: string;
  multiple?: boolean;
  testId: string;
  onFiles: (assets: Asset[]) => void;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`photo-drop${over ? ' over' : ''}`}
      onClick={() => input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setOver(false);
        const assets = await filesToAssets(e.dataTransfer.files);
        if (assets.length) onFiles(multiple ? assets : assets.slice(0, 1));
      }}
    >
      {children ?? <span>{label}</span>}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple={multiple}
        hidden
        data-testid={testId}
        onChange={async (e) => {
          if (e.target.files) onFiles(await filesToAssets(e.target.files));
          e.target.value = '';
        }}
      />
    </div>
  );
}

function Thumbs({ items, onRemove, onAdd, testId, contain }: { items: Asset[]; onRemove: (i: number) => void; onAdd: (a: Asset[]) => void; testId: string; contain?: boolean }) {
  return (
    <div className="photo-row">
      {items.map((p, i) => (
        <div key={p.id} className={`thumb${contain ? ' contain' : ''}`}>
          <img src={p.src} alt={p.name} />
          <button type="button" className="thumb-x" title="Remove" onClick={() => onRemove(i)}>
            ✕
          </button>
        </div>
      ))}
      <PhotoDrop label="+ Add" multiple testId={testId} onFiles={onAdd} />
    </div>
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

export function ShowDialog() {
  const mode = useUi((s) => s.showDialog);
  const close = useUi((s) => s.closeShowDialog);
  const [form, setForm] = useState<Form | null>(null);
  const [relayout, setRelayout] = useState(false);
  const [touched, setTouched] = useState(false);

  // Load the current show info whenever the dialog opens.
  useEffect(() => {
    if (!mode) return setForm(null);
    const { show, assets } = useDoc.getState().doc;
    const { mainPhotoId, photoIds, logoIds, support, ...textFields } = show;
    setForm({
      ...textFields,
      support: support.length ? support : [{ name: '', origin: '' }],
      mainPhoto: mainPhotoId ? (assets[mainPhotoId] ?? null) : null,
      photos: photoIds.map((id) => assets[id]).filter(Boolean),
      logos: logoIds.map((id) => assets[id]).filter(Boolean),
    });
    setRelayout(mode === 'create');
    setTouched(false);
  }, [mode]);

  if (!mode || !form) return null;

  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  const errors: Record<Required, boolean> = {
    mainPhoto: !form.mainPhoto,
    date: !form.date,
    venue: !form.venue.trim(),
    headliner: !form.headliner.trim(),
  };
  const valid = !Object.values(errors).some(Boolean);
  const err = (k: Required) => (touched && errors[k] ? 'invalid' : '');

  /** Plain text input bound to a string field of the form. */
  const input = (key: keyof TextFields, placeholder = '', extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input
      name={key}
      placeholder={placeholder}
      value={form[key]}
      className={(REQUIRED as readonly string[]).includes(key) ? err(key as Required) : ''}
      onChange={(e) => set({ [key]: e.target.value } as Partial<Form>)}
      {...extra}
    />
  );

  const setAct = (i: number, patch: Partial<Act>) =>
    set({ support: form.support.map((a, j) => (j === i ? { ...a, ...patch } : a)) });

  const submit = async () => {
    setTouched(true);
    if (!valid) return;
    const { mainPhoto, photos, logos, support, ...textFields } = form;
    const trimmed = Object.fromEntries(Object.entries(textFields).map(([k, v]) => [k, v.trim()])) as TextFields;
    const show: ShowInfo = {
      ...trimmed,
      support: support.map((a) => ({ name: a.name.trim(), origin: a.origin.trim() })).filter((a) => a.name),
      mainPhotoId: mainPhoto!.id,
      photoIds: photos.map((p) => p.id),
      logoIds: logos.map((p) => p.id),
    };
    close();
    await actions.applyShow(show, [mainPhoto!, ...photos, ...logos], mode === 'create' || relayout);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form
        className="modal show-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        onKeyDown={(e) => e.key === 'Escape' && close()}
      >
        <h2>{mode === 'create' ? 'New show flyer' : 'Show details'}</h2>
        <p className="hint">Fields marked * are required. Everything else is optional and left off the flyer when empty.</p>

        {/* ---- Photos ---- */}
        <fieldset>
          <legend>Photos</legend>
          <div className="field">
            <span className="field-label">
              Main photo <em>*</em>
            </span>
            <div className={`photo-main ${err('mainPhoto')}`}>
              <PhotoDrop
                label="Drop the main photo here or click to choose"
                testId="main-photo-input"
                onFiles={([a]) => a && set({ mainPhoto: a })}
              >
                {form.mainPhoto ? <img src={form.mainPhoto.src} alt={form.mainPhoto.name} /> : undefined}
              </PhotoDrop>
            </div>
          </div>
          <div className="field">
            <span className="field-label">Additional photos</span>
            <Thumbs
              items={form.photos}
              testId="extra-photos-input"
              onRemove={(i) => set({ photos: form.photos.filter((_, j) => j !== i) })}
              onAdd={(as) => set({ photos: [...form.photos, ...as] })}
            />
          </div>
        </fieldset>

        {/* ---- Event ---- */}
        <fieldset>
          <legend>Event</legend>
          <div className="grid2 gap">
            <Field label="Tour / event name">{input('eventName', 'e.g. Space Wave Tour 2026, Re-Vuelo 003')}</Field>
            <Field label="Presented by">{input('presenter', 'e.g. Negative Days')}</Field>
          </div>
          <div className="grid4 gap">
            <Field label="Date" required>
              {input('date', '', { type: 'date' })}
            </Field>
            <Field label="Doors">{input('doorsTime', '', { type: 'time' })}</Field>
            <Field label="Show">{input('showTime', '', { type: 'time' })}</Field>
            <Field label="Age limit">{input('ageLimit', '+18', { list: 'age-limits' })}</Field>
          </div>
          <datalist id="age-limits">
            <option value="+18" />
            <option value="+21" />
            <option value="Todas las edades" />
          </datalist>
        </fieldset>

        {/* ---- Venue ---- */}
        <fieldset>
          <legend>Venue</legend>
          <div className="grid2 gap">
            <Field label="Venue" required>
              {input('venue', 'e.g. Nodriza Estudio')}
            </Field>
            <Field label="Address">{input('address', 'e.g. C. Mariano Matamoros 534, Centro')}</Field>
            <Field label="City">{input('city', 'e.g. Monterrey')}</Field>
            <Field label="State">{input('state', 'e.g. N.L.')}</Field>
          </div>
        </fieldset>

        {/* ---- Lineup ---- */}
        <fieldset>
          <legend>Lineup</legend>
          <div className="grid-band gap">
            <Field label="Main band" required>
              {input('headliner', 'Headliner')}
            </Field>
            <Field label="Origin">{input('headlinerOrigin', 'e.g. Atlanta, EU')}</Field>
          </div>
          <Field label="Support acts label">
            {input('supportLabel', 'e.g. Invitados especiales, Junto a', { list: 'support-labels' })}
          </Field>
          <datalist id="support-labels">
            <option value="Invitados especiales" />
            <option value="Bandas invitadas" />
            <option value="Junto a" />
            <option value="Con" />
          </datalist>
          <div className="field">
            <span className="field-label">Support acts</span>
            {form.support.map((a, i) => (
              <div key={i} className="support-row">
                <input
                  name={`support-${i}`}
                  placeholder={`Support act ${i + 1}`}
                  value={a.name}
                  onChange={(e) => setAct(i, { name: e.target.value })}
                />
                <input
                  name={`support-origin-${i}`}
                  className="origin"
                  placeholder="Origin (optional)"
                  value={a.origin}
                  onChange={(e) => setAct(i, { origin: e.target.value })}
                />
                <button
                  type="button"
                  title="Remove"
                  onClick={() => set({ support: form.support.filter((_, j) => j !== i) })}
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              type="button"
              className="add-support"
              onClick={() => set({ support: [...form.support, { name: '', origin: '' }] })}
            >
              + Add support act
            </button>
          </div>
        </fieldset>

        {/* ---- Tickets ---- */}
        <fieldset>
          <legend>Tickets</legend>
          <div className="grid3 gap">
            <Field label="Where to buy">{input('tickets', 'e.g. Passline, nodrizaestudio.com')}</Field>
            <Field label="Presale price">{input('pricePresale', 'e.g. $150')}</Field>
            <Field label="Door price">{input('priceDoor', 'e.g. $200')}</Field>
          </div>
          <p className="hint">Only a door price → printed as "COVER". Presale + door → "PREVENTA … / TAQUILLA …".</p>
        </fieldset>

        {/* ---- Logos ---- */}
        <fieldset>
          <legend>Logos</legend>
          <div className="field">
            <span className="field-label">Promoter, sponsor and ticketing logos (shown in a strip at the bottom)</span>
            <Thumbs
              items={form.logos}
              contain
              testId="logos-input"
              onRemove={(i) => set({ logos: form.logos.filter((_, j) => j !== i) })}
              onAdd={(as) => set({ logos: [...form.logos, ...as] })}
            />
          </div>
        </fieldset>

        {mode === 'edit' && (
          <label className="relayout">
            <input type="checkbox" checked={relayout} onChange={(e) => setRelayout(e.target.checked)} />
            Re-do layout (moves generated layers back to their default positions and sizes)
          </label>
        )}

        {touched && !valid && <p className="form-error">Fill in the required fields marked *.</p>}

        <div className="modal-actions">
          <button type="button" onClick={close}>
            {mode === 'create' ? 'Skip — blank canvas' : 'Cancel'}
          </button>
          <button type="submit" className="primary">
            {mode === 'create' ? 'Create flyer' : 'Apply'}
          </button>
        </div>
      </form>
    </div>
  );
}
