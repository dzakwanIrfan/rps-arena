import { useState } from 'react';
import { PixelButton } from '../components/ui/PixelButton';
import { applyTheme, type Theme } from '../theme';

// One stable label; aria-pressed says whether the Slate (dark) theme is on (UX-28, WAI-ARIA APG toggle button).
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  const toggle = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    applyTheme(next, { remember: true });
    setTheme(next);
  };
  return (
    <PixelButton pressed={theme === 'dark'} onClick={toggle}>
      Dark theme
    </PixelButton>
  );
}
