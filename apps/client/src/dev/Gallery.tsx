import { useState } from 'react';
import { DebugDrawer } from '../components/game/DebugDrawer';
import { Field } from '../components/ui/Field';
import { Notice } from '../components/ui/Notice';
import { PixelBadge } from '../components/ui/PixelBadge';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { PixelModal } from '../components/ui/PixelModal';
import { RowList } from '../components/ui/RowList';
import { ScoreRow } from '../components/ui/ScoreRow';
import { defaultLook, type Look } from '@rps-arena/shared/profile';
import { DuelSeats } from '../panels/DuelSeats';
import { LookEditor } from '../panels/profile/LookEditor';
import { PlayerCard } from '../panels/profile/PlayerCard';
import { VerdictCard } from '../panels/MatchPanel';
import { TableBoard } from '../panels/TableView';
import { VerdictMove } from '../panels/VerdictMove';
import { applyTheme, type Theme } from '../theme';
import { SpriteSheet } from './SpriteSheet';
import { createSequencer, useSequencer } from '../components/game/sequencer';
import { motionDurations, motionMode } from '../lib/motion';
import { beatsBetween, type TableBeat, type TableSnapshot } from '../table/tableBeats';
import { REVEAL_DEMO, TABLE_FIXTURES } from './tableFixtures';

// ADR 010: one local Visual Sequencer for the gallery, so the documented reveal can be played and reviewed.
const demoSnapshot = (view: TableSnapshot['view']): TableSnapshot => ({ view, chips: [view.seats[0]!.chips, view.seats[1]!.chips] });
const demo = createSequencer<TableSnapshot | null, TableBeat>(null);
const playDemo = () => {
  demo.reset(demoSnapshot(REVEAL_DEMO.before));
  demo.push(beatsBetween(REVEAL_DEMO.before, REVEAL_DEMO.after, motionDurations(motionMode())), demoSnapshot(REVEAL_DEMO.after));
};

