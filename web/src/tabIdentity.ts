import { type User } from './catalog';

const userKey = 'auction-house.active-user';
const tabKey = 'auction-house.tab-id';
const lockPrefix = `${tabKey}:`;

export async function openTabIdentity(users: User[], signal: AbortSignal, storage = sessionStorage, locks = navigator.locks) {
  let tabId = storage.getItem(tabKey);
  let release: (() => void) | undefined;
  signal.addEventListener('abort', () => release?.(), { once: true });

  async function claim(user: User) {
    if (locks) {
      await new Promise<void>((ready, reject) => {
        void locks.request(`${lockPrefix}${tabId}:${user.id}`, { signal }, () => {
          const previous = release;
          return new Promise<void>((done) => {
            release = done;
            previous?.();
            if (signal.aborted) done();
            ready();
          });
        }).catch(reject);
      });
    }
    signal.throwIfAborted();
    storage.setItem(userKey, String(user.id));
    return user;
  }

  async function coordinate<Result>(work: () => Promise<Result>): Promise<Result> {
    return locks ? await locks.request(tabKey, { signal }, work) : work();
  }

  const initialUser = await coordinate(async () => {
    signal.throwIfAborted();
    const held = (await locks?.query())?.held ?? [];
    const copied = tabId && held.some(({ name }) => name?.startsWith(`${lockPrefix}${tabId}:`));
    const saved = !copied && users.find((user) => String(user.id) === storage.getItem(userKey));
    if (locks && (!tabId || copied)) {
      tabId = crypto.randomUUID();
      storage.setItem(tabKey, tabId);
    }

    const busy = new Set(held.filter(({ name }) => name?.startsWith(lockPrefix)).map(({ name }) => name?.split(':').at(-1)));
    const free = users.filter((user) => !busy.has(String(user.id)));
    const choices = free.length ? free : users;
    const user = saved || choices[Math.floor(Math.random() * choices.length)];
    return user ? claim(user) : null;
  });

  return {
    initialUser,
    select(id: string) {
      const user = users.find((candidate) => String(candidate.id) === id);
      if (!user) return Promise.resolve(null);
      return coordinate(() => String(user.id) === storage.getItem(userKey) ? Promise.resolve(user) : claim(user));
    },
  };
}
