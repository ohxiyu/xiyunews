// 分享面板：第一次点分享时才加载。分享图在读者的浏览器里画，不上传。
import qrcode from "./qr.js";

const W = 1080, PAD = 88, INNER = W - PAD * 2, FONT = 'Geist,-apple-system,BlinkMacSystemFont,"PingFang SC","Hiragino Sans GB","Noto Sans SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif';
const $ = (html) => Object.assign(document.createElement("template"), { innerHTML: html }).content.firstElementChild;
const words = "Segmenter" in Intl ? new Intl.Segmenter("zh", { granularity: "word" }) : null;
const CSS = `
.sheet{width:min(400px,calc(100vw - 28px));max-height:calc(100dvh - 28px);margin:auto;padding:0;border:0;border-radius:14px;background:var(--card);color:var(--foreground);box-shadow:0 0 0 1px var(--border),0 20px 50px rgb(0 0 0/.25)}
.sheet[open]{display:flex;flex-direction:column}.sheet::backdrop{background:rgb(0 0 0/.45)}
.sheet header{display:flex;align-items:center;justify-content:space-between;padding:10px 8px 10px 16px;font-size:14px}.sheet b{font-weight:600}
.sheet button,.acts a{display:flex;align-items:center;justify-content:center;gap:5px;height:40px;border-radius:9px;background:var(--secondary);font-size:14px;font-weight:500;cursor:pointer}.sheet button:hover,.acts a:hover{background:color-mix(in srgb,var(--secondary) 85%,var(--foreground))}
.sheet header button{width:36px;height:36px;background:none}
.shot{flex:1;min-height:200px;overflow:auto;background:var(--muted);padding:16px}.shot img{display:block;width:100%;border-radius:6px;box-shadow:0 1px 6px rgb(0 0 0/.14)}.shot img:not([src]){visibility:hidden}
.acts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:12px 16px 0}.sheet .xi{width:13px;height:13px;stroke:none}.sheet .main{background:var(--primary);color:var(--primary-foreground)}.sheet .main:hover{background:var(--primary);opacity:.85}.sheet .main:disabled{opacity:.5}
.sheet p{min-height:32px;padding:6px 16px 8px;text-align:center;font-size:12px;color:var(--muted-foreground)}`;
let box, now;

/** 从卡片上读出这条新闻，页面上写什么图上就是什么。 */
function read(card) {
  const text = (el) => el.innerText.replace(/\s+/g, " ").trim();
  if (!card.querySelector(".meta")) {
    // 滚动新闻：没有自己的长期网址，链接给原文，二维码回首页。全文不公开，图上最多放 140 字的摘要
    const link = card.querySelector("footer a"), whole = card.querySelector("p")?.innerText.trim() ?? "", cut = whole.slice(0, 140), end = Math.max(...["。", "！", "？", ". "].map((mark) => cut.lastIndexOf(mark)));
    const body = whole.length <= 145 ? whole : end > 45 ? cut.slice(0, end + 1) : cut + "…";
    return {
      title: text(card.querySelector("h3")), section: text(card.querySelector("time")), source: text(link).replace(/ 原文$/, ""),
      body: body.split(/\n+/).filter(Boolean), notes: [], url: link.href, scan: "https://xiyu.news/", date: card.dataset.date,
    };
  }
  return {
    title: text(card.querySelector("h1,h3")), section: text(card.querySelector(".badge")), source: text(card.querySelector(".meta>:nth-child(2)")),
    body: [...card.querySelectorAll(":scope>section p,:scope>section li")].map(text).filter(Boolean),
    notes: [...card.querySelectorAll(":scope>footer p")].map((p) => { const name = p.querySelector("b"); return [text(name), text(p).slice(text(name).length).trim()]; }),
    url: new URL(card.querySelector(".share").getAttribute("href"), "https://xiyu.news").href, date: card.dataset.date,
  };
}

/** 断行：英文、数字按整词，标点不放行首。标题能在逗号处断开就在那里断，否则避免最后一行太短。 */
function wrap(c, text, width, byWord) {
  const parts = (byWord && words ? [...words.segment(text)].map((s) => s.segment) : text.match(/[A-Za-z0-9.,%$+\-/]+|\s|./gu)) || [];
  const lines = [""];
  for (const part of parts) {
    const line = lines.at(-1);
    if (line && c.measureText(line + part.trimEnd()).width > width && !/^[，。、；：！？）》」”’%,.!?]/.test(part)) lines.push(part.trimStart());
    else lines[lines.length - 1] = line + part;
  }
  return lines.map((l) => l.trim()).filter(Boolean);
}
function balance(c, text) {
  const lines = wrap(c, text, INNER, true);
  const halves = text.split(/(?<=[，：；])/);
  if (lines.length > 1 && halves.length === lines.length && halves.every((h) => c.measureText(h).width <= INNER)) return halves;
  for (let w = INNER; lines.length > 1 && w > INNER * 0.6; w -= 20) {
    const next = wrap(c, text, w, true);
    if (next.length > lines.length) break;
    if (c.measureText(next.at(-1)).width > w * 0.45) return next;
  }
  return lines;
}

async function logo(color) {
  const svg = document.querySelector(".name svg").cloneNode(true);
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const [, , w, h] = svg.getAttribute("viewBox").split(" "); svg.setAttribute("width", w); svg.setAttribute("height", h); svg.style.color = color;
  const img = new Image();
  img.src = "data:image/svg+xml," + encodeURIComponent(svg.outerHTML);
  await img.decode();
  return img;
}