// Dev-only review page at #__ui (never in the navigation): every primitive and sprite in both themes, for the
// design review and the screenshots that back each Delivery Gate report.
export function Gallery() {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  const [modalOpen, setModalOpen] = useState(false);
  const [pressed, setPressed] = useState(true);
  const [tableStep, setTableStep] = useState('Lock');
  const demoStage = useSequencer(demo);
  const [clash, setClash] = useState(0);
  const [galleryLook, setGalleryLook] = useState<Look>({ icon: 'trophy', bg: 'sage', title: 'Rock Solid' });
  const demoTable = { ...TABLE_FIXTURES.Lock!, view: REVEAL_DEMO.after };
  const switchTheme = (next: Theme) => {
    applyTheme(next, { remember: false });
    setTheme(next);
  };

  return (
    <main className="gallery">
      <h1 className="gallery__title">UI gallery (dev only)</h1>
      <div className="px-actions">
        <PixelButton pressed={theme === 'light'} onClick={() => switchTheme('light')}>
          Parchment
        </PixelButton>
        <PixelButton pressed={theme === 'dark'} onClick={() => switchTheme('dark')}>
          Slate
        </PixelButton>
      </div>

      <SpriteSheet />

      <PixelCard titleId="g-buttons" title="Buttons">
        <div className="px-actions">
          <PixelButton variant="primary">Find a Quick Match</PixelButton>
          <PixelButton>Create a party</PixelButton>
          <PixelButton variant="ghost">Cancel</PixelButton>
          <PixelButton size="lg" variant="primary">
            Sign in with AccelByte
          </PixelButton>
          <PixelButton disabled>Start a Private Duel</PixelButton>
          <PixelButton pressed={pressed} onClick={() => setPressed((p) => !p)}>
            Equip
          </PixelButton>
        </div>
      </PixelCard>

      <PixelCard titleId="g-cards" title="Cards and badges" variant="raised">
        <div className="px-actions">
          <PixelBadge>Idle</PixelBadge>
          <PixelBadge tone="win">You win</PixelBadge>
          <PixelBadge tone="lose">You lose</PixelBadge>
          <PixelBadge tone="draw">Draw</PixelBadge>
          <PixelBadge tone="coin">90 RPSC</PixelBadge>
          <PixelBadge tone="info">2 invites</PixelBadge>
        </div>
        <dl className="score">
          <ScoreRow label="Wins" value="5" />
          <ScoreRow label="User ID" value="1dba9fa312fc4e448733b846b2904af3" />
        </dl>
      </PixelCard>

      <PixelCard titleId="g-forms" title="Field and notices" variant="sunken">
        <Field id="g-friend" label="Friend's user ID" hint="32 hexadecimal characters" error="That is not a user ID. Copy it from your friend's Account screen.">
          <input defaultValue="not-an-id" spellCheck={false} />
        </Field>
        <Notice>Matchmaking canceled.</Notice>
        <Notice tone="error" action={<a href="#store">Open the Store</a>} onDismiss={() => undefined}>
          The referee refused the move: You do not own that skin.
        </Notice>
      </PixelCard>

      {/* The case from a real match: a long opponent name and a skin on one side only must still sit symmetric. */}
      <PixelCard titleId="g-verdict" title="Result card">
        <div className="verdict-card verdict-card--win">
          <p className="verdict">You win</p>
          <div className="verdict__moves">
            <VerdictMove who="You" move="paper" skin={undefined} skinName={null} lose={false} />
            <span className="verdict__vs" aria-hidden="true">
              VS
            </span>
            <VerdictMove who="RPS Tester 1" move="rock" skin="skin-rock-gold" skinName="Gold Rock" lose />
          </div>
          <p className="verdict__earned">+10 RPSC received. Wins 5.</p>
        </div>
      </PixelCard>

      {/* ADR 009: every step of a Liar's Table, drawn from store snapshots; the buttons call a store with no table. */}
      <PixelCard titleId="g-table" title="Liar's Table">
        <div className="px-actions">
          {Object.keys(TABLE_FIXTURES).map((name) => (
            <PixelButton key={name} pressed={tableStep === name} onClick={() => setTableStep(name)}>
              {name}
            </PixelButton>
          ))}
        </div>
        <TableBoard table={TABLE_FIXTURES[tableStep] ?? TABLE_FIXTURES.Lock!} opponentName="RPS Tester 2" />
      </PixelCard>

      {/* ADR 011: the profile card and the look editor, from fixtures (Save look calls a store with no player). */}
      <PlayerCard
        userId="58c306363feb4df7addf10fb807bbc12"
        displayName="RPS Tester 3"
        identity={{
          kind: 'ready',
          value: {
            gameUserId: '58c306363feb4df7addf10fb807bbc12',
            gameNamespace: 'gallery',
            publisher: null,
            kind: 'full',
            email: 'rps.tester3@example.com',
            linked: [],
            displayName: 'RPS Tester 3',
            uniqueDisplayName: 'rpstester33f4269',
            country: 'ID',
            dateOfBirth: '2000-01-01',
            emailVerified: true,
          },
        }}
        profile={{
          kind: 'ready',
          value: { created: false, language: 'en', timeZone: 'Asia/Jakarta', publicId: 'DKBC11RU', look: galleryLook, lookChosen: true, settings: null, customAttributes: {} },
        }}
        look={galleryLook}
      />
      <LookEditor userId="gallery" saved={defaultLook('gallery')} draft={galleryLook} onDraft={setGalleryLook} />

      {/* UI overhaul F6: the classic duel on the kit, and its clash (replay remounts the card). */}
      <PixelCard titleId="g-duel" title="Classic duel">
        <DuelSeats opponentName="RPS Tester 2" opponent="present" myMove={null} mySkin={null} opponentMoved={false} connecting={false} />
        <DuelSeats opponentName="RPS Tester 2" opponent="present" myMove="scissors" mySkin="skin-scissors-garden" opponentMoved={false} connecting={false} />
        <DuelSeats opponentName="RPS Tester 2" opponent="present" myMove={null} mySkin={null} opponentMoved={false} connecting />
        <div className="px-actions">
          <PixelButton onClick={() => setClash((n) => n + 1)}>Replay the clash</PixelButton>
        </div>
        <VerdictCard
          key={clash}
          me="me"
          result={{ sessionId: 'gallery', round: 1, moves: { me: 'scissors', them: 'paper' }, winnerUserId: 'me', skins: { me: 'skin-scissors-garden' }, resolvedAt: '2026-11-27T00:00:00.000Z' }}
        />
      </PixelCard>

      <PixelCard titleId="g-reveal" title="Reveal choreography">
        <div className="px-actions">
          <PixelButton onClick={playDemo}>Play the reveal</PixelButton>
        </div>
        <TableBoard table={demoTable} stage={demoStage.displayed ? demoStage : undefined} onSkip={() => demo.skip()} opponentName="RPS Tester 2" />
      </PixelCard>

      {/* ADR 010: the gameplay Debug Drawer, open, with the kind of rows the Arena puts in it. */}
      <PixelCard titleId="g-debug" title="Debug drawer">
        <DebugDrawer open onClose={() => undefined}>
          <dl className="score">
            <ScoreRow label="Match phase" value="in_session" />
            <ScoreRow label="Referee" value="table" />
            <ScoreRow label="Session ID" value="c65d4936654842999a349ab8a5f92411" />
            <ScoreRow label="Table error code" value="unavailable" />
          </dl>
          <p className="debug-drawer__raw">Reading the table failed with HTTP 503 (the table answered HTTP 503).</p>
          <pre className="debug-drawer__json">{JSON.stringify(TABLE_FIXTURES.Lock?.view ?? null, null, 2)}</pre>
        </DebugDrawer>
      </PixelCard>

      <PixelCard titleId="g-list" title="Rows">
        <RowList
          title="Friends"
          empty="No friends yet."
          rows={[
            { key: 'a', name: 'RPS Tester 2', meta: 'Online, in menu', actions: <PixelButton>Challenge</PixelButton> },
            { key: 'b', name: 'RPS Tester 3', meta: 'Offline', current: true },
          ]}
        />
        <RowList title="Requests" empty="No pending requests." rows={[]} />
        <div className="px-actions">
          <PixelButton onClick={() => setModalOpen(true)}>Open the modal</PixelButton>
        </div>
      </PixelCard>

      <PixelModal
        open={modalOpen}
        title="Buy the skin?"
        onClose={() => setModalOpen(false)}
        actions={
          <>
            <PixelButton onClick={() => setModalOpen(false)}>Keep my coins</PixelButton>
            <PixelButton variant="primary" onClick={() => setModalOpen(false)}>
              Buy · 50 RPSC
            </PixelButton>
          </>
        }
      >
        <p>Gold rock costs 50 RPSC. You have 90 RPSC.</p>
      </PixelModal>
    </main>
  );
}
