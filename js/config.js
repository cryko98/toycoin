/* ------------------------------------------------------------------
   TOYCOIN — site configuration (browser side)
------------------------------------------------------------------- */
window.TOY_CONFIG = {
  // Contract address (mint) of $TOYS on pump.fun. Leave "" until launch.
  // Keep it identical to the mint in api/_lib/config.js.
  mint: "CMfGCUAbxAQsxJXPYJKK8cyPS91DXUXSajtmRSAfpump",

  // Links
  links: {
    pump: "https://pump.fun",  // becomes pump.fun/coin/<mint> automatically when mint is set
    donate: "https://www.donate.gg/charities/marine-toys-for-tots-foundation",
    charity: "https://www.toysfortots.org/",
    x: "https://x.com/toycoin_toys",
    tiktok: "https://www.tiktok.com/@toycoinpf",
  },

  // the journey animation
  usdPerToy: 25,

  // Christmas countdown target (local time)
  christmas: "2026-12-25T00:00:00",
};
