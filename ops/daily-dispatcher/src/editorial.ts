import {newsPage, normalizeLinks} from "./news";
// Only the verification key is public. The signing key never leaves the editor host.
const keyHex = "a8114e6d96c6c758524613728a7ff36482cc711eb22b0f5faf1689e99e2c81e0";
const publicKey = Uint8Array.from(keyHex.match(/../g)!, h => parseInt(h, 16));
const encoder = new TextEncoder();
const noStore = {"Cache-Control":"no-store"};

export interface Edition {
  at: number;
  number: number;
  id: number;
  home: string;
  page: string;
}

export async function verified(body: string, signature: string, raw: Uint8Array<ArrayBuffer> = publicKey): Promise<Edition | null> {
  if (!/^[A-Za-z0-9+/]{86}==$/.test(signature)) return null;
  const key = await crypto.subtle.importKey("raw", raw, "Ed25519", false, ["verify"]);
  const bytes = Uint8Array.from(atob(signature), c => c.charCodeAt(0));
  if (!await crypto.subtle.verify("Ed25519", key, bytes, encoder.encode(body))) return null;
  try {
    const item = JSON.parse(body) as Edition;
    if (!Number.isSafeInteger(item.at) || Math.abs(Date.now()-item.at)>120000 ||
      !Number.isSafeInteger(item.id) || item.id<0 || !Number.isSafeInteger(item.number) ||
      item.number<0 || (item.number===0)!==(item.id===0) ||
      typeof item.home!=="string" || !item.home.startsWith("<!doctype html>") ||
      typeof item.page!=="string" || (item.id ? !item.page.startsWith("<!doctype html>") : item.page!=="")) return null;
    return item;
  } catch { return null; }
}

export async function editorialRoute(request:Request, env:Env & {ASSETS?:Fetcher; SITE_EDITION_DATE?:string}):Promise<Response|null> {
  const url=new URL(request.url), path=url.pathname;
  if (path==="/internal/editorial") {
    if (request.method!=="POST" || url.hostname!=="xiyu.news") return new Response(null,{status:404});
    const size=Number(request.headers.get("Content-Length") || 0);
    if (size<=0 || size>1500000) return new Response(null,{status:413});
    const item=await verified(await request.text(),request.headers.get("X-Editorial-Signature") || "");
    if (!item) return new Response(null,{status:403,headers:noStore});
    const ok=await env.RECOVERY_GATE.getByName("editorial-v1").acceptEdition(item);
    return Response.json({ok,id:item.id,number:item.number},{status:ok?200:409,headers:noStore});
  }
  const day=env.SITE_EDITION_DATE;
  const dated=day ? "/"+day.replaceAll("-","/")+"/summary-zh" : "";
  const match=/^\/read\/([1-9][0-9]{0,15})\/?$/.exec(path);
  const alias=["/read","/read/","/index.html"].includes(path);
  const archive=["/daily-archive","/daily-archive/"].includes(path);
  const issue=dated && [dated,dated+"/",dated+".html"].includes(path);
  if (!alias && !archive && !issue && path!=="/" && !match && !path.startsWith("/news/")) return null;
  if (!["HEAD","GET"].includes(request.method)) return new Response(null,{status:405});
  if (alias || (archive && dated)) {
    url.pathname=alias ? "/" : dated;
    return Response.redirect(url.href,308);
  }
  const id=match ? Number(match[1]) : 0;
  const page=await env.RECOVERY_GATE.getByName("editorial-v1").editionPage(id);
  if (!page && path==="/") return null;
  const html=page && (id ? normalizeLinks(page) : day && env.ASSETS
    ? await newsPage(url,page,env.ASSETS,day) : path==="/" ? normalizeLinks(page) : null);
  if (!html) return new Response("页面不存在",{status:404,headers:noStore});
  return new Response(request.method==="HEAD"?null:html,{headers:{
    "Content-Type":"text/html; charset=utf-8", "Cache-Control":"public, max-age=0, must-revalidate",
    "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Xiyu-Reader":"editorial"
  }});
}
