import asyncio, sys, statistics as st, re
from datetime import datetime, timedelta, timezone
import httpx
from src.models import RSSSourceConfig, TelegramConfig
from src.extractors import ExtractorRegistry
from src.scrapers.rss import RSSScraper
C="""CoinDesk|https://www.coindesk.com/arc/outboundfeeds/rss/
The Block|https://www.theblock.co/rss.xml
Blockworks|https://blockworks.co/feed
Blockworks2|https://blockworks.com/feed
Decrypt|https://decrypt.co/feed
Cointelegraph|https://cointelegraph.com/rss
DL News|https://www.dlnews.com/arc/outboundfeeds/rss/
The Defiant|https://thedefiant.io/api/feed
Unchained|https://unchainedcrypto.com/feed/
Protos|https://protos.com/feed/
Bitcoin Magazine|https://bitcoinmagazine.com/feed
CryptoSlate|https://cryptoslate.com/feed/
Crypto Briefing|https://cryptobriefing.com/feed/
crypto.news|https://crypto.news/feed/
BeInCrypto|https://beincrypto.com/feed/
Bitcoin.com|https://news.bitcoin.com/feed/
The Rage|https://www.therage.co/rss/
Ledger Insights|https://www.ledgerinsights.com/feed/
Web3 is Going Great|https://www.web3isgoinggreat.com/feed.xml
Citation Needed|https://www.citationneeded.news/rss/
Rekt|https://rekt.news/rss/feed.xml
Bloomberg Crypto|https://feeds.bloomberg.com/crypto/news.rss
Fortune Crypto|https://fortune.com/section/crypto/feed/
CNBC Crypto|https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=108037720
FT Crypto|https://www.ft.com/cryptofinance?format=rss
Forbes Digital Assets|https://www.forbes.com/digital-assets/feed/
TechCrunch Crypto|https://techcrunch.com/category/cryptocurrency/feed/
Guardian Crypto|https://www.theguardian.com/technology/cryptocurrencies/rss
BleepingComputer Crypto|https://www.bleepingcomputer.com/feed/
SEC|https://www.sec.gov/news/pressreleases.rss
SEC speeches|https://www.sec.gov/news/speeches-statements.rss
SEC litigation|https://www.sec.gov/enforcement-litigation/litigation-releases/rss
CFTC|https://www.cftc.gov/RSS/RSSGP/rssgp.xml
CFTC enf|https://www.cftc.gov/RSS/RSSENF/rssenf.xml
Fed|https://www.federalreserve.gov/feeds/press_all.xml
Fed monetary|https://www.federalreserve.gov/feeds/press_monetary.xml
OCC|https://www.occ.gov/rss/occ_news.xml
DOJ|https://www.justice.gov/news/rss?type=press_release&m=1
FCA|https://www.fca.org.uk/news/rss.xml
ESMA|https://www.esma.europa.eu/rss.xml
Ethereum|https://blog.ethereum.org/en/feed.xml
Solana|https://solana.com/news/rss.xml
Bitcoin Core|https://github.com/bitcoin/bitcoin/releases.atom
Geth|https://github.com/ethereum/go-ethereum/releases.atom
Agave|https://github.com/anza-xyz/agave/releases.atom
Bitcoin Optech|https://bitcoinops.org/feed.xml
Coinbase|https://www.coinbase.com/blog/rss.xml
Kraken|https://blog.kraken.com/feed
Tether|https://tether.io/feed
Circle|https://www.circle.com/blog/rss.xml
Chainalysis|https://www.chainalysis.com/blog/feed/
Elliptic|https://www.elliptic.co/blog/rss.xml
TRM|https://www.trmlabs.com/resources/blog/rss.xml
Trail of Bits|https://blog.trailofbits.com/index.xml
CertiK|https://www.certik.com/feed
Immunefi|https://medium.com/feed/immunefi
Galaxy|https://www.galaxy.com/insights/rss.xml
Coin Metrics|https://coinmetrics.substack.com/feed
Glassnode|https://insights.glassnode.com/rss/
Farside|https://farside.co.uk/feed/
Paradigm|https://www.paradigm.xyz/feed.xml
a16z crypto|https://a16zcrypto.com/feed/
Vitalik|https://vitalik.eth.limo/feed.xml
DefiLlama|https://defillama.com/rss.xml
CoinDesk policy|https://www.coindesk.com/arc/outboundfeeds/rss/category/policy/"""
T="investigations unfolded WatcherGuru cointelegraph theblockcrypto coindesk binance_announcements okxannouncements hyperliquid_announcements upbit_news defillama_tg bloombergcrypto PeckShieldAlert CoinbaseExchange krakenfx tree_of_alpha CryptoQuantOfficial".split()
async def main():
    now=datetime.now(timezone.utc); since=now-timedelta(hours=72)
    async with httpx.AsyncClient(timeout=30) as c:
        import inspect
        try: reg=ExtractorRegistry(c)
        except TypeError: reg=ExtractorRegistry()
        ex=reg.get('trafilatura')
        s=RSSScraper([],c)
        for line in C.splitlines():
            name,url=line.split('|')
            try:
                r=await s._fetch_feed(RSSSourceConfig(name=name,url=url),since)
                it=r.items; day=[i for i in it if i.published_at>now-timedelta(hours=24)]
                ln=[len(i.content or '') for i in it]; full=[]
                for i in it[:3]:
                    try: full.append(len(await asyncio.wait_for(ex.extract(str(i.url),c),30) or ''))
                    except Exception as e: full.append(type(e).__name__)
                print(f'@@ {name} | 24h {len(day)} | 72h {len(it)} | feed text {int(st.median(ln)) if ln else 0} | article {full}')
                for i in (day or it)[:4]: print('     ',i.published_at.strftime('%m-%d %H:%M'),str(i.title)[:110])
            except Exception as e: print(f'@@ {name} | FAIL {type(e).__name__} {str(e)[:110]}')
        for ch in T:
            try:
                t=(await c.get(f'https://t.me/s/{ch}',follow_redirects=True)).text
                d=[datetime.fromisoformat(x) for x in re.findall(r'<time datetime="([^"]+)" class="time"',t)]
                m=[re.sub('<[^>]+>',' ',x)[:110] for x in re.findall(r'tgme_widget_message_text[^>]*>(.*?)</div>',t,re.S)]
                print(f'@@ tg:{ch} | shown {len(d)} | 24h {sum(x>now-timedelta(hours=24) for x in d)} | last {max(d) if d else None}')
                for x in m[-4:]: print('     ',x)
            except Exception as e: print('@@ tg:',ch,type(e).__name__)
asyncio.run(main())
