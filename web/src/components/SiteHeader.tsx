import { type FormEvent } from 'react';
import { auctionCategories } from '../../../auction-options';
import { type User } from '../catalog';

type HeaderProps = {
  query: string;
  category: string;
  users: User[];
  activeUser: User | null;
  onUserChange: (id: string) => void;
};

export function SiteHeader({ query, category, users, activeUser, onUserChange }: HeaderProps) {
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    const term = String(values.get('q') ?? '').trim();
    const selectedCategory = String(values.get('category') ?? '');
    if (term) params.set('q', term);
    if (selectedCategory) params.set('category', selectedCategory);
    window.location.assign(`/search${params.size ? `?${params.toString()}` : ''}`);
  }

  return <header className="site-header">
    <div className="container header-main">
      <a className="brand" href="/" aria-label="Auction House home"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span><span>Auction House</span></a>
      <form className="search-form" role="search" onSubmit={search}>
        <span className="search-icon" aria-hidden="true">⌕</span>
        <input name="q" aria-label="Search auctions" defaultValue={query} placeholder="Search GPUs, memory, chassis, CPUs…" />
        <select name="category" aria-label="Search category" defaultValue={category}><option value="">All equipment</option>{auctionCategories.map((name) => <option key={name}>{name}</option>)}</select>
        <button type="submit">Search</button>
      </form>
      <div className="user-switcher">
        <span>Browsing as <strong>{activeUser?.displayName ?? '—'}</strong></span>
        <select aria-label="Switch user" value={activeUser?.id ?? ''} disabled={!activeUser} onChange={(event) => onUserChange(event.target.value)}>
          {!activeUser && <option value="">Switch user</option>}
          {users.map((user) => <option key={user.id} value={user.id}>{user.displayName}</option>)}
        </select>
      </div>
    </div>
    <nav className="container category-nav" aria-label="Equipment categories">
      <a className="post-auction-link" href="/sell">Post auction</a>
      <a href="/search">Featured</a>
      {auctionCategories.map((name) => <a key={name} href={`/search?category=${encodeURIComponent(name)}`}>{name}</a>)}
    </nav>
  </header>;
}
