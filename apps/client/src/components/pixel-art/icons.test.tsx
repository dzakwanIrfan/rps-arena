import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ClashSprite, MoveIcon } from './icons';

describe('MoveIcon clash frames (ADR 013)', () => {
  it('draws the frame in the move and skin palette', () => {
    const html = renderToString(<MoveIcon move="scissors" skin="skin-scissors-garden" frame="broken" />);
    expect(html).toContain('px-scissors');
    expect(html).toContain('px-skin-garden');
  });

  it('keeps the bands of a sealed rock paper-coloured, and leaves skins with their own drawing alone', () => {
    expect(renderToString(<MoveIcon move="rock" skin="skin-rock-gold" frame="sealed" />)).toContain('px-rock-sealed');
    // GEODE has its own drawing: the frame is ignored, the clash shows overlays on it instead.
    expect(renderToString(<MoveIcon move="rock" skin="skin-rock-geode" frame="sealed" />)).not.toContain('px-rock-sealed');
  });

  it('marks clash pieces as decoration', () => {
    expect(renderToString(<ClashSprite piece="ring-2" />)).toContain('aria-hidden="true"');
  });
});
