import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from './App';
import { screenFromHash } from './shell/screens';

// renderToString needs no DOM, so this runs in Vitest's default node environment without jsdom.
describe('App', () => {
  it('renders the signed-out title screen with one h1 named "RPS Arena"', () => {
    const html = renderToString(<App initialPath="/" />);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    // The logo is a decorative drawing; the heading's name is the visually hidden text next to it.
    expect(html).toMatch(/<h1 class="title__logo"><svg[^>]*aria-hidden="true"[\s\S]*<span class="sr-only">RPS Arena<\/span><\/h1>/);
    expect(html).toMatch(/<main[\s>]/);
    expect(html).toContain('Sign in with AccelByte');
    expect(html).toContain('Signed out');
  });
});

describe('screenFromHash', () => {
  it.each([
    ['#store', 'store'],
    ['#log', 'log'],
    ['', 'arena'],
    ['#__ui', 'arena'],
    ['#unknown', 'arena'],
  ])('%s opens %s', (hash, screen) => {
    expect(screenFromHash(hash)).toBe(screen);
  });
});
