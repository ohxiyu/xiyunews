import asyncio, sys, statistics as st, re
from datetime import datetime, timedelta, timezone
import httpx
from src.models import RSSSourceConfig, TelegramConfig
from src.extractors import ExtractorRegistry
from src.scrapers.rss import RSSScraper
C="""CoinDesk|https://www.coindesk.com/arc/outboundfeeds/rss/?outputType=xml
Blockworks|https://blockworks.co/feed
DL News|https://www.dlnews.com/arc/outboundfeeds/rss/
DL News2|https://www.dlnews.com/arc/outboundfeeds/rss/?outputType=xml
Unchained|https://unchainedcrypto.com/feed/
Protos|https://protos.com/feed/
The Rage|https://www.therage.co/rss/
Ledger Insights|https://www.ledgerinsights.com/feed/
Web3 is Going Great|https://www.web3isgoinggreat.com/feed.xml
Citation Needed|https://www.citationneeded.news/rss/
Rekt|https://rekt.news/rss/feed.xml
Bloomberg Crypto|https://feeds.bloomberg.com/crypto/news.rss
CNBC Crypto|https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=108037720
FT Crypto|https://www.ft.com/cryptofinance?format=rss
Guardian Crypto|https://www.theguardian.com/technology/cryptocurrencies/rss
SEC|https://www.sec.gov/news/pressreleases.rss
SEC speeches|https://www.sec.gov/news/speeches-statements.rss
CFTC|https://www.cftc.gov/RSS/RSSGP/rssgp.xml
CFTC enf|https://www.cftc.gov/RSS/RSSENF/rssenf.xml
Fed monetary|https://www.federalreserve.gov/feeds/press_monetary.xml
OCC|https://www.occ.gov/rss/occ_news.xml
DOJ|https://www.justice.gov/news/rss?type=press_release&m=1
FCA|https://www.fca.org.uk/news/rss.xml
ESMA|https://www.esma.europa.eu/rss.xml
Ethereum|https://blog.ethereum.org/en/feed.xml
Bitcoin Core|https://github.com/bitcoin/bitcoin/releases.atom
Geth|https://github.com/ethereum/go-ethereum/releases.atom
Agave|https://github.com/anza-xyz/agave/releases.atom
Bitcoin Optech|https://bitcoinops.org/feed.xml
Kraken|https://blog.kraken.com/feed
Tether|https://tether.io/feed
Chainalysis|https://www.chainalysis.com/blog/feed/
TRM|https://www.trmlabs.com/resources/blog/rss.xml
Trail of Bits|https://blog.trailofbits.com/index.xml
Immunefi|https://medium.com/feed/immunefi
Vitalik|https://vitalik.eth.limo/feed.xml
a16z crypto|https://a16zcrypto.com/feed/
cryptonews.com|https://cryptonews.com/news/feed/
CryptoPotato|https://cryptopotato.com/feed/
Daily Hodl|https://dailyhodl.com/feed/
U.Today|https://u.today/rss
No BS Bitcoin|https://www.nobsbitcoin.com/rss/
Bankless|https://www.bankless.com/rss/feed
ETH Daily|https://ethdaily.io/rss
Atlas21|https://atlas21.com/feed/
Finance Magnates|https://www.financemagnates.com/cryptocurrency/feed/
BitMEX|https://blog.bitmex.com/feed/
Halborn|https://www.halborn.com/blog/rss.xml
The Record|https://therecord.media/feed/
CoinGape|https://coingape.com/feed/
Cryptopolitan|https://www.cryptopolitan.com/feed/
The Crypto Times|https://www.cryptotimes.io/feed/
CoinTelegraph reg|https://cointelegraph.com/rss/tag/regulation
Bitcoinist|https://bitcoinist.com/feed/
Coinspeaker|https://www.coinspeaker.com/feed/"""
T="WatcherGuru cointelegraph crypto_headlines whale_alert_io lookonchainchannel CoinDeskGlobal TheBlock__ glassnode Cointelegraph_news zachxbt tonblockchain solana".split()
async def main():
    now=datetime.now(timezone.utc); since=now-timedelta(days=30)
    async with httpx.AsyncClient(timeout=30) as c:
        for u in ('https://www.coindesk.com/','https://thedefiant.io/news'):
            r=await c.get(u,follow_redirects=True); print('@@ GET',u,r.status_code,len(r.text),r.headers.get('server'))
        reg=ExtractorRegistry({})
        ex=reg.get('trafilatura')
        s=RSSScraper([],c)
        for line in C.splitlines():
            name,url=line.split('|')
            try:
                r=await s._fetch_feed(RSSSourceConfig(name=name,url=url),since)
                it=sorted(r.items,key=lambda i:i.published_at,reverse=True); wk=sum(i.published_at>now-timedelta(days=7) for i in it); day=[i for i in it if i.published_at>now-timedelta(hours=24)]
                ln=[len(i.content or '') for i in it]; full=[]
                for i in it[:3]:
                    try: full.append(len(await asyncio.wait_for(ex.extract(str(i.url),c),20) or ''))
                    except Exception as e: full.append(type(e).__name__)
                if not it: print(f'@@ {name} | EMPTY 30d'); continue
                print(f'@@ {name} | 24h {len(day)} | 7d {wk} | 30d {len(it)} | last {it[0].published_at:%m-%d} | feed text {int(st.median(ln)) if ln else 0} | article {full}')
                for i in (day or it)[:6]: print('     ',i.published_at.strftime('%m-%d %H:%M'),str(i.title)[:110])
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
