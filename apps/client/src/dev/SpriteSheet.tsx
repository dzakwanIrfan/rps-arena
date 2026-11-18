import { MOVES } from '@rps-arena/shared/types';
import { AGS_CONFIG } from '@rps-arena/shared/ags-config';
import { PixelCard } from '../components/ui/PixelCard';
import { CoinIcon, ConnectionIcon, InviteIcon, Logo, MoveIcon, ScreenIcon, TrophyIcon } from '../components/pixel-art/icons';
import { SCREENS } from '../shell/screens';

// Dev gallery section: every sprite at every scale it ships at, plus the palette-swap states, for design review.
export function SpriteSheet() {
  return (
    <>
      <PixelCard titleId="g-logo" title="Logo">
        <div className="sheet">
          <figure>
            <Logo variant="title" scale={3} />
            <figcaption>Title screen, 3x</figcaption>
          </figure>
          <figure>
            <Logo variant="bar" scale={2} />
            <figcaption>Status bar, 2x</figcaption>
          </figure>
          <figure>
            <Logo variant="mark" scale={2} />
            <figcaption>Phone mark, 2x</figcaption>
          </figure>
        </div>
      </PixelCard>

      <PixelCard titleId="g-moves" title="Moves and their states">
        <div className="sheet">
          {MOVES.map((move) => (
            <figure key={move}>
              <div className="sheet__row">
                <MoveIcon move={move} scale={1} />
                <MoveIcon move={move} scale={2} />
                <MoveIcon move={move} scale={3} />
              </div>
              <figcaption>{move}: 1x, 2x, 3x</figcaption>
            </figure>
          ))}
          {MOVES.map((move) => (
            <figure key={`${move}-lose`}>
              <MoveIcon move={move} lose />
              <figcaption>{move}, losing</figcaption>
            </figure>
          ))}
          <figure>
            <MoveIcon move="rock" skin={AGS_CONFIG.itemSkus.skinRockGold} />
            <figcaption>rock, gold skin</figcaption>
          </figure>
        </div>
      </PixelCard>

      <PixelCard titleId="g-icons" title="Screen and status icons">
        <div className="sheet">
          {SCREENS.map((s) => (
            <figure key={s.id}>
              <ScreenIcon screen={s.id} />
              <figcaption>{s.label}</figcaption>
            </figure>
          ))}
          <figure>
            <CoinIcon />
            <figcaption>RPSC coin</figcaption>
          </figure>
          <figure>
            <TrophyIcon />
            <figcaption>Rank</figcaption>
          </figure>
          <figure>
            <InviteIcon />
            <figcaption>Invite</figcaption>
          </figure>
          {(['connected', 'reconnecting', 'offline'] as const).map((kind) => (
            <figure key={kind}>
              <ConnectionIcon kind={kind} />
              <figcaption>Lobby {kind}</figcaption>
            </figure>
          ))}
        </div>
      </PixelCard>
    </>
  );
}
