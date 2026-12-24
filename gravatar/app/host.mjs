import html from "./index.html";
import css from "./style.css";
import editor from "./client.txt";
const base="/social/gravatar", origin="https://app.agentsaasy.com";
const pages=new Set(["","about","avatars","verified-accounts","wallet","links","interests","photos","email-signature","ai-profile","smart-redirects","card","design","settings","callback"]);
const security={
  "content-security-policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' https://gravatar.com https://*.gravatar.com https://*.wp.com blob:; media-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
  "referrer-policy":"no-referrer","x-content-type-options":"nosniff","cache-control":"no-store"
};
function reply(data,status=200,headers={}) {
  return new Response(data,{status,headers:{...security,"content-type":"application/json",...headers}});
}
const fail=(status,code)=>reply(JSON.stringify({error:{code}}),status);
const encode=data=>btoa(String.fromCharCode(...new Uint8Array(data)));
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const bytes=s=>new TextEncoder().encode(s);
const name="__Host-saasy-gravatar";
const cookie=(v,age)=>name+"="+v+"; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age="+age;
const check=(env,token)=>env.AUTH.fetch("https://pcwprops-auth.internal/v1/auth/token/introspect",{
  method:"POST",headers:{authorization:"Bearer "+token,"x-pcw-resource":"social:gravatar"}
});
async function api(request,env,url,path,assertion) {
  if(request.headers.get("x-social-editor")!=="1" ||
    (request.method!=="GET" && request.headers.get("origin")!==origin))return fail(403,"origin_denied");
  const key=await crypto.subtle.importKey("raw",decode(env.SESSION_KEY),"AES-GCM",false,["encrypt","decrypt"]);
  const cipher=iv=>({name:"AES-GCM",iv,additionalData:bytes(assertion)});
  const raw=request.headers.get("cookie")?.split(/; */).find(x=>x.startsWith(name+"="))?.slice(name.length+1);
  let token;
  if(raw) {
    try {
      const [iv,data]=raw.split(".");
      token=new TextDecoder().decode(await crypto.subtle.decrypt(cipher(decode(iv)),key,decode(data)));
    } catch { token=null; }
  }
  if(path==="session" && request.method==="POST"){
    if(token && (await check(env,token)).ok)return reply(null,204);
    const r=await env.AUTH.fetch("https://pcwprops-auth.internal/v1/auth/exchange/social",{
      method:"POST",headers:{"cf-access-jwt-assertion":assertion}
    });
    if(!r.ok)return fail(r.status,r.status===403?"membership_required":"sign_in_required");
    const data=await r.json();
    if(!data.access_token||data.tenant_status!=="active")return fail(403,"membership_required");
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const sealed=await crypto.subtle.encrypt(cipher(iv),key,bytes(data.access_token));
    return reply(null,204,{"set-cookie":cookie(encode(iv)+"."+encode(sealed),870)});
  }
  if(!token)return fail(401,"session_expired");
  if(path==="logout"&&request.method==="POST"){
    await env.AUTH.fetch("https://pcwprops-auth.internal/v1/auth/logout",{method:"POST",headers:{authorization:"Bearer "+token}});
    return reply(null,204,{"set-cookie":cookie("",0)});
  }
  if(path==="ask" && request.method==="POST"){
    const res=await check(env,token);
    if(!res.ok)return fail(res.status,"access_required");
    if(!request.headers.get("content-length")||Number(request.headers.get("content-length"))>8192)return fail(413,"question_too_long");
    const claims=await res.json();
    const ans=await env.ASK.fetch("https://assistant.internal/ask",{
      method:"POST",headers:{"x-saasy-principal":claims.sub,"content-type":"application/json"},body:request.body
    });
    return reply(ans.body,ans.status);
  }
  if(!/^(connect|complete|profile|connection|associated-email|avatars(\/[a-f0-9]{1,64}(\/email)?)?)$/.test(path))
    return fail(404,"invalid_path");
  const service=await env.GATEWAY.fetch("https://gateway.internal/v1/agentsaasy/social/gravatar/"+path+url.search,{
    method:request.method,headers:{authorization:"Bearer "+token,"content-type":request.headers.get("content-type")||"application/json"},
    body:request.body,redirect:"manual"
  });
  return reply(service.body,service.status);
}
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if(url.origin!==origin || !(url.pathname===base || url.pathname.startsWith(base+"/")))return fail(404,"page_not_found");
    const path=url.pathname.slice(base.length+1).replace(/\/$/,"");
    const assertion=request.headers.get("cf-access-jwt-assertion");
    if(!assertion)return fail(401,"access_required");
    try {
      if(path.startsWith("api/"))return await api(request,env,url,path.slice(4),assertion);
      if(request.method!=="GET" && request.method!=="HEAD")return fail(405,"read_only");
      if(pages.has(path))return reply(html,200,{"content-type":"text/html; charset=utf-8"});
      if(path==="app.js")return reply(editor,200,{"content-type":"text/javascript; charset=utf-8"});
      if(path==="style.css")return reply(css,200,{"content-type":"text/css; charset=utf-8"});
      if(/^assets\/(hero\.webm|head\.webp|guide\.webp|brand\.webp|widget\.js)$/.test(path)){
        return env.ASK.fetch("https://assistant.internal/"+path.substring(7));
      }
      return fail(404,"page_not_found");
    } catch {return fail(503,"service_unavailable")}
  }
};
