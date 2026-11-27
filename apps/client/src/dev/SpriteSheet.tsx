import { MOVES } from '@rps-arena/shared/types';
import { SKIN_SKUS, skinMove } from '@rps-arena/shared/skins';
import { PixelCard } from '../components/ui/PixelCard';
import { CardBackIcon, ChipIcon, CoinIcon, LockIcon, ConnectionIcon, InviteIcon, Logo, MoveIcon, PlatformIcon, ScreenIcon, TrophyIcon } from '../components/pixel-art/icons';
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
            <div className="sheet__row">
              <Logo variant="emblem" scale={1} />
              <Logo variant="emblem" scale={2} />
              <Logo variant="emblem" scale={4} />
            </div>
            <figcaption>Emblem: browser tab 1x, status bar 2x, 4x</figcaption>
          </figure>
        </div>
      </PixelCard>

      {/* R-23: new Liar's Table sprites, waiting for the user's approval before the app uses them. */}
      <PixelCard titleId="g-table-pieces" title="Liar's Table pieces (pending approval)">
        <div className="sheet">
          <figure>
            <div className="sheet__row">
              <ChipIcon scale={1} />
              <ChipIcon scale={2} />
              <ChipIcon scale={3} />
              <CoinIcon scale={2} />
            </div>
            <figcaption>Chip 1x 2x 3x, next to the RPSC coin</figcaption>
          </figure>
          <figure>
            <div className="sheet__row">
              <CardBackIcon scale={1} />
              <CardBackIcon scale={2} />
              <CardBackIcon scale={3} />
            </div>
            <figcaption>Card back: a hidden claim or lock</figcaption>
          </figure>
          <figure>
            <div className="sheet__row">
              <LockIcon scale={1} />
              <LockIcon scale={2} />
              <LockIcon scale={3} />
            </div>
            <figcaption>Lock: this seat has locked its move</figcaption>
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
        </div>
      </PixelCard>

      <PixelCard titleId="g-skins" title="Skins (ADR 006): normal and losing">
        <div className="sheet">
          {SKIN_SKUS.map((sku) => {
            const move = skinMove(sku) ?? 'rock';
            return (
              <figure key={sku}>
                <div className="sheet__row">
                  <MoveIcon move={move} skin={sku} />
                  <MoveIcon move={move} skin={sku} lose />
                </div>
                <figcaption>{sku}</figcaption>
              </figure>
            );
          })}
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

      <PixelCard titleId="g-platforms" title="Sign-in platforms (ADR 008)">
        <div className="sheet">
          {(
            [
              ['device', 'Device ID (guest)'],
              ['discord', 'Discord'],
              ['steam', 'Any other platform'],
            ] as const
          ).map(([id, label]) => (
            <figure key={id}>
              <div className="sheet__row">
                <PlatformIcon platformId={id} scale={2} />
                <PlatformIcon platformId={id} scale={3} />
              </div>
              <figcaption>{label}</figcaption>
            </figure>
          ))}
        </div>
      </PixelCard>
    </>
  );
}
