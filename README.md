# Toycoin ($TOYS)

**Every trade wraps a gift.** A Solana charity memecoin launched on pump.fun as a donate.gg Charity Coin — 100% of the creator rewards go to Toys for Tots.

- Site: `index.html`, `css/style.css`, `js/main.js` (motion), `js/coin.js` (3D coin), `js/journey.js` (scroll-driven gift journey), `js/meter.js` (gift-tracker client), `js/wall.js` (Christmas wall), assets in `assets/`.
- API: `api/meter.js`, a Vercel serverless function (accounting core in `api/_lib/meter-core.js`, settings in `api/_lib/config.js`);
  `api/wall.js` and `api/wall-admin.js` for the Christmas wall (see below).

## Request budget (Vercel Hobby: 1M CDN requests / 30 days, shared by every project on the account)

- The page loads **one** JS file, `js/bundle.js`, built from the sources above by `npm run bundle`.
  **After editing any `js/*.js` file or `css/style.css`, run `npm run bundle`** — it rebuilds the bundle and stamps
  content hashes (`?v=…`) into `index.html`. `npm test` fails if you forget.
- `vercel.json` caches the hashed CSS/JS for a year and `assets/` for a week, so repeat visitors only re-request the HTML.
  The favicon is inlined in the HTML.
- First visit ≈ 4 requests (HTML, CSS, bundle, logo). The tracker calls `/api/meter` only while its section is on
  screen and the tab is visible: every 15 s, and every 5 s from a hand-off to donate.gg until it is settled
  (max. 4 min). The response is shared at the edge for 4 s, so the function runs at most ~15×/min per region.

## Gift tracker — same model as the FoodCoin meal meter

Two sources, never mixed:

| Shown as | Source | Counted? |
| --- | --- | --- |
| **Delivered to Toys for Tots** ($) | donate.gg public receipts for the charity, filtered to the $TOYS mint, `settled` (receipt + parent), USDC settlement, Pump Fees source, wSOL input, valid settlement tx. Summed **net** of donate.gg's fee with `BigInt`. | ✅ the only "delivered" number |
| **≈ Toys funded** | `floor(sum(usdNetE6) / ($25 × 1e6))` — one floor after summing. No live SOL price. | ✅ (derived) |
| **Sent to donate.gg** (SOL) | on-chain `total_donated` counter of the coin's Pump Fees donation account | ❌ on its way |
| **Still under the tree** (SOL) | creator vault + PumpSwap vault + donation account balance (finalized reads) | ❌ on its way |

- The donate.gg config a receipt must carry is read from the coin's own donation account on-chain (or pinned with `DONATE_CONFIG_ID`).
- Every page of receipts is read before publishing; receipts are deduplicated by receipt id (batched settlements share one tx); already-counted receipts must stay present and unchanged, otherwise the last good reading stays published.
- Chain failures never block the settled total and vice versa. RPC failover with redacted errors.
- The browser only calls the same-origin `/api/meter` (cached 4 s at the edge, never in the browser). Receipts that donate.gg has not settled yet are skipped, not counted.

Verified against a live Toys for Tots charity coin (Nov 24, 2026): the on-chain `total_donated` (51.719532802 SOL) equals the summed SOL of its 5 settled receipts exactly, and the on-chain config id matches the receipts.

## Launch settings

1. **Vercel → Environment Variables:** `TOY_MINT` = the $TOYS contract address. Optional: `SOLANA_RPC_URLS` (e.g. add a Helius URL as backup), `DONATE_API_KEY`, `DONATE_CONFIG_ID`, `DONATE_CHARITY_ID`.
2. **`js/config.js`:** the same `mint` (drives the CA pill and the pump.fun buy links) and `links.x`.

With an empty mint the tracker shows "waiting for the contract address".

The beneficiary is **Marine Toys for Tots Foundation** on donate.gg (`1756826b-8b9b-5f09-a95c-98ff34592a89`, listed as `ACTIVE_NOT_ONBOARDED`). Its settled receipts show donate.gg deducting a 20% processing fee on Charity Coin donations.

## Run locally

```bash
npm install
npm run dev        # site + /api/meter on http://localhost:5173
npm test
```

Preview the tracker with real data from another coin: `TOY_MINT=<mint> npm run dev`.

## Christmas wall

Holders upload a picture, it gets a Toycoin frame and — after review — hangs on the wall (`#wall`). No wallet, no account.

- **In the browser** (`js/wall.js`): the picture is cropped to a 240 × 240 JPEG for the wall, and a 1080 × 1080 share card
  is drawn locally. "Share on X" opens a post with the text from `wall.shareText` in `js/config.js`; on phones the picture
  goes along through the share sheet, elsewhere it is copied and downloaded for the visitor to attach (X can't take a
  picture from a link).
- **`POST /api/wall`** stores the upload as *pending*. Nothing a visitor uploads is public until it is approved.
  Guards: same-origin only, exact size and format checks, 3 uploads per hour per address.
- **`GET /api/wall`** returns the approved frames (CDN-cached for a minute; the page asks once, when the wall nears the screen).
- **Moderation**: `/wall-admin.html#<key>` — approve, reject, remove. The key is the `WALL_ADMIN_KEY` environment variable
  on Vercel (never in the repo); change it there to revoke the link.
- **Storage**: a public Vercel Blob store connected to the project (`BLOB_READ_WRITE_TOKEN`). Free-plan budget per month:
  1 GB, 2,000 uploads/approvals-type operations, 10 GB transfer — a pending picture costs 1 operation, an approval 3.
  Layout: `wall/p/` pending, `wall/a/` approved, `wall/index.json` the published list (rebuilt on every moderation).
- Locally (`npm run dev`) pictures go to `.wall-dev/` and the admin page opens with the key in `tools/dev-server.js`.

## Deploy

Vercel: import the repo — the static site and the `/api` functions deploy together. A static-only host (GitHub Pages) would serve the page, but the tracker needs the `/api` function.

Toycoin is an independent community project, not affiliated with the Marine Toys for Tots Foundation, the U.S. Marine Corps, pump.fun or donate.gg.
