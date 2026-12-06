// @vitest-environment jsdom
import { extractPageInPage, describeElementInPage, actOnElementInPage } from '../../extension/src/browser/page-scripts.js';

const filler = Array.from({ length: 200 }, (_, i) => `<p>Filler paragraph number ${i} about nothing in particular, repeated to pad the page out well past the budget. ${'lorem ipsum dolor sit amet '.repeat(8)}</p>`).join('');

function productPage() {
  document.body.innerHTML = `
    <nav><a href="/deals">Top deals navigation</a></nav>
    <main>
      <h1>LG 27GR75Q 27" QHD Gaming Monitor</h1>
      ${filler}
      <div class="price">$329.99</div>
      <p>4.6 out of 5 stars (2,100 reviews)</p>
      <form role="search"><input name="q" placeholder="Search"><button>Go</button></form>
      <button aria-label="Add to Cart">+</button>
      <a href="/reviews">See all reviews</a>
    </main>
    <footer>Footer legal text</footer>`;
}

test('keeps price, title and rating, drops nav and footer, stays within budget', () => {
  productPage();
  const page = extractPageInPage({});
  expect(page.text).toContain('LG 27GR75Q');
  expect(page.text).toContain('$329.99');
  expect(page.text).toContain('4.6 out of 5 stars');
  expect(page.text).not.toContain('Top deals navigation');
  expect(page.text).not.toContain('Footer legal text');
  expect(page.text.length).toBeLessThanOrEqual(16000);
  expect(page.truncated).toBe(true);
});

test('kept blocks stay in page order', () => {
  productPage();
  const { text } = extractPageInPage({});
  expect(text.indexOf('LG 27GR75Q')).toBeLessThan(text.indexOf('$329.99'));
  expect(text.indexOf('$329.99')).toBeLessThan(text.indexOf('4.6 out of 5 stars'));
});

test('numbers interactive elements with labels and kinds', () => {
  productPage();
  const { elements } = extractPageInPage({});
  const byLabel = Object.fromEntries(elements.map((e) => [e.label, e]));
  expect(byLabel['Search'].kind).toBe('input');
  expect(byLabel['Add to Cart'].kind).toBe('button');
  expect(byLabel['See all reviews'].kind).toBe('link');
  expect(elements.map((e) => e.n)).toEqual(elements.map((_, i) => i + 1));
  expect(document.querySelector(`[data-lsc-n="${byLabel['Add to Cart'].n}"]`).getAttribute('aria-label')).toBe('Add to Cart');
});

// Numbers stay put across reads of the same page, so a re-read can send only what changed.
test('re-reading a page keeps element numbers and numbers new elements after the highest', () => {
  productPage();
  const first = extractPageInPage({}).elements;
  const button = document.createElement('button');
  button.textContent = 'Show specs';
  document.querySelector('main').append(button);
  const second = extractPageInPage({}).elements;
  const numberOf = (els, label) => els.find((e) => e.label === label)?.n;
  for (const e of first) expect(numberOf(second, e.label)).toBe(e.n);
  expect(numberOf(second, 'Show specs')).toBe(first.length + 1);
  expect(second.map((e) => e.n)).toEqual(second.map((e) => e.n).sort((a, b) => a - b));
});

test("a removed element's number is never reused", () => {
  productPage();
  const first = extractPageInPage({}).elements;
  const removedN = first.find((e) => e.label === 'See all reviews').n;
  document.querySelector('a[href="/reviews"]').remove();
  const link = document.createElement('a');
  link.href = '/x';
  link.textContent = 'New link';
  document.querySelector('main').append(link);
  const second = extractPageInPage({}).elements;
  expect(second.find((e) => e.label === 'New link').n).toBeGreaterThan(Math.max(...first.map((e) => e.n)));
  expect(second.some((e) => e.n === removedN)).toBe(false);
});

test('page limits shrink text, elements and labels', () => {
  document.body.innerHTML = `<main>${filler}<a href="/long">${'Long label '.repeat(20)}</a>${Array.from({ length: 100 }, (_, i) => `<button>Button ${i}</button>`).join('')}</main>`;
  const page = extractPageInPage({ maxTokens: 2000, maxElements: 60, maxLabel: 60 });
  expect(page.text.length).toBeLessThanOrEqual(8000);
  expect(page.elements.length).toBeLessThanOrEqual(60);
  expect(page.elements.every((e) => e.label.length <= 60)).toBe(true);
});

test('a huge page is capped at 150 elements and stays fast', () => {
  document.body.innerHTML = '<main>' + Array.from({ length: 5000 }, (_, i) => `<button>Button ${i}</button>`).join('') + '</main>';
  const t0 = performance.now();
  const page = extractPageInPage({});
  expect(performance.now() - t0).toBeLessThan(500);
  expect(page.elements.length).toBe(150);
  expect(page.truncated).toBe(true);
});

