import { useEffect, useState, type FormEvent } from 'react';
import { type BidState, watchBidStatus } from '../bid-status';
import { watchBidUpdates } from '../bid-updates';
import { type AuctionItem, type User, formatCurrency, formatScheduledEnd } from '../catalog';

type BidRejection = { error?: string; code?: string; state?: BidState };

const bidTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });
const submitError = 'Could not place the bid. Try again.';

function mergeBidState(previous: BidState | null, next: BidState): BidState {
  if (!previous) return next;
  const latest = next.bidCount >= previous.bidCount ? next : previous;
  return { ...latest, ended: previous.ended || next.ended };
}

export function BidPanel({ item, activeUser }: { item: AuctionItem; activeUser: User | null }) {
  const url = `/api/auctions/${encodeURIComponent(item.slug)}/bids`;
  const [state, setState] = useState<BidState | null>(null);
  const [estimatedNow, setEstimatedNow] = useState<number | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [amount, setAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkingEnd, setCheckingEnd] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    const applyState = (next: BidState) => setState((previous) => mergeBidState(previous, next));
    const stopStatus = watchBidStatus(url, {
      onState: applyState,
      onCountdown: setEstimatedNow,
      onCheckingEnd: setCheckingEnd,
      onLoadError: () => setLoadError(true),
    });
    const stopUpdates = watchBidUpdates(item.slug, url, applyState);
    return () => {
      stopUpdates();
      stopStatus();
    };
  }, [item.slug, url]);

  async function placeBid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeUser || !state || state.ended || submitting || checkingEnd) return;
    setSubmitting(true);
    setError('');
    setSuccess(false);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bidderId: activeUser.id, amount }),
      });
      if (!response.ok) {
        const result = response.status === 400 ? await response.json() as BidRejection : null;
        if ((result?.code === 'BID_TOO_LOW' || result?.code === 'AUCTION_ENDED') && result.state) {
          const next = result.state;
          setState((previous) => mergeBidState(previous, next));
        }
        setError(typeof result?.error === 'string' ? result.error : submitError);
        return;
      }
      const next = await response.json() as BidState;
      setState((previous) => mergeBidState(previous, next));
      setAmount('');
      setSuccess(true);
    } catch {
      setError(submitError);
    } finally {
      setSubmitting(false);
    }
  }

  const hasBids = state !== null && state.bidCount > 0;
  let endLabel = '—';
  if (state?.ended) endLabel = 'Auction ended';
  else if (state && estimatedNow !== null) {
    endLabel = estimatedNow >= Date.parse(state.endsAt) ? '0m left' : formatScheduledEnd(state.endsAt, estimatedNow);
  }
  return <>
    <div className="auction-panel">
      <div className="current-price">
        <span>{hasBids ? 'Current bid' : 'Opening price'}</span>
        <strong>{formatCurrency(state?.currentPriceCents ?? item.openingPriceCents)}</strong>{' '}
        {state && <small>{hasBids ? `${state.bidCount} ${state.bidCount === 1 ? 'bid' : 'bids'}` : 'No bids yet'}</small>}
      </div>
      <div className="ending"><span>Scheduled end</span><strong role="status">{endLabel}</strong></div>
      {state?.leadingBidder && <div className="bidder"><span>Leading bidder</span><strong>{state.leadingBidder}</strong></div>}
      {!state && <p className="bid-status" role="status">{loadError ? 'Could not load bids. Refresh to try again.' : 'Loading bids…'}</p>}
      {state && !state.ended && <form className="bid-form" onSubmit={placeBid} aria-busy={submitting}>
        <label htmlFor="bid-amount">Your bid (USD)</label>
        <div><span aria-hidden="true">$</span><input id="bid-amount" inputMode="decimal" required value={amount} onChange={(event) => setAmount(event.target.value)} disabled={submitting || checkingEnd} aria-describedby="minimum-bid" />
          <button type="submit" disabled={!activeUser || submitting || checkingEnd}>{submitting ? 'Placing bid…' : 'Place bid'}</button></div>
        <p id="minimum-bid">Minimum bid: <strong>{formatCurrency(state.minimumBidCents)}</strong></p>
        {!activeUser && <p>Choose a user before bidding.</p>}
        {error && <p className="bid-error" role="alert">{error}</p>}
        {success && <p role="status">Bid placed.</p>}
      </form>}
    </div>
    {state && <section className="bid-history" aria-labelledby="bid-history-title">
      <h2 id="bid-history-title">Bid history</h2>
      {state.recentBids.length === 0 ? <p>No accepted bids yet.</p> : <>
        {state.bidCount > state.recentBids.length && <p>Showing the {state.recentBids.length} most recent of {state.bidCount} bids.</p>}
        <ol>{state.recentBids.map((bid) => <li key={bid.id}>
          <div><strong>{bid.bidder}</strong><time dateTime={bid.createdAt}>{bidTime.format(new Date(bid.createdAt))}</time></div>
          <strong>{formatCurrency(bid.amountCents)}</strong>
        </li>)}</ol>
      </>}
    </section>}
  </>;
}
