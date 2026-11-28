import { MOVES } from '@rps-arena/shared/types';
import { SKIN_SKUS, skinMove } from '@rps-arena/shared/skins';
import { PixelCard } from '../components/ui/PixelCard';
import { CardBackIcon, ChipIcon, ClashSprite, CoinIcon, LockIcon, ConnectionIcon, InviteIcon, Logo, MoveIcon, PlatformIcon, ScreenIcon, SpeakerIcon, TrophyIcon, type ClashPiece } from '../components/pixel-art/icons';
import { MuteToggle } from '../shell/SoundControl';
import { SCREENS } from '../shell/screens';

const CLASH_EFFECTS: [ClashPiece, string][] = [
  ['slash', 'Slash across the paper'],
  ['impact-star', 'Impact burst'],
  ['ring-1', 'Shockwave ring, small'],
  ['ring-2', 'Shockwave ring, medium'],
  ['ring-3', 'Shockwave ring, large'],
  ['spark-s', 'Metal spark, small'],
  ['spark-l', 'Metal spark, large'],
  ['shard', 'Stone shard'],
];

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

      {/* ADR 014, R-23: the speaker for the sound control (docs/rematch-clash-audio/04 section 8.1), approved by the user 2026-11-28. */}
      <PixelCard titleId="g-sound-pieces" title="Sound control">
        <div className="sheet">
          <figure>
            <div className="sheet__row">
              <SpeakerIcon muted={false} scale={1} />
              <SpeakerIcon muted={false} />
              <SpeakerIcon muted={false} scale={3} />
            </div>
            <figcaption>Sound on: a speaker with two waves (sage, like the online signal)</figcaption>
          </figure>
          <figure>
            <div className="sheet__row">
              <SpeakerIcon muted scale={1} />
              <SpeakerIcon muted />
              <SpeakerIcon muted scale={3} />
            </div>
            <figcaption>Muted: the cone in ash, a cross instead of the waves (the shape changes, not only the colour)</figcaption>
          </figure>
          <figure>
            <div className="sheet__row">
              <MuteToggle />
            </div>
            <figcaption>The live Mute toggle as it sits in the status bar and the Account card; pressing it here mutes the app</figcaption>
          </figure>
        </div>
      </PixelCard>

      {/* ADR 013, R-23: the clash pieces of docs/rematch-clash-audio/03 section 7, approved by the user 2026-11-28. */}
      <PixelCard titleId="g-clash-pieces" title="Clash pieces">
        <div className="sheet">
          <figure>
            <div className="sheet__row">
              <MoveIcon move="paper" scale={3} />
              <MoveIcon move="paper" frame="cut-a" scale={3} />
              <MoveIcon move="paper" frame="cut-b" scale={3} />
            </div>
            <figcaption>Paper, then its two halves after the slash</figcaption>
          </figure>
          <figure>
            <div className="sheet__row">
              <MoveIcon move="scissors" scale={3} />
              <MoveIcon move="scissors" frame="closed" scale={3} />
              <MoveIcon move="scissors" frame="broken" scale={3} />
            </div>
            <figcaption>Scissors: open, closed for the cut, broken by the rock</figcaption>
          </figure>
          <figure>
            <div className="sheet__row">
              <MoveIcon move="rock" scale={3} />
              <MoveIcon move="rock" frame="sealed" scale={3} />
              <ClashSprite piece="ofuda" scale={3} />
            </div>
            <figcaption>Rock, then sealed by two ofuda strips (abstract brush marks, no characters)</figcaption>
          </figure>
          <figure>
            <div className="sheet__row">
              <MoveIcon move="paper" skin="skin-paper-map" frame="cut-a" scale={3} />
              <MoveIcon move="scissors" skin="skin-scissors-garden" frame="broken" scale={3} />
              <MoveIcon move="rock" skin="skin-rock-gold" frame="sealed" scale={3} />
              <MoveIcon move="scissors" frame="broken" lose scale={3} />
            </div>
            <figcaption>Frames keep the skin palette (map, garden, gold); the last one lost (ash)</figcaption>
          </figure>
          {CLASH_EFFECTS.map(([piece, caption]) => (
            <figure key={piece}>
              <div className="sheet__row">
                <ClashSprite piece={piece} scale={1} />
                <ClashSprite piece={piece} scale={2} />
                <ClashSprite piece={piece} scale={3} />
              </div>
              <figcaption>{caption}, 1x 2x 3x</figcaption>
            </figure>
          ))}
          <figure>
            <div className="sheet__row">
              {/* The stroke takes the stamp's colour: sage for a win, ash for a loss, ochre for a draw. */}
              <span style={{ color: 'var(--sage-ink)' }}>
                <ClashSprite piece="ink-swash" scale={2} />
              </span>
              <span style={{ color: 'var(--ash-ink)' }}>
                <ClashSprite piece="ink-swash" scale={2} />
              </span>
              <span style={{ color: 'var(--ochre-ink)' }}>
                <ClashSprite piece="ink-swash" scale={2} />
              </span>
            </div>
            <figcaption>Brush stroke under the verdict stamp: win, loss, draw</figcaption>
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
