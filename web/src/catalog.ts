export type ProductArtKind = 'gpu' | 'cpu' | 'memory' | 'chassis' | 'switch' | 'cooling';

export type AuctionItem = {
  slug: string;
  title: string;
  kicker: string;
  category: string;
  art: ProductArtKind;
  openingPriceCents: number;
  endsAt: string;
  seller: string;
  location: string;
  condition: string;
  description: string;
  specs: Array<[string, string]>;
};

export type User = { id: number; displayName: string };

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function formatCurrency(cents: number): string {
  return dollars.format(cents / 100);
}

export function formatScheduledEnd(endsAt: string, now = Date.now()): string {
  const minutes = Math.ceil((Date.parse(endsAt) - now) / 60_000);
  if (minutes <= 0) return 'Scheduled end passed';
  if (minutes < 60) return `${minutes}m left`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m left`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h left`;
}
