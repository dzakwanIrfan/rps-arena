import { ScreenIcon } from '../components/pixel-art/icons';
import { cx } from '../components/ui/cx';
import { SCREENS, type ScreenId } from './screens';

// One <nav> for every width: a left rail from 960 px, a bottom bar below it. On the bottom bar the Log entry moves
// to the status bar, because six labelled tabs do not fit a 320 px phone. The current screen is marked by a bar,
// a background, and aria-current, never by colour alone.
export function NavBar({ screen }: { screen: ScreenId }) {
  return (
    <nav className="nav" aria-label="Screens">
      <ul className="nav__list">
        {SCREENS.map((s) => (
          <li key={s.id} className={cx('nav__item', `nav__item--${s.group}`)}>
            <a className="nav__link" href={`#${s.id}`} aria-current={s.id === screen ? 'page' : undefined}>
              <ScreenIcon screen={s.id} />
              <span className="nav__label">{s.label}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
