import { emptyShow, makeAsset } from '../doc';
import type { FontPair } from '../fontPairs';
import type { Measure } from '../showLayout';
import type { Act, Asset, ShowInfo } from '../types';

/** Deterministic fake text measure: 0.55 em per character. */
export const measure: Measure = (t) => t.length * 0.55;

export const pairs: FontPair[] = [
  { id: 'condensed', kind: 'condensed', display: { family: 'Impact', weight: 400 }, meta: { family: 'Arial', weight: 700 } },
  { id: 'heavy', kind: 'heavy', display: { family: 'Arial Black', weight: 900 }, meta: { family: 'Arial', weight: 700 } },
  { id: 'serif', kind: 'serif', display: { family: 'Georgia', weight: 400 }, meta: { family: 'Georgia', weight: 400 } },
];

export const act = (name: string, origin = ''): Act => ({ name, origin });

const analysis = { avg: '#556677', palette: ['#cc3344', '#3355cc'], lumaTop: 0.3, lumaMid: 0.4, lumaBottom: 0.2 };

export function photoAsset(aspect = 1.33, name = 'photo'): Asset {
  return makeAsset({ name, width: 1000, height: Math.round(1000 * aspect), analysis });
}

export function fixture(show: Partial<ShowInfo> = {}, photoCount = 3) {
  const photos = Array.from({ length: photoCount }, (_, i) => photoAsset([1.5, 0.66, 1.25][i % 3], `p${i}`));
  const l1 = makeAsset({ name: 'l1', width: 300, height: 150 });
  const l2 = makeAsset({ name: 'l2', width: 200, height: 200 });
  const assets: Record<string, Asset> = Object.fromEntries([...photos, l1, l2].map((a) => [a.id, a]));
  const info: ShowInfo = {
    ...emptyShow(),
    date: '2026-12-05',
    venue: 'The Basement',
    headliner: 'Night Static',
    support: [act('Glass Teeth'), act('Low Orbit')],
    photoIds: photos.map((p) => p.id),
    ...show,
  };
  return { assets, info, photos, l1, l2 };
}

export const fullInfo = (logos: string[] = []): Partial<ShowInfo> => ({
  eventName: 'Space Wave Tour 2026',
  presenter: 'Negative Days',
  doorsTime: '20:00',
  showTime: '21:30',
  ageLimit: '+18',
  address: 'C. Mariano Matamoros 534',
  city: 'Monterrey',
  state: 'N.L.',
  headlinerOrigin: 'Atlanta, EU',
  supportLabel: 'Invitados especiales',
  support: [act('Clique', 'LA'), act('Felon')],
  tickets: 'Passline',
  pricePresale: '$150',
  priceDoor: '$200',
  logoIds: logos,
});
