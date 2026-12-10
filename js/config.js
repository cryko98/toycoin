/* ------------------------------------------------------------------
   TOYCOIN — site configuration (browser side)
   The live tracker's settings (mint, charity, RPCs, API key) live server-side
   in api/_lib/config.js / Vercel env vars — set TOY_MINT there too.
------------------------------------------------------------------- */
window.TOY_CONFIG = {
  // Contract address (mint) of $TOYS on pump.fun. Leave "" until launch.
  // Keep it identical to TOY_MINT on the server.
  mint: "CMfGCUAbxAQsxJXPYJKK8cyPS91DXUXSajtmRSAfpump",

  // Links
  links: {
    pump: "https://pump.fun",  // becomes pump.fun/coin/<mint> automatically when mint is set
    donate: "https://www.donate.gg/charities/marine-toys-for-tots-foundation",
    charity: "https://www.toysfortots.org/",
    x: "https://x.com/toycoin_toys",
    telegram: "https://t.me/toycoin_toys",
  },

  // "≈ toys" estimate and the journey animation (keep in sync with usdPerToy on the server).
  // Toys for Tots publishes no price per toy. $15 is its own 2025 figures divided out: $370,693,492 of toys distributed
  // (audited financial statements) over the 24 million+ toys it reports, i.e. a little under $15.50 each.
  usdPerToy: 15,

  // Christmas countdown target (local time)
  christmas: "2026-12-25T00:00:00",

  // Christmas wall: the post that "Share on X" starts with. {x} becomes the handle from links.x above.
  wall: {
    shareText: "My frame is up on the Toycoin Christmas Wall 🎄🧸\n\n$TOYS sends 100% of its creator rewards to Toys for Tots.\n\nHang yours 👉 toycoin.fun/wall\n@{x}",
  },
};
