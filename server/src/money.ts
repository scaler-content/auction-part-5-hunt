import { z } from 'zod';

export function usdCents(label: string) {
  return z.string().trim()
    .regex(/^\d+(\.\d{1,2})?$/, `Enter ${label} in USD with up to two decimal places.`)
    .transform((price) => {
      const [dollars, cents = ''] = price.split('.');
      return Number(`${dollars}${cents.padEnd(2, '0')}`);
    })
    .pipe(z.int().max(2_147_483_647, 'The amount cannot exceed $21,474,836.47.'));
}
