import { afterEach, expect, it, vi } from 'vitest';
import { openTabIdentity } from './tabIdentity';

const users = Array.from({ length: 3 }, (_, index) => ({ id: index + 1, displayName: `User ${index + 1}` }));

function storage() {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => values.clear(),
  } satisfies Storage;
}

function lockManager() {
  const queued = new Map<string, Promise<void>>();
  const held = new Set<string>();
  return {
    request<Result>(name: string, optionsOrWork: LockOptions | LockGrantedCallback<Result>, callback?: LockGrantedCallback<Result>) {
      const options = typeof optionsOrWork === 'function' ? {} : optionsOrWork;
      const work = typeof optionsOrWork === 'function' ? optionsOrWork : callback!;
      const task = (queued.get(name) ?? Promise.resolve()).then(async () => {
        options.signal?.throwIfAborted();
        held.add(name);
        try {
          return await work({ name, mode: 'exclusive' });
        } finally {
          held.delete(name);
        }
      });
      queued.set(name, task.then(() => {}, () => {}));
      return task;
    },
    async query() {
      return { held: [...held].map((name) => ({ name })), pending: [] };
    },
  } satisfies LockManager;
}

afterEach(() => vi.restoreAllMocks());

it('gives simultaneous new tabs different users even with identical random draws', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const locks = lockManager();
  const first = new AbortController();
  const second = new AbortController();
  try {
    const [firstTab, secondTab] = await Promise.all([
      openTabIdentity(users, first.signal, storage(), locks),
      openTabIdentity(users, second.signal, storage(), locks),
    ]);
    expect(firstTab.initialUser).toEqual(users[0]);
    expect(secondTab.initialUser).toEqual(users[1]);
  } finally {
    first.abort();
    second.abort();
  }
});

it('preserves a manual switch on reload but reassigns a tab with copied session storage', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const locks = lockManager();
  const original = new AbortController();
  const duplicate = new AbortController();
  const reload = new AbortController();
  const originalStorage = storage();
  try {
    const tab = await openTabIdentity(users, original.signal, originalStorage, locks);
    expect(await tab.select('3')).toEqual(users[2]);
    const copy = storage();
    for (let index = 0; index < originalStorage.length; index++) {
      const key = originalStorage.key(index)!;
      copy.setItem(key, originalStorage.getItem(key)!);
    }
    expect((await openTabIdentity(users, duplicate.signal, copy, locks)).initialUser).toEqual(users[0]);
    original.abort();
    expect((await openTabIdentity(users, reload.signal, originalStorage, locks)).initialUser).toEqual(users[2]);
  } finally {
    original.abort();
    duplicate.abort();
    reload.abort();
  }
});
