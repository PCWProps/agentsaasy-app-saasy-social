import test from "node:test";
import assert from "node:assert/strict";
import worker, { GravatarGrant } from "./worker.mjs";

function fixture() {
  const spaces = new Map();
  const env = {
    SOCIAL_ORIGIN: "https://app.agentsaasy.com", GRAVATAR_CLIENT_ID: "fixture",
    GRAVATAR_CLIENT_SECRET: "server-only", GRAVATAR_REDIRECT_URI: "https://gateway.test/callback",
    GRAVATAR_TOKEN_KEY: btoa("0".repeat(32)),
    GRANTS: {
      idFromName: id => id,
      get(id) {
        if (!spaces.has(id)) spaces.set(id, new Map());
        const storage = spaces.get(id);
        storage.put = storage.set;
        storage.deleteAll = storage.clear;
        return new GravatarGrant({ id, storage, blockConcurrencyWhile: f => f() }, env);
      }
    }
  };
  const call = (path, method = "GET", body, extra = {}) => worker.fetch(new Request("https://gateway.test" + path, {
    method, headers: { "x-pcw-gateway": "core-api-gateway", "x-pcw-user-id": "u",
      "x-pcw-tenant-id": "t", "x-pcw-workspace-id": "w", "x-pcw-session-id": "s",
      "x-pcw-tenant-status": "active", "content-type": "application/json", ...extra },
    body: JSON.stringify(body)
  }), env);
  const start = async () => {
    const res = await call("/connect", "POST");
    const url = new URL((await res.json()).authorization_url);
    assert.equal(url.origin, "https://public-api.wordpress.com");
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("scope[2]"), "gravatar-profile:manage");
    assert.equal(url.searchParams.has("client_secret"), false);
    return { code: "test-code", state: url.searchParams.get("state") };
  };
  return { call, start, spaces };
}

test("callback requires one state and code, sends no reflected payload or tokens", async () => {
  const { call, start } = fixture();
  const { state } = await start();
  assert.equal((await call("/callback")).status, 400);
  assert.equal((await call("/callback?code=x&state="+state+"&state="+state)).status, 400);
  const res = await call("/callback?code=example-code&state="+state);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  const html = await res.text();
  assert.doesNotMatch(html, /example-code|server-only/);
  assert.ok(html.includes('}, "https://app.agentsaasy.com");'));
});

test("isolates, encrypts and unlinks a grant and limits the PATCH payload", async t => {
  const { call, start, spaces } = fixture();
  const provider = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.redirect, "manual");
    if (url.endsWith("/token")) {
      assert.equal(init.body.get("client_secret"), "server-only");
      assert.equal(init.body.get("code"), "test-code");
      return Response.json({access_token:"user-token"});
    }
    assert.equal(url, "https://api.gravatar.com/v3/me/profile");
    assert.equal(init.headers.authorization, "Bearer user-token");
    if (init.method === "PATCH") assert.deepEqual(JSON.parse(init.body), {description:""});
    return Response.json({display_name:"Test", contact_email:"hidden", access_token:"hidden"});
  });
  const data = await start();
  for (const field of ["session","workspace","tenant","user"]) {
    assert.equal((await call("/complete","POST",data,{["x-pcw-"+field+"-id"]:"other"})).status,400);
  }
  assert.equal((await call("/complete","POST",data)).status,204);
  assert.equal((await call("/complete","POST",data)).status,400);
  assert.equal(provider.mock.callCount(),1);
  const sealed = spaces.values().next().value.get("grant");
  assert.ok(sealed.sealed instanceof ArrayBuffer);
  assert.equal((await call("/profile","GET",undefined,{"x-pcw-user-id":"other"})).status,409);
  assert.deepEqual(await (await call("/profile")).json(),{display_name:"Test"});
  for (const body of [{},{email:"x"},{display_name:123},{description:"x".repeat(17000)}]) {
    assert.equal((await call("/profile","PATCH",body)).status,400);
  }
  assert.equal((await call("/profile","PATCH",{description:""})).status,200);
  assert.equal((await call("/connection","DELETE")).status,204);
  assert.equal((await call("/profile")).status,409);
  assert.equal(provider.mock.callCount(),3);
});

test("denies missing or pending identity, expired state and provider errors", async t => {
  const { call, start, spaces } = fixture();
  assert.equal((await call("/connect","POST",undefined,{"x-pcw-tenant-status":"pending"})).status,403);
  assert.equal((await call("/profile","GET",undefined,{"x-pcw-gateway":""})).status,403);
  const data = await start();
  spaces.values().next().value.get("pending").expires = 0;
  const provider = t.mock.method(globalThis, "fetch", async () => new Response("sensitive", {status:400}));
  assert.equal((await call("/complete","POST",data)).status,400);
  assert.equal(provider.mock.callCount(),0);
  const res = await call("/complete","POST",await start());
  assert.equal(res.status,400);
  assert.doesNotMatch(await res.text(), /sensitive/);
  assert.equal(provider.mock.callCount(),1);
});

test("handles contact visibility and scoped avatar operations without arbitrary forwarding", async t => {
  const {call,start} = fixture();
  const hash = "f".repeat(64);
  const send = t.mock.method(globalThis,"fetch",async (url,init) => {
    if (url.endsWith("/token")) return Response.json({access_token:"grant"});
    assert.equal(init.headers.authorization,"Bearer grant");
    assert.ok(url.startsWith("https://api.gravatar.com/v3/me/"));
    if (url.includes("associated-email")) return Response.json({associated:true});
    if (url.endsWith("/email") || init.method === "DELETE") return new Response(null,{status:204});
    if (url.endsWith("/profile")) return Response.json({section_visibility:{hidden_contact_info:true},sensitive:"hidden"});
    if (init.method === "GET") return Response.json([{image_id:"abc", extra:true}]);
    return Response.json({image_id:"abc",rating:"G",extra:true});
  });
  await call("/complete","POST",await start());
  assert.deepEqual(await (await call("/profile","PATCH",{hidden_contact_info:true})).json(),{section_visibility:{hidden_contact_info:true}});
  assert.equal((await call("/profile","PATCH",{hidden_contact_info:"false"})).status,400);
  assert.deepEqual(await (await call("/avatars")).json(),[{image_id:"abc"}]);
  assert.equal((await call("/avatars/abc","PATCH",{rating:"bad"})).status,400);
  assert.equal((await call("/avatars/abc","PATCH",{rating:"G",alt_text:"Profile"})).status,200);
  assert.equal((await call("/avatars","POST",{data:"no"})).status,415);
  assert.equal((await call("/associated-email?email_hash="+hash)).status,200);
  assert.equal((await call("/avatars/abc/email","POST",{email_hash:hash})).status,204);
  assert.equal((await call("/avatars/abc","DELETE")).status,204);
  assert.equal((await call("/other")).status,404);
  assert.equal(send.mock.callCount(),7);
});
