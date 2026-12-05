import { isAllowedUrl, clickVerdict, typeVerdict, detectWall, needsSignIn } from '../../extension/src/guard/rules.js';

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

test('job boards are allowed for reading, their apply and messaging hosts are not', () => {
  expect(isAllowedUrl('https://ca.indeed.com/jobs?q=intern&l=Saskatoon%2C+SK&sort=date')).toBe(true);
  expect(isAllowedUrl('https://ca.indeed.com/viewjob?jk=2f436743111caced')).toBe(true);
  expect(isAllowedUrl('https://smartapply.indeed.com/beta/indeedapply/form')).toBe(false);
  expect(isAllowedUrl('https://www.linkedin.com/jobs/search/?keywords=intern&location=Saskatoon')).toBe(true);
  expect(isAllowedUrl('https://www.linkedin.com/jobs/view/4492573087/')).toBe(true);
  expect(isAllowedUrl('https://www.linkedin.com/messaging/')).toBe(false);
  expect(isAllowedUrl('https://www.linkedin.com/in/someone/')).toBe(false);
  expect(isAllowedUrl('https://www.jobbank.gc.ca/jobsearch/jobposting/50786490')).toBe(true);
  expect(isAllowedUrl('https://interninsider.me/internships/locations/saskatoon-saskatchewan')).toBe(true);
  expect(isAllowedUrl('https://interninsider.me/account')).toBe(false);
});

test('blocked clicks', () => {
  for (const label of ['Buy Now', 'Buy it now', 'Place your order', 'Proceed to checkout', 'Add to Cart', 'Add to bag', 'Place bid', 'Make Offer', 'Message seller', 'Send', 'Contact seller', 'Chat with seller'])
    expect(clickVerdict(el({ label })).allowed, label).toBe(false);
  for (const label of ['Search', 'Next page', 'See more reviews', 'Sort by: Price low to high', 'PayPal Credit info', '27" Monitor LG 27GR75Q'])
    expect(clickVerdict(el({ label })).allowed, label).toBe(true);
  expect(clickVerdict(el({ tag: 'input', type: 'submit', label: 'Submit', inForm: true, formIsSearch: false })).allowed).toBe(false);
  expect(clickVerdict(el({ tag: 'input', type: 'submit', label: 'Go', inForm: true, formIsSearch: true })).allowed).toBe(true);
});

test('job applications are never started', () => {
  for (const label of ['Easy Apply', 'Easy Apply to this job', 'Apply now', 'Apply on company site', 'Apply', 'Submit application', 'Submit your application', 'Quick apply'])
    expect(clickVerdict(el({ label })).allowed, label).toBe(false);
  for (const label of ['Apply filters', 'Show all filters', 'Software Developer Intern', 'Past week', 'Remote', 'Next'])
    expect(clickVerdict(el({ label })).allowed, label).toBe(true);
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

test('bot-protection pages count as walls, not as empty results', () => {
  // Seen 2026-11-22: these pages came back as ordinary, nearly empty pages.
  expect(detectWall({ url: 'https://www.bestbuy.ca/en-ca/search?search=monitor', title: 'Access Denied', text: 'Access Denied\nYou don\'t have permission to access "http://www.bestbuy.ca/en-ca/search?" on this server.' })).toBe('access denied');
  expect(detectWall({ url: 'https://www.memoryexpress.com/Search/Products?Search=monitor', title: 'Just a moment...', text: 'www.memoryexpress.com\nPerforming security verification\nThis website uses a security service to protect against malicious bots.' })).toBe('access denied');
  // A product page that merely mentions a moment, or access, is not a wall.
  expect(detectWall({ url: 'https://www.bestbuy.ca/en-ca/product/1', title: 'LG 27" Monitor', text: 'Just a moment of setup: plug in and go. Access denied to dust with the sealed panel.' })).toBe(null);
});

// Research runs in private windows, signed out. Only sites that don't work signed out
// (Facebook Marketplace) use the user's normal, signed-in window.
test('only Facebook needs the signed-in window', () => {
  expect(needsSignIn('https://www.facebook.com/marketplace/saskatoon/search?query=monitor')).toBe(true);
  expect(needsSignIn('https://facebook.com/marketplace/item/123')).toBe(true);
  expect(needsSignIn('https://m.facebook.com/marketplace/')).toBe(true);
  expect(needsSignIn('https://www.amazon.ca/s?k=monitor')).toBe(false);
  expect(needsSignIn('https://www.bestbuy.ca/en-ca')).toBe(false);
  expect(needsSignIn('https://notfacebook.com/marketplace')).toBe(false);
  expect(needsSignIn('https://facebook.com.evil.example/marketplace')).toBe(false);
  expect(needsSignIn('about:blank')).toBe(false);
  expect(needsSignIn('not a url')).toBe(false);
});

test('Reddit opens signed in, and account actions are blocked on every site', () => {
  expect(needsSignIn('https://www.reddit.com/r/CanadianHardwareSwap/search/?q=lian+li')).toBe(true);
  expect(needsSignIn('https://old.reddit.com/r/buildapc/')).toBe(true);
  expect(needsSignIn('https://reddit.com.evil.example/')).toBe(false);
  for (const label of ['Upvote', 'Downvote', 'Join', 'Follow', 'Reply', 'Add a comment', 'Give award', 'Share', 'Report', 'Subscribe']) {
    expect(clickVerdict({ label })).toMatchObject({ allowed: false });
  }
  for (const label of ['[CA-SK] [H] Lian Li TL Wireless 140 x3 [W] PayPal', '12 comments', 'Lian Li UNI FAN TL Wireless 140', 'Next page']) {
    expect(clickVerdict({ label })).toEqual({ allowed: true });
  }
});