test('one enormous block cannot blow the budget', () => {
  document.body.innerHTML = `<main><p>${'$5 word '.repeat(20000)}</p></main>`;
  expect(extractPageInPage({}).text.length).toBeLessThanOrEqual(16000);
});

test('a page with no main falls back to the body', () => {
  document.body.innerHTML = '<div><p>Used monitor $180 in Saskatoon</p></div>';
  expect(extractPageInPage({}).text).toContain('Used monitor $180');
});

test('describes a search input', () => {
  productPage();
  const { elements } = extractPageInPage({});
  const d = describeElementInPage(elements.find((e) => e.label === 'Search').n);
  expect(d).toMatchObject({ tag: 'input', name: 'q', placeholder: 'Search', inForm: true, formIsSearch: true });
});

test('a button inside a form is described as a submit', () => {
  document.body.innerHTML = '<main><form action="/checkout"><button>Continue</button></form></main>';
  const { elements } = extractPageInPage({});
  expect(describeElementInPage(elements[0].n)).toMatchObject({ tag: 'button', type: 'submit', label: 'Continue', inForm: true, formIsSearch: false });
});

test('describing or acting on a missing element fails softly', () => {
  productPage();
  extractPageInPage({});
  expect(describeElementInPage(999)).toBe(null);
  expect(actOnElementInPage(999, 'click')).toEqual({ ok: false, error: 'element 999 not found' });
});

test('typing sets the value and fires input and change', () => {
  productPage();
  const { elements } = extractPageInPage({});
  const n = elements.find((e) => e.label === 'Search').n;
  const input = document.querySelector('input[name=q]');
  const fired = [];
  input.addEventListener('input', () => fired.push('input'));
  input.addEventListener('change', () => fired.push('change'));
  expect(actOnElementInPage(n, 'type', 'monitor')).toEqual({ ok: true });
  expect(input.value).toBe('monitor');
  expect(fired).toEqual(['input', 'change']);
});

test('clicking clicks', () => {
  productPage();
  const { elements } = extractPageInPage({});
  let clicked = 0;
  document.querySelector('a[href="/reviews"]').addEventListener('click', (e) => { e.preventDefault(); clicked++; });
  expect(actOnElementInPage(elements.find((e) => e.label === 'See all reviews').n, 'click')).toEqual({ ok: true });
  expect(clicked).toBe(1);
});

test('links that would open a new tab are kept in the same tab', () => {
  document.body.innerHTML = '<main><a href="/item/1" target="_blank">Item one</a></main>';
  const { elements } = extractPageInPage({});
  const a = document.querySelector('a');
  a.addEventListener('click', (e) => e.preventDefault());
  actOnElementInPage(elements[0].n, 'click');
  expect(a.hasAttribute('target')).toBe(false);
});

test('dropdown option lists are not treated as page text', () => {
  document.body.innerHTML = '<main><select><option>Afghanistan - AFG</option><option>Albania - ALB</option></select><p>SSD $99.99</p></main>';
  const { text } = extractPageInPage({});
  expect(text).toContain('SSD $99.99');
  expect(text).not.toContain('Afghanistan');
});

test('links in the main content are numbered before menus and footers', () => {
  const menu = Array.from({ length: 200 }, (_, i) => `<a href="/m${i}">Menu ${i}</a>`).join('');
  document.body.innerHTML = `<header>${menu}</header><main><a href="/item/1">Samsung 990 Pro 1TB</a></main><footer><a href="/legal">Legal</a></footer>`;
  const { elements } = extractPageInPage({});
  expect(elements[0].label).toBe('Samsung 990 Pro 1TB');
  expect(elements.length).toBe(150);
});

// 2026-12-05: on search pages one "Add to My Favourites" per listing, and a second link to each
// listing, took about half of a site agent's 60 elements. Repeats are left out, so more listings fit.
test('repeated buttons and second links to the same address are left out', () => {
  const items = Array.from({ length: 40 }, (_, i) => `<div><a href="/item/${i}">Ryzen listing ${i}</a><a href="/item/${i}">See details</a><button>Add to My Favourites</button></div>`).join('');
  document.body.innerHTML = `<main>${items}<a href="/item/a">Same title</a><a href="/item/b">Same title</a><a href="#">Show more</a><a href="#">Filters</a></main>`;
  const { elements } = extractPageInPage({ maxElements: 60 });
  const labels = elements.map((e) => e.label);
  expect(labels.filter((l) => l === 'Add to My Favourites')).toHaveLength(1);
  expect(labels.filter((l) => l === 'See details')).toHaveLength(0);
  expect(labels.filter((l) => l.startsWith('Ryzen listing'))).toHaveLength(40);
  expect(labels.filter((l) => l === 'Same title')).toHaveLength(2); // two listings, two addresses
  expect(labels).toEqual(expect.arrayContaining(['Show more', 'Filters'])); // "#" links differ by label
});
