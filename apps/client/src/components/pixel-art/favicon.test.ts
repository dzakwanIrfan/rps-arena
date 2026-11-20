import { describe, expect, it } from 'vitest';
import { defineSprite } from './sprite';
import { spriteToSvg } from './favicon';

describe('spriteToSvg', () => {
  it('draws each role in a literal colour, outline last, on the sprite grid', () => {
    const svg = spriteToSvg(defineSprite('t', ['oof', '.fh']), { o: '#000', f: '#f00', h: '#fff' });
    expect(svg).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2" shape-rendering="crispEdges">' +
        '<path d="M2 0h1v1h-1zM1 1h1v1h-1z" fill="#f00"/><path d="M2 1h1v1h-1z" fill="#fff"/><path d="M0 0h2v1h-2z" fill="#000"/></svg>',
    );
  });

  it('leaves out a role without a colour', () => {
    expect(spriteToSvg(defineSprite('t', ['s']), {})).not.toContain('<path');
  });
});
