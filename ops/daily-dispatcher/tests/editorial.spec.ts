import {env} from "cloudflare:test";
import {expect,it} from "vitest";
import {editorialRoute,verified} from "../src/editorial";

const empty={at:Date.now(),number:0,id:0,home:"<!doctype html>intro",page:""};
it("checks the exact signed bytes and a bounded timestamp",async()=>{
  const pair=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]) as CryptoKeyPair;
  const raw=new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey) as ArrayBuffer);
  for(const age of [0,300000]){
    const body=JSON.stringify({...empty,at:Date.now()-age});
    const sig=btoa(String.fromCharCode(...Array.from(new Uint8Array(await crypto.subtle.sign("Ed25519",pair.privateKey,new TextEncoder().encode(body))))));
    expect(Boolean(await verified(body,sig,raw))).toBe(age===0);
    expect(await verified(body+" ",sig,raw)).toBeNull();
    expect(await verified(body,sig)).toBeNull();
  }
});
it("serves one homepage before and after approval, with isolated article IDs",async()=>{
  const gate=env.RECOVERY_GATE.getByName("editorial-v1");
  const get=(path:string)=>editorialRoute(new Request("https://xiyu.news"+path),env);
  expect(await gate.acceptEdition(empty)).toBe(true);
  expect(await (await get("/"))?.text()).toBe(empty.home);
  for (const path of ["/read","/read/","/index.html"]) {
    const old=await get(path+"?ref=a");
    expect(old?.status).toBe(308);
    expect(old?.headers.get("Location")).toBe("https://xiyu.news/?ref=a");
  }
  expect((await get("/read/9/"))?.status).toBe(404);
  const first={...empty,number:1,id:9,home:"first",page:"article"};
  expect(await gate.acceptEdition({...first,number:2})).toBe(false);
  expect(await gate.acceptEdition(first)).toBe(true);
  expect(await gate.acceptEdition(first)).toBe(true);
  expect(await gate.acceptEdition({...first,page:"changed"})).toBe(false);
  expect(await gate.acceptEdition(empty)).toBe(false);
  expect(await (await get("/"))?.text()).toBe("first");
  expect(await (await get("/read/9/"))?.text()).toBe("article");
});

it("uses public story bodies and references in the signed layout without exposing a draft ID",async()=>{
  const day="2026-12-21";
  const home=`<!doctype html><title>new</title><link rel="canonical" href="https://xiyu.news/read/">
<style></style><header>new site</header><div class="navline"></div>
<div id="front"><a href="/daily-archive/#zh-${day}-item-2">second</a></div>
<p hidden id="none"></p><footer>new footer</footer>`;
  const html="old site"+[1,2].map(rank=>`<article class="digest-item core-story" data-content-revision="rev${rank}" id="zh-${day}-item-${rank}">
<h2>Title ${rank}</h2><div class="story-body"><p>published body ${rank}</p>
<a class="source-link" href="https://example.com/">Source</a></div></article>`).join("");
  const assets={fetch:async (req: Request)=>{
    expect(req.method).toBe("GET"); expect(req.headers.has("If-None-Match")).toBe(false);
    return new Response(html);
  }} as Fetcher;
  const gate=env.RECOVERY_GATE.getByName("public-news-test");
  const RECOVERY_GATE={getByName:()=>gate} as unknown as Env["RECOVERY_GATE"];
  const get=async(path:string,method="GET")=> (await editorialRoute(
    new Request("https://xiyu.news"+path,{method,headers:{"If-None-Match":"stale"}}),
    {...env,RECOVERY_GATE,ASSETS:assets,SITE_EDITION_DATE:day}))!;
  expect(await gate.acceptEdition({...empty,home})).toBe(true);
  const page=await (await get("/")).text();
  expect(page).toContain('href="https://xiyu.news/"');
  expect(page).not.toContain('/daily-archive/#');
  for(const rank of [1,2]){
    const path="/news/"+day+"/"+rank+"/";
    expect(page.split('href="'+path+'"')).toHaveLength(2);
    const story=await (await get(path)).text();
    expect(story).toContain("new site");
    expect(story).not.toContain("old site");
    expect(story).toContain("published body "+rank);
    expect(story).toContain('href="https://example.com/"');
    expect(story).not.toContain("published body "+(3-rank));
    expect((await get(path,"HEAD")).body).toBeNull();
  }
  expect((await get("/daily-archive/")).headers.get("location")).toBe("https://xiyu.news/2026/12/21/summary-zh");
  const digest=await (await get("/2026/12/21/summary-zh")).text();
  expect(digest).toContain('data-latest-edition-date="'+day+'"');
  expect(digest).toContain('id="zh-'+day+'-item-1"');
  expect(digest).toContain('data-content-revision="rev2"');
  for (const path of ["/read/2/","/news/"+day+"/3/","/news/2026-12-20/1/"]) {
    expect((await get(path)).status).toBe(404);
  }
});
