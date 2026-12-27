// 只保留网页真正用到的组件样式，守住整页 CSS + JS 不超过 20,000 字节
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { PurgeCSS } from "purgecss";
import { transform } from "lightningcss";
execSync("npx @tailwindcss/cli -i input.css -o full.css", { stdio: "inherit" });
const raw = `<html class="dark"><body><header><a><svg><path></path></svg></a><nav class="tabs"><a aria-current="true"><span></span></a></nav></header><main>
<section><h2><span></span></h2><div><article class="card" data-size="sm"><header><div><span class="badge" data-variant="secondary"></span><a></a><time></time></div><h3></h3></header>
<section><p><b></b></p></section><footer><p><b></b></p></footer></article></div></section></main><footer><a></a></footer></body></html>`;
const [{ css }] = await new PurgeCSS().purge({ content: [{ raw, extension: "html" }], css: ["full.css"], variables: true, keyframes: true, fontFace: true, safelist: ["dark"], blocklist: [/^(?!card$|badge$|tabs$|dark$)\.?(item|empty|label|field|accordion|table|btn)/] });
const { code } = transform({ filename: "ui.css", code: Buffer.from(css), minify: true });
writeFileSync("ui.css", code);
console.log(`ui.css ${code.length} bytes`);
