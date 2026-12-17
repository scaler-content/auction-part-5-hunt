import { useState, type FormEvent } from 'react';
import { auctionCategories, auctionDurations } from '../../../auction-options';
import { type User } from '../catalog';

const publishError = 'Could not publish the auction. Try again.';

export function PublishAuction({ activeUser }: { activeUser: User | null }) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeUser || submitting) return;

    const values = new FormData(event.currentTarget);
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/auctions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sellerId: activeUser.id,
          title: values.get('title'),
          description: values.get('description'),
          category: values.get('category'),
          condition: values.get('condition'),
          openingPrice: values.get('openingPrice'),
          durationHours: Number(values.get('durationHours')),
        }),
      });
      if (!response.ok) {
        const result = response.status === 400 ? await response.json() : null;
        setError(typeof result?.error === 'string' ? result.error : publishError);
      } else {
        const { slug } = await response.json() as { slug: string };
        window.location.replace(`/items/${encodeURIComponent(slug)}`);
        return;
      }
    } catch {
      setError(publishError);
    }
    setSubmitting(false);
  }

  return <main className="container publish-page">
    <div className="breadcrumbs"><a href="/">Home</a><span>/</span><span>Post auction</span></div>
    <p className="eyebrow">Sell equipment</p>
    <h1>Post an auction</h1>
    <p>{activeUser ? <>Listing as <strong>{activeUser.displayName}</strong></> : 'An active user is required to publish.'}</p>
    <form className="publish-form" onSubmit={publish} aria-busy={submitting}>
      <fieldset disabled={submitting}>
        <label>Title<input name="title" required maxLength={120} /></label>
        <div className="publish-field">
          <label htmlFor="publish-category">Category</label>
          <select id="publish-category" name="category" required defaultValue=""><option value="" disabled>Choose a category</option>{auctionCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select>
        </div>
        <label>Condition<input name="condition" required maxLength={120} placeholder="e.g. Used · Fully tested" /></label>
        <label>Description<textarea name="description" required rows={5} maxLength={4000} /></label>
        <div className="publish-fields-row">
          <label>Opening price (USD)<input name="openingPrice" inputMode="decimal" placeholder="0.00" required /></label>
          <div className="publish-field">
            <label htmlFor="publish-duration">Duration</label>
            <select id="publish-duration" name="durationHours" required defaultValue="24">{auctionDurations.map(({ hours, label }) => <option key={hours} value={hours}>{label}</option>)}</select>
          </div>
        </div>
      </fieldset>
      {error && <p className="publish-error" role="alert">{error}</p>}
      <button type="submit" disabled={!activeUser || submitting}>{submitting ? 'Publishing…' : 'Publish auction'}</button>
    </form>
  </main>;
}
