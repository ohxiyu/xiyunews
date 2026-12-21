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
it("serves an isolated landing, then atomically exposes only approved editions",async()=>{
  const gate=env.RECOVERY_GATE.getByName("editorial-v1");
  const get=(path:string)=>editorialRoute(new Request("https://xiyu.news"+path),env);
  expect(await gate.acceptEdition(empty)).toBe(true);
  expect(await get("/")).toBeNull();
  expect(await (await get("/read/"))?.text()).toBe(empty.home);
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
