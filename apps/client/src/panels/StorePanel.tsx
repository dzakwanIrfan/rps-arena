import { useCallback, useEffect, useState } from 'react';
import { buySkin, coinBalance, ownedSkus, rememberEquippedSkin, skinOffer, type SkinOffer } from '../ags/commerce';
import { describeError } from '../ags/errors';
import { loadSettings, saveSettings } from '../ags/progression';
import { useAuth } from '../useAuth';
import { useMatch } from '../useMatch';
import { ScoreRow } from '../components/ui/ScoreRow';

interface StoreView {
  balance: number;
  offer: SkinOffer | null;
  owned: string[];
  equipped: string | null;
}

type Load = { kind: 'loading' } | { kind: 'ready'; value: StoreView } | { kind: 'error'; message: string };

export function StorePanel() {
  const auth = useAuth();
  const { match } = useMatch();
  const userId = auth.kind === 'signed-in' ? auth.session.userId : null;
  const resolvedSession = match.phase === 'resolved' ? match.sessionId : null;
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      const [balance, offer, owned, settings] = await Promise.all([coinBalance(), skinOffer(), ownedSkus(userId), loadSettings(userId)]);
      rememberEquippedSkin(settings.equippedSkin);
      setLoad({ kind: 'ready', value: { balance, offer, owned, equipped: settings.equippedSkin } });
    } catch (err) {
      setLoad({ kind: 'error', message: describeError(err, 'Loading the store') });
    }
  }, [userId]);

  // Reload after each match: a win credits coins a moment later.
  useEffect(() => {
    const timer = setTimeout(() => void refresh(), resolvedSession ? 3_000 : 0);
    return () => clearTimeout(timer);
  }, [refresh, resolvedSession]);

  async function act(action: string, work: () => Promise<void>) {
    setBusy(true);
    setActionError(null);
    try {
      await work();
      await refresh();
    } catch (err) {
      setActionError(describeError(err, action));
    } finally {
      setBusy(false);
    }
  }

  if (!userId) {
    return (
      <section className="panel" aria-labelledby="store-title">
        <h2 id="store-title">Store</h2>
        <p className="status-line">Sign in to see your coins and skins.</p>
      </section>
    );
  }

  return (
    <section className="panel" aria-labelledby="store-title" data-store-state={load.kind}>
      <h2 id="store-title">Store</h2>
      {load.kind === 'loading' ? (
        <p className="status-line" role="status">
          Loading your wallet and the store…
        </p>
      ) : null}
      {load.kind === 'error' ? (
        <p className="error" role="alert">
          {load.message} The coins and the skin come from the Phase 6 Admin Portal setup.
        </p>
      ) : null}
      {load.kind === 'ready' ? (
        <>
          <dl className="score">
            <ScoreRow label="Coins (RPSC)" value={String(load.value.balance)} />
            <ScoreRow label="Equipped skin" value={load.value.equipped ?? 'none'} />
          </dl>
          {actionError ? (
            <p className="error" role="alert">
              {actionError}
            </p>
          ) : null}
          <h3>Skins</h3>
          {!load.value.offer ? (
            <p className="status-line">No skin is on sale yet. It appears once the store with skin-rock-gold is published.</p>
          ) : (
            <SkinRow
              offer={load.value.offer}
              owned={load.value.owned.includes(load.value.offer.sku)}
              equipped={load.value.equipped === load.value.offer.sku}
              affordable={load.value.balance >= load.value.offer.discountedPrice}
              busy={busy}
              onBuy={(offer) => void act('Buying the skin', () => buySkin(userId, offer))}
              onEquip={(sku) => void act('Equipping the skin', () => saveSettings(userId, { equippedSkin: sku }))}
            />
          )}
        </>
      ) : null}
    </section>
  );
}

function SkinRow(props: {
  offer: SkinOffer;
  owned: boolean;
  equipped: boolean;
  affordable: boolean;
  busy: boolean;
  onBuy: (offer: SkinOffer) => void;
  onEquip: (sku: string | null) => void;
}) {
  const { offer, owned, equipped, affordable, busy } = props;
  return (
    <ul className="people">
      <li data-sku={offer.sku}>
        <span className="person-name">{offer.name}</span>
        <span className="row-actions">
          <span className="presence">{owned ? 'owned' : `${offer.discountedPrice} ${offer.currencyCode}`}</span>
          {!owned ? (
            <button type="button" className="btn" disabled={busy || !affordable} onClick={() => props.onBuy(offer)}>
              {affordable ? 'Buy' : 'Not enough coins'}
            </button>
          ) : (
            <button type="button" className="btn" disabled={busy} aria-pressed={equipped} onClick={() => props.onEquip(equipped ? null : offer.sku)}>
              {equipped ? 'Equipped' : 'Equip'}
            </button>
          )}
        </span>
      </li>
    </ul>
  );
}
