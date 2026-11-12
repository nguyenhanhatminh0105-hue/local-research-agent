import { diffReports } from '../../extension/src/report/diff.js';
import { item, report } from './fixtures.js';

const A = (total) => item({ name: 'A', url: 'https://www.bestbuy.ca/a', total });
const B = item({ name: 'B', url: 'https://www.kijiji.ca/b', total: 180 });
const C = item({ name: 'C', url: 'https://www.kijiji.ca/c?utm_source=share', total: 150 });

test('new, changed and gone listings', () => {
  const d = diffReports(report({ items: [A(329), B] }), report({ items: [A(299), C] }));
  expect(d.newItems.map((i) => i.name)).toEqual(['C']);
  expect(d.priceChanges).toEqual([{ name: 'A', url: 'https://www.bestbuy.ca/a', was: 329, now: 299 }]);
  expect(d.gone.map((i) => i.name)).toEqual(['B']);
  expect(d.any).toBe(true);
});

test('identical reports have no changes, even with different tracking params', () => {
  const again = item({ name: 'C', url: 'https://www.kijiji.ca/c', total: 150 });
  const d = diffReports(report({ items: [C] }), report({ items: [again] }));
  expect(d).toEqual({ newItems: [], priceChanges: [], gone: [], any: false });
});
