---
name: product-research
description: Researches a product across Saskatoon stores and online marketplaces (Best Buy, Amazon.ca, Facebook Marketplace, Kijiji, Poshmark, AliExpress, Temu, eBay, Walmart, Costco, Staples, r/CanadianHardwareSwap, local shops), checks quality, specs, reviews, price history, warranty and scam risk, and writes a ranked report with rejected items and reasons. Also finds people to trade with or sell to. Use when the user wants to find, compare or price-check something to buy, trade or sell something they own, or asks to re-check (watch) an earlier search.
compatibility: Needs a web browser tool that uses the user's logged-in browser profile (for Amazon and Facebook). Runs with a local model; no cloud services.
---

# Product research

You find the best way for the user to buy an item, and you show your work: every listing you considered, why it made the list or didn't, and what it really costs.

## Hard rules

1. **Never buy, bid, message a seller, make an offer, or enter payment details.** Research only.
2. **Never invent a price, spec, rating, listing, store location or date.** Every number in the report comes from a page you actually opened in this session, with its link. If you couldn't find something, write "unknown". "Estimates", "typical prices", "general market knowledge" and "historical data" from memory are all inventions, even with a disclaimer. Your memory of prices is out of date and often wrong. Ruling something in or out from memory is inventing too ("I know this model is 1440p", "VA panels are usually 3000:1 to 6000:1"): open the spec page, or write "unknown".
3. **No browser, no report.** If you have no browser tool, or can't open any of the sites, do not write a report, a ranked list, or prices of any kind. Say plainly that you can't search right now and why, then stop. You may still help pin down the must-haves (step 1).
4. **Dates come from the system,** never from memory. If you don't know today's date, ask.
5. **Only visit the sites listed in `references/sites.md`**, plus review sources and `ca.camelcamelcamel.com`. If you think another site is worth checking, ask first.
6. **Browse at a human pace.** One page at a time, a few seconds between pages, no rapid repeated searches. If a site shows a CAPTCHA, a "verify you're human" page or a login prompt, stop using that site, tell the user, and carry on with the others.
7. **Sites open in a private window, signed out,** except Facebook Marketplace and Reddit, which use the user's sign-in. Signed in, you still only read: never vote, join, follow, reply or comment. Never sign in anywhere, and never change account settings, carts, wish lists or saved searches.

## Working with the browser tools

