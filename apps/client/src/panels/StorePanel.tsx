import { useState } from 'react';
import { RPS_WIN_REWARD } from '@rps-arena/shared/rules';
import type { SkinOffer } from '../ags/commerce';
import { describeError } from '../ags/errors';
import { CoinIcon, MoveIcon, ScreenIcon } from '../components/pixel-art/icons';
import { Notice } from '../components/ui/Notice';
import { PixelBadge } from '../components/ui/PixelBadge';
import { PixelButton } from '../components/ui/PixelButton';
import { PixelCard } from '../components/ui/PixelCard';
import { PixelModal } from '../components/ui/PixelModal';
import { ScoreRow } from '../components/ui/ScoreRow';
import { valueOf } from '../state/load';
import { player, usePlayer } from '../state/player';

// Coins and the one skin. It says how coins are earned and how many are missing (UX-27), confirms a purchase, and
// draws the skin, which now also shows in the Arena. Equip is a toggle with one label (UX-28).
export function StorePanel() {
  const { wallet, inventory } = usePlayer();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<SkinOffer | null>(null);
  const balance = valueOf(wallet);
  const inv = valueOf(inventory);
  const state = wallet.kind === 'error' || inventory.kind === 'error' ? 'error' : wallet.kind === 'ready' && inventory.kind === 'ready' ? 'ready' : 'loading';

  async function act(action: string, work: () => Promise<void>) {
    setBusy(true);
    setActionError(null);
    try {
      await work();
    } catch (err) {
      setActionError(describeError(err, action));
    } finally {
      setBusy(false);
    }
  }

  const equippedName = inv?.equipped ? (inv.offer?.sku === inv.equipped ? inv.offer.name : inv.equipped) : 'none';

  return (
    <PixelCard titleId="store-title" title="Store" icon={<ScreenIcon screen="store" />} data-store-state={state} data-equipped-sku={inv?.equipped ?? ''}>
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
          <dl className="score">
            <ScoreRow label="Equipped skin" value={equippedName} />
          </dl>
          {actionError ? (
            <Notice tone="error" onDismiss={() => setActionError(null)}>
              {actionError}
            </Notice>
          ) : null}
          {!inv.offer ? (
            <p className="status-line">No skin is on sale yet. It appears once the store with skin-rock-gold is published.</p>
          ) : (
            <SkinItem
              offer={inv.offer}
              owned={inv.owned.includes(inv.offer.sku)}
              equipped={inv.equipped === inv.offer.sku}
              balance={balance ?? 0}
              busy={busy}
              onBuy={() => setConfirming(inv.offer)}
              onEquip={(sku) => void act('Equipping the skin', () => player.equip(sku))}
            />
          )}
        </>
      ) : null}

      <PixelModal
        open={confirming !== null}
        title={confirming ? `Buy ${confirming.name}?` : 'Buy'}
        onClose={() => setConfirming(null)}
        actions={
          confirming ? (
            <>
              <PixelButton onClick={() => setConfirming(null)}>Keep my coins</PixelButton>
              <PixelButton
                variant="primary"
                disabled={busy}
                onClick={() => {
                  const offer = confirming;
                  setConfirming(null);
                  void act('Buying the skin', () => player.buy(offer));
                }}
              >
                Buy · {confirming.discountedPrice} {confirming.currencyCode}
              </PixelButton>
            </>
          ) : null
        }
      >
        {confirming ? (
          <p>
            It costs {confirming.discountedPrice} {confirming.currencyCode}. You have {balance ?? 0}. A skin is cosmetic: the referee checks you own it, and it never changes a result.
          </p>
        ) : null}
      </PixelModal>
    </PixelCard>
  );
}

function SkinItem(props: { offer: SkinOffer; owned: boolean; equipped: boolean; balance: number; busy: boolean; onBuy: () => void; onEquip: (sku: string | null) => void }) {
  const { offer, owned, equipped, balance, busy } = props;
  const missing = offer.discountedPrice - balance;
  const winsNeeded = Math.ceil(missing / RPS_WIN_REWARD);
  return (
    <div className="item px-frame" data-sku={offer.sku}>
      <div className="item__preview" aria-hidden="true">
        <MoveIcon move="rock" skin={offer.sku} scale={4} />
      </div>
      <div className="item__body">
        <p className="item__name">{offer.name}</p>
        <p className="status-line">Repaints your rock in gold, in the Arena and on the result card.</p>
        <p className="item__price">
          {owned ? (
            <PixelBadge tone="win">owned</PixelBadge>
          ) : (
            <PixelBadge tone="coin" icon={<CoinIcon scale={1} />}>
              {offer.discountedPrice} {offer.currencyCode}
            </PixelBadge>
          )}
          {equipped ? <PixelBadge tone="info">equipped</PixelBadge> : null}
        </p>
        <div className="px-actions">
          {!owned ? (
            <PixelButton variant="primary" disabled={busy || missing > 0} aria-describedby={missing > 0 ? 'skin-missing' : undefined} onClick={props.onBuy}>
              Buy · {offer.discountedPrice} {offer.currencyCode}
            </PixelButton>
          ) : (
            <PixelButton disabled={busy} pressed={equipped} onClick={() => props.onEquip(equipped ? null : offer.sku)}>
              Equip
            </PixelButton>
          )}
        </div>
        {!owned && missing > 0 ? (
          <p id="skin-missing" className="status-line">
            Need {missing} more RPSC: about {winsNeeded} {winsNeeded === 1 ? 'win' : 'wins'}.
          </p>
        ) : null}
      </div>
    </div>
  );
}
