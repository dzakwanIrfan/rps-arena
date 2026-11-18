import { useRef, useState } from 'react';
import { RPS_WIN_REWARD } from '@rps-arena/shared/rules';
import type { Loadout } from '@rps-arena/shared/skins';
import { MOVES, type Move } from '@rps-arena/shared/types';
import type { SkinOffer } from '../ags/commerce';
import { describeError } from '../ags/errors';
import { CoinIcon, MoveIcon, ScreenIcon } from '../components/pixel-art/icons';
import { skinKind } from '../components/pixel-art/skins';
import { cx } from '../components/ui/cx';
import { Notice } from '../components/ui/Notice';
import { PixelBadge } from '../components/ui/PixelBadge';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { PixelModal } from '../components/ui/PixelModal';
import { valueOf } from '../state/load';
import { player, usePlayer } from '../state/player';
import { emptyText, nameForSku, shortfall, shortfallText, skinName, STORE_FILTERS, visibleOffers, type StoreFilter } from './store';

const MOVE_LABEL: Record<Move, string> = { rock: 'Rock', paper: 'Paper', scissors: 'Scissors' };

// Coins, the loadout (one skin per move, ADR 006), and the skin catalog. Every skin is previewed the way the
// opponent sees it on the result card before any coins move; a purchase ends on "Equip on <move>", not a dead end.
export function StorePanel() {
  const { wallet, inventory } = usePlayer();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState<StoreFilter>('all');
  const [previewSku, setPreviewSku] = useState<string | null>(null);
  const [justBought, setJustBought] = useState(false);
  const catalogRef = useRef<HTMLHeadingElement>(null);
  const balance = valueOf(wallet);
  const inv = valueOf(inventory);
  const state = wallet.kind === 'error' || inventory.kind === 'error' ? 'error' : wallet.kind === 'ready' && inventory.kind === 'ready' ? 'ready' : 'loading';
  const preview = inv?.offers.find((o) => o.sku === previewSku) ?? null;

  async function act(action: string, work: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setActionError(null);
    try {
      await work();
      return true;
    } catch (err) {
      setActionError(describeError(err, action));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const equip = (move: Move, sku: string | null) => act('Equipping the skin', () => player.equip(move, sku));

  function openPreview(sku: string) {
    setActionError(null);
    setJustBought(false);
    setPreviewSku(sku);
  }

  // A loadout slot is a shortcut to that move's skins: filter, then land on the catalog heading.
  function showMove(move: Move) {
    setFilter(move);
    catalogRef.current?.focus();
  }

  return (
    <PixelCard
      titleId="store-title"
      title="Store"
      icon={<ScreenIcon screen="store" />}
      data-store-state={state}
      data-loadout-rock={inv?.loadout.rock ?? ''}
      data-loadout-paper={inv?.loadout.paper ?? ''}
      data-loadout-scissors={inv?.loadout.scissors ?? ''}
    >
      {state === 'loading' ? (
        <p className="status-line" role="status">
          Loading your coins and the store…
        </p>
      ) : null}
      {wallet.kind === 'error' ? <Notice tone="error" live={false}>{wallet.message}</Notice> : null}
      {inventory.kind === 'error' ? <Notice tone="error" live={false}>{inventory.message}</Notice> : null}

      {balance !== null ? (
        <div className="wallet" data-balance={balance}>
          <CoinIcon scale={4} />
          <div>
            <p className="wallet__balance">
              {balance} <span className="wallet__unit">RPSC</span>
            </p>
            <p className="status-line">
              Win a match: +{RPS_WIN_REWARD} RPSC. Only the server credits coins.
            </p>
          </div>
        </div>
      ) : null}

      {inv ? (
        <>
          <LoadoutSlots loadout={inv.loadout} offers={inv.offers} onPick={showMove} />

          {actionError && !preview ? (
            <Notice tone="error" onDismiss={() => setActionError(null)}>
              {actionError}
            </Notice>
          ) : null}

          <section className="catalog" aria-labelledby="catalog-title">
            <h3 id="catalog-title" className="store__title" ref={catalogRef} tabIndex={-1}>
              Skins
            </h3>
            <div className="store-filter" role="group" aria-label="Show skins">
              {STORE_FILTERS.map((f) => (
                <PixelButton key={f.id} pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                  {f.label}
                </PixelButton>
              ))}
            </div>
            <Catalog
              offers={visibleOffers(inv.offers, filter, inv.owned)}
              filter={filter}
              owned={inv.owned}
              loadout={inv.loadout}
              balance={balance ?? 0}
              busy={busy}
              onPreview={openPreview}
              onEquip={(offer, on) => void equip(offer.move, on ? offer.sku : null)}
            />
          </section>
        </>
      ) : null}

      <PixelModal
        open={preview !== null}
        title={preview ? (justBought ? `${skinName(preview)} is yours` : skinName(preview)) : 'Preview'}
        onClose={() => setPreviewSku(null)}
        actions={
          preview && inv ? (
            <PreviewActions
              offer={preview}
              owned={inv.owned.includes(preview.sku)}
              equipped={inv.loadout[preview.move] === preview.sku}
              balance={balance ?? 0}
              busy={busy}
              onClose={() => setPreviewSku(null)}
              onBuy={async () => {
                if (await act('Buying the skin', () => player.buy(preview))) {
                  setJustBought(true);
                  // The Buy button is gone now; keep keyboard focus inside the dialog, on its first action.
                  requestAnimationFrame(() => document.querySelector<HTMLElement>('dialog[open] .px-modal__actions button')?.focus());
                }
              }}
              onEquip={async () => {
                if (await equip(preview.move, preview.sku)) setPreviewSku(null);
              }}
            />
          ) : null
        }
      >
        {preview ? (
          <>
            {preview.description ? <p>{preview.description}</p> : null}
            <SkinPreview offer={preview} />
            {actionError ? <Notice tone="error">{actionError}</Notice> : null}
            <p className="status-line">
              {previewText(preview, inv?.owned.includes(preview.sku) ?? false, balance ?? 0)}
            </p>
          </>
        ) : null}
      </PixelModal>
    </PixelCard>
  );
}

function previewText(offer: SkinOffer, owned: boolean, balance: number): string {
  if (owned) return `Equip it and your ${offer.move} wears it in every match.`;
  const cost = `It costs ${offer.discountedPrice} ${offer.currencyCode}. You have ${balance}.`;
  const missing = shortfall(offer.discountedPrice, balance);
  return missing ? `${cost} ${shortfallText(missing)}` : `${cost} A skin is cosmetic: the referee checks you own it, and it never changes a result.`;
}

function LoadoutSlots({ loadout, offers, onPick }: { loadout: Loadout; offers: SkinOffer[]; onPick: (move: Move) => void }) {
  return (
    <section className="loadout" aria-labelledby="loadout-title">
      <h3 id="loadout-title" className="store__title">
        Your loadout
      </h3>
      <p className="status-line">One skin per move. Your opponent sees it on the result card after the referee decides.</p>
      <ul className="loadout__slots">
        {MOVES.map((move) => {
          const sku = loadout[move];
          const name = sku ? nameForSku(sku, offers) : 'Default';
          return (
            <li key={move}>
              <button type="button" className="loadout__slot px-frame" data-move={move} onClick={() => onPick(move)} aria-label={`${MOVE_LABEL[move]}: ${name}. Show ${move} skins`}>
                <MoveIcon move={move} skin={sku} scale={3} />
                <span className="loadout__move">{MOVE_LABEL[move]}</span>
                <span className="loadout__name">{name}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Catalog(props: {
  offers: SkinOffer[];
  filter: StoreFilter;
  owned: string[];
  loadout: Loadout;
  balance: number;
  busy: boolean;
  onPreview: (sku: string) => void;
  onEquip: (offer: SkinOffer, on: boolean) => void;
}) {
  const { offers, owned, loadout, balance, busy } = props;
  if (offers.length === 0) return <p className="status-line">{emptyText(props.filter)}</p>;
  return (
    <ul className="store-grid">
      {offers.map((offer) => {
        const isOwned = owned.includes(offer.sku);
        const isEquipped = loadout[offer.move] === offer.sku;
        const missing = isOwned ? null : shortfall(offer.discountedPrice, balance);
        const missingId = `missing-${offer.sku}`;
        return (
          <li key={offer.sku} className={cx('skin-card', 'px-frame', isEquipped && 'is-equipped')} data-sku={offer.sku} data-move={offer.move}>
            <div className="skin-card__preview" aria-hidden="true">
              <MoveIcon move={offer.move} skin={offer.sku} scale={3} />
            </div>
            <p className="skin-card__name">{skinName(offer)}</p>
            <p className="skin-card__tags">
              <PixelBadge>{MOVE_LABEL[offer.move]}</PixelBadge>
              <PixelBadge>{skinKind(offer.sku)}</PixelBadge>
            </p>
            {offer.description ? <p className="skin-card__desc">{offer.description}</p> : null}
            <p className="skin-card__price">
              {isOwned ? (
                <PixelBadge tone="win">owned</PixelBadge>
              ) : (
                <PixelBadge tone="coin" icon={<CoinIcon scale={1} />}>
                  {offer.discountedPrice} {offer.currencyCode}
                </PixelBadge>
              )}
              {isEquipped ? <PixelBadge tone="info">equipped</PixelBadge> : null}
            </p>
            {missing ? (
              <p id={missingId} className="status-line skin-card__need">
                {shortfallText(missing)}
              </p>
            ) : null}
            <div className="px-actions skin-card__actions">
              {isOwned ? (
                <>
                  <PixelButton disabled={busy} pressed={isEquipped} onClick={() => props.onEquip(offer, !isEquipped)} aria-label={`Equip ${skinName(offer)}`}>
                    Equip
                  </PixelButton>
                  <PixelButton variant="ghost" onClick={() => props.onPreview(offer.sku)} aria-label={`Preview ${skinName(offer)}`}>
                    Preview
                  </PixelButton>
                </>
              ) : missing ? (
                <PixelButton onClick={() => props.onPreview(offer.sku)} aria-describedby={missingId} aria-label={`Preview ${skinName(offer)}`}>
                  Preview
                </PixelButton>
              ) : (
                <PixelButton disabled={busy} onClick={() => props.onPreview(offer.sku)}>
                  Buy · {offer.discountedPrice} {offer.currencyCode}
                </PixelButton>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// The opponent's view of this skin on the result card: as the winning move, faded as the losing move, and the
// plain move for comparison.
function SkinPreview({ offer }: { offer: SkinOffer }) {
  return (
    <section className="skin-preview" aria-label="How your opponent sees it">
      <p className="skin-preview__title">How your opponent sees it</p>
      <div className="skin-preview__row">
        <figure className="skin-preview__fig skin-preview__fig--win px-frame">
          <MoveIcon move={offer.move} skin={offer.sku} scale={3} />
          <figcaption>When you win</figcaption>
        </figure>
        <figure className="skin-preview__fig px-frame">
          <MoveIcon move={offer.move} skin={offer.sku} lose scale={3} />
          <figcaption>When you lose</figcaption>
        </figure>
        <figure className="skin-preview__fig px-frame">
          <MoveIcon move={offer.move} scale={3} />
          <figcaption>No skin</figcaption>
        </figure>
      </div>
    </section>
  );
}

function PreviewActions(props: {
  offer: SkinOffer;
  owned: boolean;
  equipped: boolean;
  balance: number;
  busy: boolean;
  onClose: () => void;
  onBuy: () => void;
  onEquip: () => void;
}) {
  const { offer, owned, equipped, balance, busy } = props;
  const move = MOVE_LABEL[offer.move];
  if (owned) {
    return (
      <>
        <PixelButton onClick={props.onClose}>{equipped ? 'Close' : 'Not now'}</PixelButton>
        {!equipped ? (
          <PixelButton variant="primary" disabled={busy} onClick={props.onEquip}>
            Equip on {move}
          </PixelButton>
        ) : null}
      </>
    );
  }
  if (shortfall(offer.discountedPrice, balance)) return <PixelButton onClick={props.onClose}>Close</PixelButton>;
  return (
    <>
      <PixelButton onClick={props.onClose}>Keep my coins</PixelButton>
      <PixelButton variant="primary" disabled={busy} onClick={props.onBuy}>
        Buy · {offer.discountedPrice} {offer.currencyCode}
      </PixelButton>
    </>
  );
}
