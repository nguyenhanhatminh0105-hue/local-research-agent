export const item = (o = {}) => ({
  name: 'LG 27GR75Q', condition: 'New', site: 'Best Buy', location: 'Saskatoon pickup', url: 'https://www.bestbuy.ca/en-ca/product/123',
  price: 329.99, currency: 'CAD', total: 366.29, totalBreakdown: '$329.99 + 11% tax',
  priceCheck: { rating: 'usual', note: 'Lowest $279 on Black Friday' }, ifItBreaks: '1-year warranty, 30-day return',
  scamCheck: { status: 'n/a', note: '' }, reviews: '4.6 stars (2,100)', nearMiss: null, ...o,
});
export const report = (o = {}) => ({
  verdict: { decision: 'buy', item: 1, reason: 'Good price today', until: null },
  requirements: ['27 inch', '1440p'], preferencesApplied: [],
  places: [{ site: 'Best Buy', result: 'found', count: 2, note: '' }],
  items: [item()],
  rejected: [{ name: 'Samsung G5', site: 'Kijiji', url: 'https://www.kijiji.ca/v-monitor/1', total: 200, reason: 'VA panel' }],
  notes: [], ...o,
});
