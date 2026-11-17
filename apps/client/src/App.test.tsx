import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from './App';

// renderToString needs no DOM, so this runs in Vitest's default node environment without jsdom.
describe('App', () => {
  it('renders the shell with one h1 and the signed-out Account panel', () => {
    const html = renderToString(<App initialPath="/" />);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain('<h1>RPS Arena</h1>');
    expect(html).toMatch(/<header[\s>]/);
    expect(html).toMatch(/<main[\s>]/);
    expect(html).toContain('Sign in with AccelByte');
  });
});
