import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("./host.mjs",import.meta.url),"utf8")
  .replace(/^import (\w+) from .*;$/gm,'const $1="fixture";');
const {default:host}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
const origin="https://app.agentsaasy.com", base="/social/gravatar";
const headers={"cf-access-jwt-assertion":"fixture","x-social-editor":"1",origin};
const call=(url,env={},method="GET",extra={})=>host.fetch(new Request(origin+url,{method,headers:{...headers,...extra}}),env);
test("requires Access and confines all sections to the editor",async()=>{
  for(const page of ["","about","avatars","verified-accounts","wallet","links","interests","photos","email-signature","ai-profile","smart-redirects","card","design","settings","callback?state=foo"]){
    const r=await call(base+"/"+page);
    assert.equal(r.status,200);
    assert.equal(r.headers.get("referrer-policy"),"no-referrer");
  }
  assert.equal((await call(base)).status,200);
  assert.equal((await call(base,{},"GET",{"cf-access-jwt-assertion":""})).status,401);
  for(const path of ["/","/social","/social/gravatarx",base+"/unknown"])assert.equal((await call(path)).status,404);
});
test("rejects cross-origin writes and binds sealed sessions to the Access assertion",async()=>{
  const env={SESSION_KEY:btoa("1".repeat(32)),AUTH:{fetch:async()=>Response.json({access_token:"internal-token",tenant_status:"active"})},
    GATEWAY:{fetch:async(url,options)=>Response.json({ok:options.headers.authorization==="Bearer internal-token"})}};
  const path=base+"/api/session";
  assert.equal((await call(path,env,"POST",{origin:"https://elsewhere.example"})).status,403);
  const session=await call(path,env,"POST");
  const cookie=session.headers.get("set-cookie");
  assert.equal(session.status,204);
  assert.match(cookie,/Secure; HttpOnly; SameSite=Lax/);
  assert.doesNotMatch(cookie,/internal-token/);
  const profile=base+"/api/profile";
  assert.equal((await call(profile,env,"GET",{cookie,"cf-access-jwt-assertion":"another"})).status,401);
  assert.deepEqual(await (await call(profile,env,"GET",{cookie})).json(),{ok:true});
  assert.equal((await call(base+"/api/private",env,"GET",{cookie})).status,404);
});
test("uses introspected identity for Ask and sends no browser credentials",async()=>{
  const env={SESSION_KEY:btoa("2".repeat(32)),AUTH:{fetch:async url=>Response.json(url.endsWith("introspect")?{sub:"member"}:{access_token:"internal",tenant_status:"active"})},
    ASK:{fetch:async(url,options)=>Response.json(options.headers)}};
  const cookie=(await call(base+"/api/session",env,"POST")).headers.get("set-cookie");
  const ask=size=>call(base+"/api/ask",env,"POST",{cookie,"content-length":String(size),"x-saasy-principal":"wrong"});
  assert.equal((await ask(8193)).status,413);
  assert.deepEqual(await (await ask(20)).json(),{"content-type":"application/json","x-saasy-principal":"member"});
});
test("denied members get no session, Ask access or payment bypass",async()=>{
  const env={SESSION_KEY:btoa("2".repeat(32)),AUTH:{fetch:async()=>new Response(null,{status:403})}};
  const session=await call(base+"/api/session",env,"POST");
  assert.equal(session.status,403);
  assert.equal(session.headers.has("set-cookie"),false);
  assert.equal((await call(base+"/api/ask",env,"POST",{"x-tenant-id":"paid"})).status,401);
  assert.equal((await call(base+"/assets/hero.webm",env)).status,404);
});
