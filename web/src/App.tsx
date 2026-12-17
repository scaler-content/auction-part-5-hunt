import { useEffect, useState } from 'react';

import { type AuctionItem, type User } from './catalog';
import { BidPanel } from './components/BidPanel';
import { ProductArt } from './components/ProductArt';
import { ProductCard } from './components/ProductCard';
import { PublishAuction } from './components/PublishAuction';
import { SiteHeader } from './components/SiteHeader';
import { openTabIdentity } from './tabIdentity';

async function load<Value>(path: string, signal: AbortSignal): Promise<Value> {
  const response = await fetch(`/api/${path}`, { signal });
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response.json();
}

function HomePage({ items }: { items: AuctionItem[] }) {
  return <main><section className="hero container"><div><p className="eyebrow">Compute deserves a second life</p><h1>Serious hardware.<br />Less serious prices.</h1><p>Bid on tested server equipment from data centers and operators across the country.</p><a className="hero-action" href="/search">Browse all auctions <span>→</span></a></div><div className="hero-rack" aria-hidden="true"><span className="rack-light one" /><span className="rack-light two" /><span className="rack-light three" /><div className="rack-unit"><b>GPU–08</b><i /><i /><i /><i /></div><div className="rack-unit"><b>CORE–96</b><i /><i /><i /><i /></div><div className="rack-unit"><b>MEM–1.5T</b><i /><i /><i /><i /></div></div></section><section className="catalog-section container"><div className="section-heading"><div><p className="eyebrow">Featured auctions</p><h2>Equipment worth watching</h2></div><a href="/search">View all auctions <span>→</span></a></div><div className="product-grid">{items.map((item) => <ProductCard key={item.slug} item={item} />)}</div></section></main>;
}

function SearchPage({ items, query, category }: { items: AuctionItem[]; query: string; category: string }) {
  const [sort, setSort] = useState('ending');
  const normalized = query.toLowerCase();
  const results = items.filter((item) => (!category || item.category === category) &&
    `${item.title} ${item.category} ${item.kicker}`.toLowerCase().includes(normalized));
  if (sort === 'price') results.sort((first, second) => first.openingPriceCents - second.openingPriceCents);

  return <main className="search-page container">
    <div className="breadcrumbs"><a href="/">Home</a><span>/</span><span>Search</span></div>
    <div className="search-heading"><div><p className="eyebrow">Catalog</p><h1>{query ? `Results for “${query}”` : category || 'All auctions'}</h1><p>{results.length} {results.length === 1 ? 'auction' : 'auctions'}</p></div>
      <select aria-label="Sort auctions" value={sort} onChange={(event) => setSort(event.target.value)}><option value="ending">Scheduled end</option><option value="price">Price: low to high</option></select>
    </div>
    {results.length ? <div className="product-grid search-results">{results.map((item) => <ProductCard key={item.slug} item={item} />)}</div> : <div className="empty-state"><h2>No equipment found</h2><p>Try a broader term, like “GPU” or “memory.”</p><a href="/search">View all auctions</a></div>}
  </main>;
}

function ItemPage({ item, activeUser }: { item: AuctionItem; activeUser: User | null }) {
  return <main className="item-page container">
    <div className="breadcrumbs"><a href="/">Home</a><span>/</span><a href={`/search?category=${encodeURIComponent(item.category)}`}>{item.category}</a><span>/</span><span>{item.title}</span></div>
    <div className="item-layout">
      <div className="item-gallery"><ProductArt kind={item.art} label={`Illustration of ${item.title}`} /></div>
      <section className="item-summary">
        <p className="product-category">{item.category} · {item.condition}</p><h1>{item.title}</h1><p className="item-kicker">{item.kicker}</p>
        <BidPanel item={item} activeUser={activeUser} />
        <div className="seller-card"><span className="seller-avatar" aria-hidden="true">{item.seller.charAt(0)}</span><div><small>Listed by</small><strong>{item.seller}</strong>{item.location && <span>{item.location}</span>}</div></div>
      </section>
    </div>
    <div className="item-details-grid"><section><p className="eyebrow">About this item</p><h2>The details</h2><p>{item.description}</p></section>
      {item.specs.length > 0 && <section className="spec-list"><p className="eyebrow">Specifications</p>{item.specs.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</section>}
    </div>
  </main>;
}

export function App() {
  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);
  const query = params.get('q') ?? '';
  const category = params.get('category') ?? '';
  const slug = path.startsWith('/items/') ? path.slice('/items/'.length) : null;
  const [items, setItems] = useState<AuctionItem[] | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [usersError, setUsersError] = useState(false);
  const [activeUser, setActiveUser] = useState<User | null>(null);
  const [identity, setIdentity] = useState<Awaited<ReturnType<typeof openTabIdentity>> | null>(null);
  const item = items?.find((candidate) => candidate.slug === slug);

  useEffect(() => {
    const controller = new AbortController();
    void load<AuctionItem[]>('auctions', controller.signal).then(setItems).catch(() => {
      if (!controller.signal.aborted) setCatalogError(true);
    });
    void load<User[]>('users', controller.signal).then(async (loadedUsers) => {
      const tab = await openTabIdentity(loadedUsers, controller.signal);
      if (controller.signal.aborted) return;
      setUsers(loadedUsers);
      setActiveUser(tab.initialUser);
      setIdentity(tab);
    }).catch(() => {
      if (!controller.signal.aborted) setUsersError(true);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    document.title = item ? `${item.title} · Auction House` : 'Auction House';
  }, [item]);

  function chooseUser(id: string) {
    void identity?.select(id).then((user) => {
      if (user) setActiveUser(user);
    }).catch(() => setUsersError(true));
  }

  let page;
  if (path === '/sell') page = <PublishAuction activeUser={activeUser} />;
  else if (catalogError) page = <main className="container empty-state"><h1>Could not load auctions</h1><p>Refresh this page to try again.</p></main>;
  else if (!items) page = <main className="container empty-state" role="status">Loading auctions…</main>;
  else if (path === '/search') page = <SearchPage items={items} query={query} category={category} />;
  else if (slug !== null) page = item ? <ItemPage item={item} activeUser={activeUser} /> : <main className="container empty-state"><h1>Auction not found</h1><a href="/search">View all auctions</a></main>;
  else page = <HomePage items={items} />;

  return <div className="app-shell">
    <SiteHeader query={query} category={category} users={users} activeUser={activeUser} onUserChange={chooseUser} />
    {usersError && <p className="container" role="status">Could not set the tab’s user. You can still browse the catalog.</p>}
    {page}<footer><div className="container"><span>Auction House</span></div></footer>
  </div>;
}
