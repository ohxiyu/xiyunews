// Both inputs are already public: the signed index and the deployed daily asset.
// Only reuse the generated story elements, never the old page chrome or scripts.
type Story = {rank: string; title: string; source: string; markup: string; ai: boolean};
const archiveLink = /href="\/daily-archive\/#zh-(\d{4}-\d{2}-\d{2})-item-(\d+)"/g;
const permalink = (date: string, rank: string) => `/news/${date}/${rank}/`;
const cleanTitle = (text: string) => text.replace(/^[【]|[】]$/g, "")
  .replace(/([一-龥])([A-Za-z0-9])/g, "$1 $2").replace(/([A-Za-z0-9])([一-龥])/g, "$1 $2");

function stories(html: string, day: string): Story[] {
  const rows: Story[] = [];
  for (const [markup] of Array.from(html.matchAll(/<article class="digest-item[\s"][\s\S]*?<\/article>/g))) {
    const id = / id="zh-(\d{4}-\d{2}-\d{2})-item-(\d+)"/.exec(markup);
    const title = /<h2>([^<]+)<\/h2>/.exec(markup)?.[1];
    const source = /<a class="source-link"[^>]*>([^<]+)<\/a>/.exec(markup)?.[1];
    if (id?.[1] === day && id[2] && title && source && markup.includes('class="story-body"')) {
      rows.push({rank:id[2], title:cleanTitle(title), source, markup, ai:markup.includes('data-category="AI 科技"')});
    }
  }
  return rows;
}

export function normalizeLinks(html: string): string {
  return html.replaceAll('href="/read/"', 'href="/"')
    .replace('href="https://xiyu.news/read/"', 'href="https://xiyu.news/"')
    .replace(archiveLink, (_, date, rank) => `href="${permalink(date, rank)}"`)
    .replace('href="/daily-archive/">日报存档 ↗', 'href="/daily-archive/">全部简报');
}

function frontPage(shell: string, day: string, rows: Story[]): string {
  // Once the editor fills the entire front page, keep the archive off the grid.
  if (!shell.includes('/daily-archive/#')) return normalizeLinks(shell);
  const page = normalizeLinks(shell).replace('>日报精选<', '>要闻<')
    .replace('>日报速览<', '>新闻速览<')
    .replace('</style>', '.lead .meta:after{content:"阅读全文 →";color:var(--accent);font-weight:600;margin-left:auto}</style>');
  const extra = rows.filter(s => !page.includes(`href="${permalink(day,s.rank)}"`));
  if (!extra.length) return page;
  const cards = extra.map(s => `<article data-kind="${s.ai?'tech':'markets'}">
<div class="kicker">${s.ai?'科技':'市场'}</div><h3><a href="${permalink(day,s.rank)}">${s.title}</a></h3>
<div class="meta"><span>${s.source}</span><time datetime="${day}">${day.replaceAll('-','.')} 日报</time></div></article>`);
  return page.replace(/<\/div>\s*<p hidden id="none">/, () =>
    `<section class="more"><h2 class="rubric">更多简报</h2><div>${cards.join('')}</div></section></div><p hidden id="none">`);
}

const style = `
.bulletin{max-width:1080px}
.bulletin .story-body{max-width:760px}
.bulletin .story-meta,.bulletin .story-actions{display:none}
.bulletin .story-background,.bulletin .source-line,.bulletin .references{font-size:.85em;color:var(--dim)}
.bulletin .story-background{border-left:3px solid var(--line);padding-left:18px;margin:28px 0}
.bulletin .background-label{font-weight:bold;color:var(--ink);margin-bottom:5px}
.bulletin .source-line{margin-top:20px}
.bulletin .references li{margin:7px 0}
.bulletin aside a{display:block;padding:15px 0;border-bottom:1px solid var(--line)}
.bulletin .daily-day article{padding:32px 0 10px;border-top:1px solid var(--line);scroll-margin-top:10px}
.bulletin .daily-day h2{margin:0 0 18px}
.bulletin .daily-day h2 a{color:var(--ink);text-decoration:none}
.bulletin .daily-day h2 a:hover{color:var(--accent)}
.bulletin .daily-day{max-width:800px}
@media(max-width:940px){.bulletin aside{display:block;order:2;border:0}.bulletin .columns{display:flex}}
`;

function bulletin(shell: string, day: string, rows: Story[], current?: Story): string | null {
  const start = shell.indexOf('<div class="navline">'), end = shell.indexOf('<footer>');
  if (start < 0 || end <= start) return null;
  const issue = day.replaceAll('-', '/') + '/summary-zh';
  const path = current ? permalink(day,current.rank) : '/' + issue;
  const link = (s: Story) => `<a href="${permalink(day,s.rank)}">${s.title}</a>`;
  const title = current?.title ?? day + ' 新闻简报';
  const prefix = normalizeLinks(shell.slice(0,start))
    .replace(/<title>.*?<\/title>/, () => `<title>${title} | xiyu.news</title>`)
    .replace(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="https://xiyu.news${path}">`)
    .replace('</style>',style+'</style>')
    .replace(/<button id="search"[\s\S]*?<\/button>/,'');
  const heading = `<div class="headline"><h1>${title}</h1><div class="meta"><span>刊于 ${day}</span><span>${current?.source ?? rows.length+' 条简报'}</span></div></div>`;
  const nav = `<nav><a href="/">首页</a><span>›</span><a href="/${issue}">新闻简报</a>${current?'<span>›</span>正文':''}</nav>`;
  const content = current
    ? `<div class="columns"><div class="prose">${current.markup.replace(/<h2>[^<]+<\/h2>/,'')}</div>
<aside><strong>同日简报</strong>${rows.filter(s=>s!==current).slice(0,5).map(link).join('')}</aside></div>`
    : `<section class="daily-day" data-date="${day}">${rows.map(s=>s.markup.replace(/<h2>[^<]+<\/h2>/,()=>'<h2>'+link(s)+'</h2>')).join('')}</section>`;
  const footer = normalizeLinks(shell.slice(end)).replace(/<script>[\s\S]*?<\/script>/,'');
  return prefix+`<main class="wrap story bulletin" data-latest-edition-date="${day}">${nav}${heading}${content}</main>`+footer;
}

export async function newsPage(url: URL, shell: string, assets: Fetcher, day: string): Promise<string|null> {
  if (url.pathname==='/' && !shell.includes('/daily-archive/#')) return normalizeLinks(shell);
  // A fresh internal GET avoids a visitor's conditional headers producing a 304 without a body.
  const response = await assets.fetch(new Request(new URL('/',url)));
  const rows = response.ok ? stories(await response.text(),day) : [];
  if (url.pathname==='/') return frontPage(shell,day,rows);
  if (!rows.length) return null;
  if (url.pathname.startsWith('/news/')) {
    const row = rows.find(s=>permalink(day,s.rank)===url.pathname);
    return row ? bulletin(shell,day,rows,row) : null;
  }
  return bulletin(shell,day,rows);
}
