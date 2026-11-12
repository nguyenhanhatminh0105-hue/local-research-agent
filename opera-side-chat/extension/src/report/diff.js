import { normalizeUrl } from './schema.js';

// What changed between two research results for the same search (watch mode).
export function diffReports(oldReport, newReport) {
  const byUrl = (report) => new Map(report.items.map((item) => [normalizeUrl(item.url), item]));
  const before = byUrl(oldReport);
  const after = byUrl(newReport);
  const newItems = [...after].filter(([url]) => !before.has(url)).map(([, item]) => item);
  const gone = [...before].filter(([url]) => !after.has(url)).map(([, item]) => item);
  const priceChanges = [...after]
    .filter(([url, item]) => before.has(url) && before.get(url).total !== item.total)
    .map(([url, item]) => ({ name: item.name, url: item.url, was: before.get(url).total, now: item.total }));
  return { newItems, priceChanges, gone, any: newItems.length + priceChanges.length + gone.length > 0 };
}
