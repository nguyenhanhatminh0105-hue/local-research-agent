import { isAllowedUrl, clickVerdict, typeVerdict, detectWall } from '../../extension/src/guard/rules.js';

const el = (o) => ({ tag: 'button', type: '', role: '', label: '', name: '', id: '', placeholder: '', autocomplete: '', inForm: false, formIsSearch: false, ...o });

test('allowlist', () => {
  expect(isAllowedUrl('https://www.bestbuy.ca/en-ca/product/123')).toBe(true);
  expect(isAllowedUrl('https://www.facebook.com/marketplace/saskatoon/search?query=monitor')).toBe(true);
  expect(isAllowedUrl('https://www.facebook.com/messages/t/123')).toBe(false);
  expect(isAllowedUrl('https://www.ebay.com/itm/123')).toBe(true);
  expect(isAllowedUrl('https://www.ebay.com/sch/i.html')).toBe(false);
  expect(isAllowedUrl('http://www.amazon.ca/')).toBe(false);
  expect(isAllowedUrl('https://evilamazon.ca/')).toBe(false);
  expect(isAllowedUrl('https://amazon.ca.evil.com/')).toBe(false);
  expect(isAllowedUrl('https://shop.example.ca/')).toBe(false);
  expect(isAllowedUrl('https://shop.example.ca/', ['shop.example.ca'])).toBe(true);
  expect(isAllowedUrl('not a url')).toBe(false);
  expect(isAllowedUrl('https://www.memoryexpress.com/Search/Products?Search=ssd')).toBe(true);
  expect(isAllowedUrl('https://www.newegg.ca/p/pl?d=ssd')).toBe(true);
});

test('blocked clicks', () => {
  for (const label of ['Buy Now', 'Buy it now', 'Place your order', 'Proceed to checkout', 'Add to Cart', 'Add to bag', 'Place bid', 'Make Offer', 'Message seller', 'Send', 'Contact seller', 'Chat with seller'])
    expect(clickVerdict(el({ label })).allowed, label).toBe(false);
  for (const label of ['Search', 'Next page', 'See more reviews', 'Sort by: Price low to high', 'PayPal Credit info', '27" Monitor LG 27GR75Q'])
    expect(clickVerdict(el({ label })).allowed, label).toBe(true);
  expect(clickVerdict(el({ tag: 'input', type: 'submit', label: 'Submit', inForm: true, formIsSearch: false })).allowed).toBe(false);
  expect(clickVerdict(el({ tag: 'input', type: 'submit', label: 'Go', inForm: true, formIsSearch: true })).allowed).toBe(true);
});

test('typing only into search boxes', () => {
  expect(typeVerdict(el({ tag: 'input', type: 'search' })).allowed).toBe(true);
  expect(typeVerdict(el({ tag: 'input', type: 'text', name: 'q' })).allowed).toBe(true);
  expect(typeVerdict(el({ tag: 'input', type: 'text', placeholder: 'Search Amazon.ca' })).allowed).toBe(true);
  expect(typeVerdict(el({ tag: 'input', role: 'searchbox' })).allowed).toBe(true);
  expect(typeVerdict(el({ tag: 'input', type: 'password', name: 'search' })).allowed).toBe(false);
  expect(typeVerdict(el({ tag: 'input', type: 'text', autocomplete: 'cc-number', name: 'q' })).allowed).toBe(false);
  expect(typeVerdict(el({ tag: 'input', type: 'email' })).allowed).toBe(false);
  expect(typeVerdict(el({ tag: 'textarea', placeholder: 'Write a message' })).allowed).toBe(false);
  expect(typeVerdict(el({ tag: 'input', type: 'text', name: 'address1' })).allowed).toBe(false);
});

test('walls', () => {
  expect(detectWall({ url: 'https://www.amazon.ca/errors/validateCaptcha', title: 'Amazon.ca', text: '' })).toBe('captcha');
  expect(detectWall({ url: 'https://www.temu.com/', title: '', text: 'Please verify you are human. Press & Hold' })).toBe('captcha');
  expect(detectWall({ url: 'https://www.amazon.ca/ap/signin', title: 'Amazon Sign-In', text: '' })).toBe('login');
  expect(detectWall({ url: 'https://www.facebook.com/marketplace/', title: 'Facebook', text: 'Log in to continue' })).toBe('login');
  expect(detectWall({ url: 'https://www.reddit.com/search/?q=x', title: '', text: "You've been blocked by network security." })).toBe('captcha');
  expect(detectWall({ url: 'https://www.kijiji.ca/b-monitor/saskatoon/k0', title: 'Monitor | Kijiji', text: '27 inch monitor $180' })).toBe(null);
});