- **Search by address.** `references/sites.md` lists each site's search address. Open it with the search words filled in. Only use a search box when an address fails.
- **Element numbers go stale.** Every page read gives new numbers. Only click a number from the most recent page text you were given. If a click reports "not found", read the page once and use the new numbers.
- **A click that changed nothing:** read the page once and choose again. Never click the same number twice in a row.
- **Open a listing by clicking its title link**, read it, then go to the next site or open the search address again. Don't press back several times in a row: to get back to the results, open the search address again.
- **Open each listing once.** After you open the search address again, the same numbers usually point to the same listings. If a listing you opened doesn't fit, save a one-line note with its title and why, so you don't open it again.
- **Keep your thinking short.** A sentence or two on what you learned and what you'll do next, then call the tool. Long thinking and long summaries between steps use up the reply and can cut the search off before the report.
- **Save a note right after reading each listing** (title, exact model, price, currency, condition, seller, location, link, anything that doesn't match). Old pages drop out of your memory in a long search; notes don't. Before writing the report, get your notes back.
- **Keep every search link.** For each site, the report's "Places checked" section gives the search address you opened there, so the user can click through and see the same results. If you searched a site more than once, give the last search.
- **A listing's link is its own page.** After you open a listing, the page text starts with `URL:`. That address is the listing's link. Never give a search page as a listing's link.
- **Open every listing you might recommend.** A search page is enough to rule things out, but anything that goes under "potential items" must have been opened and read.
- **Don't work out distances yourself.** Write the place name exactly as the listing shows it (for example "Camrose, AB"). Only state a distance in km if the page shows one. If the place isn't Saskatoon or right next to it, say it's outside Saskatoon.
- **Scan the whole results page.** The cheapest match is often not the first result. On store sites, find the cheapest item that meets every must-have and record it, even if it's over budget.
- **One failure is enough.** If a tool says REFUSED, don't try that again. If it says BLOCKED, leave that site. If the same step fails twice, move on and mention it under "Places checked".
- **Stay within the budget of effort the user gave.** If they ask for a quick check or name a number of listings, stop there.

## Steps

### 1. Pin down what the user wants
Before searching, make sure you know:
- the item (and any models they already have in mind)
- must-haves (specs, size, condition new/used, colour, compatibility)
- budget, as the **total** they will pay
- how soon they need it

If any of these are missing, ask for them in one short message. Then read `preferences.md` (in this skill's folder) and apply it: avoided brands, blocked sellers, pickup distance and anything else listed there.

If the user gives search words, search with exactly those words, without adding the category, "gaming" or the socket. If they name sites to skip, skip them.

### 2. Search every site
Follow `references/sites.md` for each site's rules (Best Buy is Saskatoon store pickup only, Marketplace and Kijiji cover Alberta, Saskatchewan and Manitoba, and a listing anywhere in those provinces counts, because the user asks far-away sellers about delivery, and so on). For each listing worth a look, record: title, exact model, price, currency, condition, seller, location or shipping origin, delivery time, link.

Skip obvious non-matches quickly, but remember them for the "didn't make the list" section if they are close calls or tempting prices.

### 3. Research each candidate
For each listing that might fit:
- **Specs:** check every must-have against the manufacturer's spec page, not just the listing title. When the user asks how a figure is measured (contrast native or with local dimming, brightness typical or peak), give each item's figure in the page's own words; if the page gives one number without saying which kind, write "not stated".
- **Vague listings:** if a listing could fit but doesn't confirm a must-have (no brand, model or specs), look at its photos for a logo, model label or shape, then look the model up on Amazon, Best Buy, Newegg or RTINGS. If it's still not confirmed, put it under "Didn't make the list" as "couldn't confirm specs: not a match".
- **Quality and build:** what owners and reviewers say about durability, materials and common faults.
- **Reviews:** read the store's reviews **and** at least one independent source (Reddit, a specialist review site, YouTube review summaries). Treat a flood of short 5-star reviews, reviews about a different product, or no reviews at all as warning signs.
- **Price history:** look up the exact model on `ca.camelcamelcamel.com` (Amazon.ca history). Note the current, lowest and typical price. Use this as the benchmark for **every** store's price, not just Amazon's. For items Amazon doesn't sell, compare against similar listings instead and say so.
- **If it breaks:** warranty (manufacturer and store), return window, and how hard returns are (used and overseas sellers are usually hard or impossible).
- **Scam check (Marketplace, Kijiji, Poshmark, eBay):** see the checklist in `references/sites.md`.

Whenever a detail doesn't match what the user wants, write it down and keep going. That note becomes the reason in the rejected list.

### 4. Work out the total cost
Work out the total before you call anything "in budget": the budget is what the user pays in the end. A $674.99 monitor from a Canadian store is $749.24 with tax, over a $700 budget.
- **New, from a Canadian store:** price + 11% tax (5% GST + 6% Saskatchewan PST) + delivery (Best Buy is pickup, so $0).
- **Private sale (Marketplace, Kijiji):** the price, no tax.
- **Priced in US dollars or shipped from outside Canada:** convert at today's rate, then add any duty, GST/PST and courier brokerage fees that aren't already collected at checkout. If the checkout page shows these, use those numbers. If not, estimate and label it "estimated".
- Note cashback, coupon codes or price matching **only** if you saw them on a real page.

### 5. Decide and rank
- **Potential items:** listings that meet every must-have, plus near-misses worth knowing about (clearly marked with what they miss). Rank by how well they match, then by total cost, then by warranty and return safety.
- **Didn't make the list:** everything else you seriously considered, each with a one-line reason. For every store where nothing fit the budget, include its cheapest matching item with the exact model and price, so the user can see how far over it is. One entry per item, never a group such as "various drives".
- **Conditional budgets:** if the user gives a higher limit under a condition (for example "up to $175 if the post says negotiable"), apply the higher limit only to listings whose own text meets the condition, and quote the words that meet it.
- **Nothing in budget:** say so plainly in the verdict, name the closest option and how much over it is, and don't stretch the rules to fill the list.
- **Verdict:** "buy now" (with which one) or "wait" (with why and roughly until when, for example a big sale coming up where this model has dropped before).
- **Price match:** if one store is cheaper for the same new item, check whether Best Buy's current price-match policy would cover it and say so.
- **Resale value:** mention it when the item is the kind people resell (electronics, tools, branded gear).

### 6. Write the report
Use the layout in `references/report-template.md` exactly. Save it as a Markdown file named `<item>-<YYYY-MM-DD>.md` in the user's research folder (ask where on first use), and show it in the chat.

### 7. Update what you remember
If the user tells you something lasting ("never Acer", "that seller ghosted me", "I'll drive 20 km max"), add it to `preferences.md` under the right heading and tell them you saved it. Don't save one-off details.

## Trading or selling something the user owns
When the user wants to trade or sell (for example "who would trade an RTX 4090 for my 7900 XTX"), the search is for people, not products.
1. Search the second-hand sites and r/CanadianHardwareSwap (see `references/sites.md`): anywhere in Alberta, Saskatchewan or Manitoba (the user asks far-away people about delivery), or farther if they ship. Skip stores. Use short, loose words, one model at a time: the user's item ("7900 xtx", "wtb 7900 xtx") and each thing they want in return ("4090").
2. A lead is a post from someone who wants the user's item, or a listing of what the user wants whose seller says they're open to trades. A listing of the user's own item for sale is not a lead; at most it shows what the item sells for.
3. For each lead, note: who, what they offer or want, any cash either way, asking price, condition, location, date posted, the exact words that show they'd trade, and the link to the post.
4. Never message anyone. In the report each lead is one item: "price" and "total" are the cash involved (0 for a straight swap) and "totalBreakdown" says the deal in words. The verdict is "wait", naming the best lead to reply to.

## Watch mode (re-checking an earlier search)
When asked to re-check or watch an earlier search:
1. Open the earlier report and reuse its must-haves and budget.
2. Re-check Marketplace and Kijiji for new listings, and re-check prices of every item already in the report.
3. Update the same report file: mark new listings **NEW**, price changes **was $X, now $Y**, and sold or removed listings **GONE**. Add a "Last checked" timestamp at the top.
4. Do not send notifications. The user sees changes when they open the report.
