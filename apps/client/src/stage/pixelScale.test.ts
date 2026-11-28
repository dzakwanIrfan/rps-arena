import { describe, expect, it } from 'vitest';
import { artGrid } from './pixelScale';

// The examples of docs/threejs-immersion/04 section 2.
describe('artGrid', () => {
  it('320x568 phone at DPR 2', () => {
    expect(artGrid({ cssW: 256, cssH: 144, dpr: 2 })).toEqual({ dprEff: 2, k: 4, device: [512, 288], art: [128, 72], pad: [0, 0] });
  });

  it('375x667 phone at DPR 3 is capped at 2', () => {
    const g = artGrid({ cssW: 311, cssH: 144, dpr: 3, devicePx: [933, 432] });
    expect(g).toEqual({ dprEff: 2, k: 4, device: [622, 288], art: [155, 72], pad: [2, 0] });
  });

  it('1280x800 laptop at DPR 1', () => {
    expect(artGrid({ cssW: 760, cssH: 224, dpr: 1 })).toEqual({ dprEff: 1, k: 2, device: [760, 224], art: [380, 112], pad: [0, 0] });
  });

  it('125% zoom keeps whole buffer pixels per art pixel', () => {
    const g = artGrid({ cssW: 608, cssH: 224, dpr: 1.25 });
    expect(g).toEqual({ dprEff: 1.25, k: 3, device: [760, 280], art: [253, 93], pad: [1, 1] });
  });

  it('1920x1080 monitor at DPR 2 stays under the 0.06 MP budget', () => {
    const g = artGrid({ cssW: 960, cssH: 224, dpr: 2 });
    expect(g.art).toEqual([480, 112]);
    expect(g.art[0] * g.art[1]).toBeLessThanOrEqual(60_000);
  });

  it('never returns a zero size or a broken DPR', () => {
    expect(artGrid({ cssW: 0, cssH: 0, dpr: Number.NaN })).toEqual({ dprEff: 1, k: 2, device: [1, 1], art: [1, 1], pad: [0, 0] });
  });
});
