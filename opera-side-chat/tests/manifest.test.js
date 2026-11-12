import manifest from '../extension/manifest.json' with { type: 'json' };

const ALLOWED = ['bestbuy.ca', 'amazon.ca', 'facebook.com', 'kijiji.ca', 'poshmark.ca', 'aliexpress.com', 'temu.com', 'ebay.ca', 'ebay.com', 'walmart.ca', 'costco.ca', 'staples.ca', 'ca.camelcamelcamel.com', 'reddit.com', 'rtings.com', 'youtube.com', 'memoryexpress.com', 'newegg.ca'];

test('manifest is MV3 with required permissions', () => {
  expect(manifest.manifest_version).toBe(3);
  for (const p of ['storage', 'unlimitedStorage', 'tabs', 'scripting', 'tabCapture', 'downloads']) expect(manifest.permissions).toContain(p);
  expect(manifest.host_permissions).toContain('http://127.0.0.1:1234/*');
  expect(manifest.optional_host_permissions).toEqual(['<all_urls>']);
});

test('every allowlisted domain has a host permission', () => {
  for (const d of ALLOWED) expect(manifest.host_permissions.some((h) => h.includes(d))).toBe(true);
});

test('no other http hosts', () => {
  const extra = manifest.host_permissions.filter((h) => !h.includes('127.0.0.1') && !ALLOWED.some((d) => h.includes(d)));
  expect(extra).toEqual([]);
});