async function draw(s) {
  await Promise.all(["600 60px Geist", "400 38px Geist"].map((f) => document.fonts.load(f).catch(() => {})));
  const canvas = document.createElement("canvas"), c = canvas.getContext("2d"), font = (size, weight = 400) => (c.font = `${weight} ${size}px ${FONT}`);
  const steps = []; let y = PAD;
  const put = (lines, size, height, color, weight) => {
    for (const line of lines) { const at = y + height / 2; steps.push(() => { font(size, weight); c.fillStyle = color; c.fillText(line, PAD, at); }); y += height; }
  };
  const [, month, day] = s.date.split("-").map(Number);
  put([`${month} 月 ${day} 日  ${s.section}`], 32, 44, "#1f5aa6", 500); y += 28;
  font(66, 600); put(balance(c, s.title), 66, 90, "#141414", 600); y += 32;
  for (const p of s.body) { font(38); put(wrap(c, p, INNER), 38, 64, "#2f2e2b"); y += 16; }
  for (const [name, p] of s.notes) {
    y += 16; font(32); const lines = wrap(c, name + "  " + p, INNER), first = y + 27;
    put(lines, 32, 54, "#66655f");
    steps.push(() => { font(32, 500); c.fillStyle = "#f4f3ef"; c.fillRect(PAD, first - 26, c.measureText(name).width, 52); c.fillStyle = "#141414"; c.fillText(name, PAD, first); });
  }
  y += 24; put(["来源：" + s.source], 28, 44, "#7a7973"); y += 64;
  const foot = 232, height = Math.max(y + foot, 1080), top = height - foot;
  canvas.width = W; canvas.height = height; c.textBaseline = "middle";
  c.fillStyle = "#f4f3ef"; c.fillRect(0, 0, W, height);
  for (const step of steps) step();
  c.fillStyle = "#f7931a"; c.fillRect(0, top, W, foot);
  const name = await logo("#121212"); c.drawImage(name, PAD, top + 40, 320, 320 * name.height / name.width);
  font(30); c.fillStyle = "#4a3008"; c.fillText("@ohxiyu", PAD, top + 164);
  // 微信里图片不能点，扫码回到这条新闻，滚动新闻是回首页
  const qr = qrcode(0, "M"); qr.addData(s.scan ?? s.url); qr.make();
  const n = qr.getModuleCount(), cell = Math.floor(148 / n), size = cell * n, x0 = W - PAD - size - 14, y0 = top + (foot - size) / 2;
  c.fillStyle = "#fff"; c.beginPath(); c.roundRect(x0 - 14, y0 - 14, size + 28, size + 28, 12); c.fill();
  c.fillStyle = "#141414";
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) c.fillRect(x0 + k * cell, y0 + r * cell, cell, cell);
  font(26); c.fillStyle = "#4a3008"; c.textAlign = "right"; c.fillText("扫码看更多", x0 - 36, top + foot / 2); c.textAlign = "left";
  return new Promise((done) => canvas.toBlob(done, "image/png"));
}

function build() {
  box = $(`<dialog class="sheet" aria-labelledby="sheet-t"><header><b id="sheet-t">分享这条新闻</b><button type="button" data-do="close" aria-label="关闭"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>
<div class="shot"><img alt=""></div><div class="acts"><button type="button" class="main" data-do="image">复制图片</button><a target="_blank" rel="noopener" aria-label="发到 X">发到<svg class="xi" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z"/></svg></a><button type="button" data-do="link">复制链接</button></div><p role="status"></p></dialog>`);
  document.head.append($(`<style>${CSS}</style>`));
  document.body.append(box);
  const say = (text) => (box.querySelector("p").textContent = text);
  const act = {
    close: () => box.close(),
    async image() {
      if (now.share) return navigator.share({ files: [now.file], text: now.title + "\n" + now.url });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": now.blob })]);
      say("图片已复制，可以直接粘贴");
    },
    async link() { await navigator.clipboard.writeText(now.url); say("链接已复制"); },
  };
  box.addEventListener("click", async (e) => {
    if (e.target === box) return box.close();
    const name = e.target.closest("[data-do]")?.dataset.do;
    if (!name) return;
    try { await act[name](); } catch (error) {
      if (error.name !== "AbortError") say(name === "link" ? now.url : "没有复制成功，请长按或右键图片保存");
    }
  });
}

export async function share(card) {
  if (!box) build();
  const story = read(card), img = box.querySelector("img"), main = box.querySelector(".main");
  box.querySelector("p").textContent = ""; box.querySelector(".acts a").href = "https://x.com/intent/post?" + new URLSearchParams({ text: story.title, url: story.url });
  img.removeAttribute("src"); main.disabled = true;
  box.showModal();
  const blob = await draw(story), file = new File([blob], `xiyu.news-${story.date}.png`, { type: "image/png" });
  now = { ...story, blob, file, share: matchMedia("(pointer:coarse)").matches && !!navigator.canShare?.({ files: [file] }) };
  if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
  img.src = img.dataset.url = URL.createObjectURL(blob); img.alt = "分享图：" + story.title;
  main.textContent = now.share ? "分享到…" : "复制图片"; main.disabled = false;
}
