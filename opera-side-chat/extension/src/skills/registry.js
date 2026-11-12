// Skills bundled into the extension (copied from the LM Studio skills folder by
// scripts/copy-skills.mjs). Standard Agent Skills layout: SKILL.md plus supporting files.

// Single-line `key: value` pairs between the first two `---` lines.
export function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: text.slice(m[0].length) };
}

const PREFERENCES_FILE = 'preferences.md';
const prefsKey = (name) => `prefs:${name}`;

export function createSkillRegistry({ fetchText, getKv, setKv }) {
  let indexPromise = null;

  const loadSkillIndex = () => (indexPromise ??= fetchText('skills/index.json').then(JSON.parse));

  async function entry(name) {
    const found = (await loadSkillIndex()).find((s) => s.name === name);
    if (!found) throw new Error(`Unknown skill "${name}"`);
    return found;
  }

  async function getSkill(name) {
    const { description } = await entry(name);
    const { body } = parseFrontmatter(await fetchText(`skills/${name}/SKILL.md`));
    return { name, description, body };
  }

  async function readSkillFile(name, path) {
    const { files } = await entry(name);
    if (path.includes('..') || /^[\\/]/.test(path) || path.includes('\\')) throw new Error(`Path "${path}" is not allowed`);
    if (!files.includes(path)) throw new Error(`"${path}" is not part of the ${name} skill`);
    if (path !== PREFERENCES_FILE) return fetchText(`skills/${name}/${path}`);
    // The extension's copy of the preferences is the live one after first use.
    const saved = await getKv(prefsKey(name), null);
    if (saved !== null) return saved;
    const seeded = await fetchText(`skills/${name}/${path}`);
    await setKv(prefsKey(name), seeded);
    return seeded;
  }

  async function savePreference(name, heading, line) {
    const lines = (await readSkillFile(name, PREFERENCES_FILE)).replace(/\s+$/, '').split('\n');
    const bullet = `- ${line.trim()}`;
    const at = lines.findIndex((l) => l.trim().toLowerCase() === `## ${heading}`.toLowerCase());
    if (at < 0) {
      lines.push('', `## ${heading}`, bullet);
    } else {
      // Insert after the last non-empty line of that section.
      let end = at + 1;
      while (end < lines.length && !lines[end].startsWith('## ')) end++;
      let last = end - 1;
      while (last > at && lines[last].trim() === '') last--;
      lines.splice(last + 1, 0, bullet);
    }
    const next = lines.join('\n') + '\n';
    await setKv(prefsKey(name), next);
    return next;
  }

  return { loadSkillIndex, getSkill, readSkillFile, savePreference };
}
