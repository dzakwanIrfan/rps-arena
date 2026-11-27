import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DebugDrawer } from '../components/game/DebugDrawer';
import { debugFromUrl, isDebugShortcut } from './debugDrawer';

const key = (patch: Partial<KeyboardEvent>) => ({ key: 'd', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...patch });

describe('debug drawer', () => {
  it('opens from ?debug=1 or ?debug=true only', () => {
    expect(debugFromUrl('?debug=1')).toBe(true);
    expect(debugFromUrl('?motion=instant&debug=true')).toBe(true);
    expect(debugFromUrl('?debug=0')).toBe(false);
    expect(debugFromUrl('')).toBe(false);
  });

  it('answers Ctrl+Shift+D and nothing else', () => {
    expect(isDebugShortcut(key({ ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isDebugShortcut(key({ key: 'D', ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isDebugShortcut(key({ ctrlKey: true }))).toBe(false);
    expect(isDebugShortcut(key({ ctrlKey: true, shiftKey: true, altKey: true }))).toBe(false);
  });

  it('stays mounted but hidden when closed, so score rows remain in the DOM', () => {
    const closed = renderToString(
      <DebugDrawer open={false} onClose={() => undefined}>
        <dl>
          <dt>Game session</dt>
        </dl>
      </DebugDrawer>,
    );
    expect(closed).toContain('hidden=""');
    expect(closed).toContain('Game session');
    expect(closed).toContain('aria-labelledby="debug-drawer-title"');
    expect(renderToString(<DebugDrawer open onClose={() => undefined}>x</DebugDrawer>)).not.toContain('hidden=""');
  });
});
