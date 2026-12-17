import { type BidState } from '../../auction-bid-state';

export type { BidState } from '../../auction-bid-state';

const retryDelayMs = 1000;
const minuteMs = 60_000;

export async function loadBidState(url: string, pageSignal: AbortSignal) {
  const signal = AbortSignal.any([pageSignal, AbortSignal.timeout(5000)]);
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Could not load bids');
  return await response.json() as BidState;
}

export function watchBidStatus(url: string, callbacks: {
  onState: (state: BidState) => void;
  onCountdown: (estimatedNow: number) => void;
  onCheckingEnd: (checking: boolean) => void;
  onLoadError: () => void;
}) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function tickCountdown(endsAt: number, deadline: number) {
    const remaining = Math.max(0, deadline - performance.now());
    callbacks.onCountdown(endsAt - remaining);
    if (remaining === 0) {
      callbacks.onCheckingEnd(true);
      void loadBids(true);
      return;
    }
    timer = setTimeout(() => tickCountdown(endsAt, deadline), Math.max(1, remaining % minuteMs || minuteMs));
  }

  function scheduleCheck(delay: number) {
    timer = setTimeout(() => {
      callbacks.onCheckingEnd(true);
      void loadBids(true);
    }, delay);
  }

  async function loadBids(confirmingEnd = false) {
    try {
      const startedAt = performance.now();
      const state = await loadBidState(url, controller.signal);
      if (controller.signal.aborted) return;
      callbacks.onState(state);
      if (state.ended) return;

      const endsAt = Date.parse(state.endsAt);
      const deadline = startedAt + endsAt - Date.parse(state.serverNow);
      const remaining = deadline - performance.now();
      callbacks.onCheckingEnd(remaining <= 0);
      if (remaining > 0) tickCountdown(endsAt, deadline);
      else {
        callbacks.onCountdown(endsAt);
        scheduleCheck(retryDelayMs);
      }
    } catch {
      if (controller.signal.aborted) return;
      if (confirmingEnd) scheduleCheck(retryDelayMs);
      else callbacks.onLoadError();
    }
  }

  void loadBids();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
