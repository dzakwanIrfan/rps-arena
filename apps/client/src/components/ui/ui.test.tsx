import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Field } from './Field';
import { Notice } from './Notice';
import { PixelBadge } from './PixelBadge';
import { PixelButton } from './PixelButton';
import { PixelCard } from './PixelCard';
import { PixelModal } from './PixelModal';
import { RowList } from './RowList';

describe('PixelButton', () => {
  it('is a real button that never submits a form by accident', () => {
    const html = renderToString(<PixelButton>Find a Quick Match</PixelButton>);
    expect(html).toMatch(/^<button type="button" class="px-btn px-frame px-btn--secondary px-btn--md"/);
    expect(html).not.toContain('aria-pressed');
  });

  it('keeps one label as a toggle and reports its state through aria-pressed', () => {
    expect(renderToString(<PixelButton pressed>Dark theme</PixelButton>)).toContain('aria-pressed="true"');
    expect(renderToString(<PixelButton pressed={false}>Dark theme</PixelButton>)).toContain('aria-pressed="false"');
  });

  it('hides a decorative icon from assistive technology', () => {
    expect(renderToString(<PixelButton icon={<svg />}>Buy</PixelButton>)).toContain('<span class="px-btn__icon" aria-hidden="true">');
  });
});

describe('PixelCard', () => {
  it('names the section by its heading', () => {
    const html = renderToString(
      <PixelCard titleId="store-title" title="Store" data-store-state="ready">
        body
      </PixelCard>,
    );
    expect(html).toContain('<section class="px-card px-frame px-card--surface" aria-labelledby="store-title" data-store-state="ready">');
    expect(html).toContain('<h2 id="store-title" class="px-card__title" tabindex="-1">Store</h2>');
  });

  it('uses h3 for a card nested in a screen', () => {
    expect(renderToString(<PixelCard titleId="t" title="Party" level={3} />)).toContain('<h3 id="t"');
  });
});

describe('PixelBadge', () => {
  it('carries the tone as a class next to readable text', () => {
    expect(renderToString(<PixelBadge tone="win">You win</PixelBadge>)).toBe('<span class="px-badge px-badge--win">You win</span>');
  });
});

describe('PixelModal', () => {
  it('renders a native dialog labelled by its title', () => {
    const html = renderToString(
      <PixelModal open={false} title="Buy the skin?" onClose={() => undefined} actions={<button type="button">Cancel</button>}>
        <p>50 RPSC</p>
      </PixelModal>,
    );
    expect(html).toMatch(/^<dialog class="px-modal px-frame" aria-labelledby="([^"]+)"><div class="px-modal__body"><h2 id="\1"/);
  });
});

describe('Field', () => {
  it('ties the hint and the error to the control', () => {
    const html = renderToString(
      <Field id="friend-id" label="Friend's user ID" hint="32 hexadecimal characters" error="That is not a user ID.">
        <input />
      </Field>,
    );
    expect(html).toContain('<label for="friend-id">');
    expect(html).toContain('<input id="friend-id" aria-describedby="friend-id-hint friend-id-error" aria-invalid="true"/>');
    expect(html).toContain('<p id="friend-id-error" class="field__error">That is not a user ID.</p>');
  });

  it('leaves the control undescribed when there is nothing to say', () => {
    expect(renderToString(<Field id="x" label="X"><input /></Field>)).toContain('<input id="x"/>');
  });
});

describe('Notice', () => {
  it('announces errors as alerts in an element the E2E scripts read', () => {
    expect(renderToString(<Notice tone="error">Lobby is offline.</Notice>)).toContain('<p class="error" role="alert">Lobby is offline.</p>');
  });

  it('keeps the dismiss label outside the message text', () => {
    const html = renderToString(<Notice onDismiss={() => undefined}>Saved.</Notice>);
    expect(html).toContain('<p class="status-line" role="status">Saved.</p>');
    expect(html.indexOf('Dismiss')).toBeGreaterThan(html.indexOf('</p>'));
  });
});

describe('RowList', () => {
  it('shows one empty state when there are no rows', () => {
    expect(renderToString(<RowList title="Requests" empty="No pending requests." rows={[]} />)).toContain('<p class="status-line">No pending requests.</p>');
  });

  it('keeps the data attributes and class names the E2E scripts select', () => {
    const html = renderToString(
      <RowList empty="-" rows={[{ key: 'a', name: 'Tester', meta: 'online', actions: <button type="button">Accept</button>, data: { 'data-user-id': 'a' } }]} />,
    );
    expect(html).toContain('<li data-user-id="a"><span class="person-name">Tester</span><span class="row-actions"><span class="presence">online</span><button');
  });
});
