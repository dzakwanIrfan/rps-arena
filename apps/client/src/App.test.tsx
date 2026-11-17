import { MOVES } from '@rps-arena/shared/types';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from './App';

// renderToString needs no DOM, so this runs in Vitest's default node environment without jsdom.
describe('App', () => {
  it('renders one h1 and every move from @rps-arena/shared', () => {
    const html = renderToString(<App />);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain('<h1>RPS Arena</h1>');
    for (const move of MOVES) expect(html).toContain(`<li>${move}</li>`);
  });
});
