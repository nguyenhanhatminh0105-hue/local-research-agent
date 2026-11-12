import { parseFrontmatter, createSkillRegistry } from '../../extension/src/skills/registry.js';

const SKILL = '---\nname: product-research\ndescription: Researches products: stores, prices\n---\n\n# Product research\n\nBody here.\n';
const PREFS = '# Your shopping preferences\n\n## Location\n- Saskatoon\n\n## Brands to avoid\n\n## Sellers to avoid\n\n## Other preferences\n- Best Buy: store pickup only\n';

function registry() {
  const files = {
    'skills/index.json': JSON.stringify([{ name: 'product-research', description: 'Researches products: stores, prices', files: ['SKILL.md', 'preferences.md', 'references/sites.md'] }]),
    'skills/product-research/SKILL.md': SKILL,
    'skills/product-research/preferences.md': PREFS,
    'skills/product-research/references/sites.md': '# Sites\n',
  };
  const kv = new Map();
  const fetched = [];
  return {
    kv,
    fetched,
    reg: createSkillRegistry({
      fetchText: async (path) => { fetched.push(path); if (!(path in files)) throw new Error('404 ' + path); return files[path]; },
      getKv: async (k, fallback) => (kv.has(k) ? kv.get(k) : fallback),
      setKv: async (k, v) => { kv.set(k, v); },
    }),
  };
}

test('parseFrontmatter splits header and body, keeping colons in values', () => {
  const { meta, body } = parseFrontmatter(SKILL);
  expect(meta).toEqual({ name: 'product-research', description: 'Researches products: stores, prices' });
  expect(body.trim().startsWith('# Product research')).toBe(true);
});

test('parseFrontmatter on text without a header', () => {
  expect(parseFrontmatter('just text')).toEqual({ meta: {}, body: 'just text' });
});

test('getSkill returns the instructions without the header', async () => {
  const { reg } = registry();
  const skill = await reg.getSkill('product-research');
  expect(skill.name).toBe('product-research');
  expect(skill.body).toContain('Body here.');
  expect(skill.body).not.toContain('description:');
});

test('unknown skills and unsafe paths are rejected', async () => {
  const { reg, fetched } = registry();
  await expect(reg.getSkill('nope')).rejects.toThrow(/unknown skill/i);
  await expect(reg.readSkillFile('product-research', '../secret')).rejects.toThrow();
  await expect(reg.readSkillFile('product-research', '/etc/passwd')).rejects.toThrow();
  await expect(reg.readSkillFile('product-research', 'references\\..\\..\\x')).rejects.toThrow();
  await expect(reg.readSkillFile('product-research', 'references/other.md')).rejects.toThrow(/not part of/i);
  expect(fetched.filter((p) => p.includes('secret') || p.includes('passwd') || p.includes('other'))).toEqual([]);
});

test('readSkillFile reads a bundled reference file', async () => {
  const { reg } = registry();
  expect(await reg.readSkillFile('product-research', 'references/sites.md')).toBe('# Sites\n');
});

test('preferences are seeded once, then served from storage', async () => {
  const { reg, kv } = registry();
  expect(await reg.readSkillFile('product-research', 'preferences.md')).toBe(PREFS);
  expect(kv.get('prefs:product-research')).toBe(PREFS);
  kv.set('prefs:product-research', 'edited');
  expect(await reg.readSkillFile('product-research', 'preferences.md')).toBe('edited');
});

test('savePreference adds a bullet under the right heading only', async () => {
  const { reg } = registry();
  const next = await reg.savePreference('product-research', 'Brands to avoid', 'Acer');
  expect(next).toContain('## Brands to avoid\n- Acer\n\n## Sellers to avoid');
  expect(next).toContain('## Location\n- Saskatoon\n');
  expect(next).toContain('- Best Buy: store pickup only');
  expect(await reg.readSkillFile('product-research', 'preferences.md')).toBe(next);
});

test('savePreference appends after existing bullets and creates missing headings', async () => {
  const { reg } = registry();
  await reg.savePreference('product-research', 'Location', 'Max pickup distance: 20 km');
  const next = await reg.savePreference('product-research', 'Stores I like', 'Memory Express');
  expect(next).toContain('## Location\n- Saskatoon\n- Max pickup distance: 20 km\n');
  expect(next.trimEnd().endsWith('## Stores I like\n- Memory Express')).toBe(true);
});
