import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MuteToggle, SoundControl, SoundSettings } from './SoundControl';

describe('SoundControl (ADR 014, doc 04 section 8)', () => {
  it('Mute is a toggle with one fixed label and aria-pressed', () => {
    const html = renderToString(<MuteToggle />);
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('>Mute</span>');
    expect(html).toContain('px-speaker');
  });

  it('the status bar opens the levels in a native popover', () => {
    const html = renderToString(<SoundControl />);
    expect(html).toMatch(/popoverTarget="[^"]+"|popovertarget="[^"]+"/);
    expect(html).toContain('popover="auto"');
    expect(html).toContain('Sound settings');
  });

  it('has labelled ranges with a spoken value, a test button, and says when sound will start', () => {
    const html = renderToString(<SoundSettings idPrefix="t" />);
    expect(html).toContain('for="t-music"');
    expect(html).toContain('for="t-effects"');
    expect(html).toContain('aria-valuetext="50%"');
    expect(html).toContain('aria-valuetext="80%"');
    expect(html).toContain('Test sound');
    expect(html).toContain('Sound starts after your first click.');
  });
});
