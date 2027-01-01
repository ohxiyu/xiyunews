// 滚动新闻只留加密。只看英文标题和开头用词，不问模型，不花额度。拿不准的留下。
const COIN = new RegExp([
  "crypto\\w*", "bitcoin\\w*", "btc", "satoshi\\w*", "ether", "ethereum\\w*", "eth", "erc-?\\d+", "eip-?\\d+", "bip-?\\d+", "solana", "sol", "xrp", "ripple", "dogecoin", "doge", "cardano", "zcash", "zec", "monero", "litecoin", "tron", "trx", "bnb", "ton", "toncoin", "hype", "hyperliquid",
  "altcoins?", "memecoins?", "meme coins?", "stablecoins?", "usdt", "usdc", "tether", "payment accounts?", "master accounts?", "genius act", "clarity act", "mica", "micar", "cbdcs?", "digital (?:assets?|currency|currencies|yuan|euro|dollar|wallets?)", "virtual (?:assets?|currency|currencies)",
  "block ?chains?", "on-?chain", "cross-?chain", "off-?chain", "mainnet", "testnet", "layer[- ][123]", "l[12]s?", "rollups?", "validators?", "staking", "restaking", "web3", "nfts?", "dapps?", "daos?", "defi", "dex(?:es)?", "tvl", "airdrops?", "tokens?", "tokeni[sz]\\w+", "perps?", "perpetuals?", "smart contracts?", "seed phrases?", "private keys?", "self-custody", "cold (?:storage|wallets?)", "hot wallets?", "rwas?", "halving", "hash ?rate", "prediction markets?", "polymarket", "kalshi",
  "binance", "coinbase", "kraken", "okx", "bybit", "bitget", "mexc", "bingx", "kucoin", "upbit", "bithumb", "bitfinex", "gemini exchange", "bitmex", "deribit", "ftx", "mt\\.? ?gox", "circle", "metamask", "uniswap", "aave", "lido", "morpho", "chainlink", "chainalysis", "arbitrum", "optimism", "polygon", "avalanche", "sui", "aptos", "near protocol", "worldcoin", "pump\\.fun", "microstrategy", "mstr", "bitmine", "grayscale", "vitalik", "zachxbt", "evm", "ripio", "bitso", "pi network",
].map(word => `\\b${word}\\b`).join("|"), "gi");
/** 常登 AI、股票、时政的来源才筛；只做加密的媒体、项目方和交易所公告全留 */
export const MIXED = new Set(["The Defiant", "BeInCrypto", "crypto.news", "Cryptopolitan", "CryptoSlate", "Decrypt", "unfolded", "SEC", "CFTC", "CFTC Enforcement", "US DOJ", "OCC"]);
// 大语言模型也说 token，不能单靠它
const MODEL = /\b(?:million|billion|trillion|input|output|context|per)[- ]tokens?\b|\btokens? per\b|\bAI tokens?\b|\b(?:api|access|auth\w*|refresh) tokens?\b/gi;
const RATES = /\b(?:fed|fomc|federal reserve|ecb|bank of japan|boj)\b.*\b(?:rates?|hikes?|cuts?|minutes|decision|meeting)\b/i; // 央行利率决议会影响整个市场
const count = (text: string) => new Set((text.replace(MODEL, " ").match(COIN) ?? []).map(word => word.toLowerCase())).size;

/** 标题里有加密的词就算；标题没有的，正文里要提到两样，短摘要提到一样就行 */
export const aboutCrypto = (title: string, excerpt: string) => {
  const body = excerpt.slice(0, 1500);
  return count(title) > 0 || RATES.test(title) || count(body) >= (body.length > 400 ? 2 : 1);
};
