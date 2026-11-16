import { describe, expect, it } from 'vitest';
import { contrast, textOn } from '../color';
import { assetFileName, makeAsset, makeImage, newDoc, parseProject, serializeProject, uid } from '../doc';
import { SCHEMA_VERSION, type Variant } from '../types';
import { fixture } from './helpers';

describe('file format migrations', () => {
  it('v1 single flyer (inline image src) → v4 project', () => {
    const v1 = {
      schemaVersion: 1,
      artboard: newDoc().artboard,
      elements: [{ id: 'a', type: 'image', name: 'logo', src: 'data:image/png;base64,xx', aspect: 2, x: 0, y: 0, w: 1 }],
    };
    const p = parseProject(JSON.stringify(v1));
    expect(p.schemaVersion).toBe(SCHEMA_VERSION);
    expect(p.variants).toHaveLength(1);
    expect(p.variants[0].edited).toBe(true);
    const el = p.variants[0].elements[0];
    expect(el.type === 'image' && p.assets[el.assetId].src).toBe('data:image/png;base64,xx');
    expect(el.type === 'image' && p.assets[el.assetId].mime).toBe('image/png');
  });

  it('v2 support strings → acts', () => {
    const v2 = {
      schemaVersion: 2,
      artboard: newDoc().artboard,
      assets: {},
      elements: [],
      show: { date: '2026-01-01', venue: 'V', headliner: 'H', support: ['A', 'B'], mainPhotoId: null, photoIds: [] },
    };
    const p = parseProject(JSON.stringify(v2));
    expect(p.show.support).toEqual([
      { name: 'A', origin: '' },
      { name: 'B', origin: '' },
    ]);
    expect(p.show.city).toBe('');
  });

  it('v3 main + additional photos → photo pool', () => {
    const v3 = {
      schemaVersion: 3,
      artboard: newDoc().artboard,
      assets: { m: { id: 'm', aspect: 1, src: 'data:image/jpeg;base64,x' }, e: { id: 'e', aspect: 1, src: 'data:image/jpeg;base64,y' } },
      elements: [],
      show: { headliner: 'H', mainPhotoId: 'm', photoIds: ['e'], logoIds: [], support: [] },
    };
    const p = parseProject(JSON.stringify(v3));
    expect(p.show.photoIds).toEqual(['m', 'e']);
    expect('mainPhotoId' in p.show).toBe(false);
  });

  it('rejects newer versions and junk', () => {
    expect(() => parseProject(JSON.stringify({ schemaVersion: 99 }))).toThrow(/newer/);
    expect(() => parseProject('{"x":1}')).toThrow();
  });
});

describe('serializeProject', () => {
  it('round-trips, references files and prunes unused assets', () => {
    const { assets, info, photos, l1 } = fixture({}, 3);
    const orphan = makeAsset({ name: 'orphan', width: 10, height: 10 });
    const doc = { ...newDoc(), elements: [makeImage(photos[0])], show: info, assets };
    const v: Variant = { id: uid(), recipe: null, doc, starred: true, rejected: false, edited: true };
    const json = serializeProject(
      { presetId: 'ig-3x4', show: { ...info, logoIds: [l1.id] }, assets: { ...assets, [orphan.id]: orphan }, variants: [v] },
      (a) => ({ file: assetFileName(a) }),
    );
    const back = parseProject(json);
    expect(back.assets[orphan.id]).toBeUndefined();
    expect(back.assets[l1.id]).toBeDefined();
    expect(back.assets[photos[0].id].file).toBe(`${photos[0].id}.jpg`);
    expect(back.assets[photos[0].id].src).toBeUndefined();
    expect(back.variants[0].starred).toBe(true);
    expect(back.variants[0].elements).toHaveLength(1);
  });

  it('asset file names follow the mime type', () => {
    expect(assetFileName(makeAsset({ id: 'x', width: 1, height: 1, mime: 'image/png' }))).toBe('x.png');
    expect(assetFileName(makeAsset({ id: 'y', width: 1, height: 1, mime: 'image/jpeg' }))).toBe('y.jpg');
  });
});

describe('color', () => {
  it('picks readable text colours', () => {
    expect(textOn('#ffff00')).toBe('#111111');
    expect(textOn('#1a1a40')).toBe('#ffffff');
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
  });
});
