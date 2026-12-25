import {mountAsk} from "./assets/widget.js";
const base="/social/gravatar", $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,k=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[k]));
const link=s=>{try{const u=new URL(s);return u.protocol==="https:"?esc(u.href):""}catch{return ""}};
const img=s=>{const u=link(s);return u && /(^|\.)(gravatar\.com|wp\.com)$/.test(new URL(u).hostname)?u:""};
const icon=n=>'<svg aria-hidden="true"><use href="#i-'+n+'"/></svg>';
const sections=[
 ["about","About","circle-user-round"],["avatars","Avatars","scan-face"],["verified-accounts","Verified accounts","badge-check"],["links","Links","link"],["interests","Interests","heart"],["photos","Photos","images"],["wallet","Wallet","wallet"],
 ["design","Design","palette"],["email-signature","Email signature","signature"],["ai-profile","AI profile","sparkles"],["smart-redirects","Smart redirects","signpost"],["card","Card & QR","id-card"],["settings","Account settings","settings"]
];
const descriptions={
 "verified-accounts":"Review connected identities. Gravatar handles verification with each provider.",
 links:"Review the destinations on your profile. Add, remove or reorder them on Gravatar.",
 interests:"Manage the topics people see on your profile.",
 photos:"Your public gallery is separate from the avatar library. Add or remove gallery images on Gravatar.",
 wallet:"Review payment destinations. Add, verify or remove them securely on Gravatar.",
 design:"Preview your header and brand color. Edit the theme and layout on Gravatar.",
 "email-signature":"Copy a plain-text signature from your profile or customize a formatted version on Gravatar.",
 "ai-profile":"Control the profile information you share with AI tools in Gravatar’s own settings.",
 "smart-redirects":"Manage where visitors land when they follow your Gravatar links.",
 card:"Share your public profile by link or QR code. Manage your digital card on Gravatar.",
 settings:"Manage this connection separately from your Gravatar account and its domain and privacy settings."
};
const names={display_name:"Display name",first_name:"First name",last_name:"Last name",description:"About me",job_title:"Job title",company:"Company",location:"Location",pronouns:"Pronouns",pronunciation:"Name pronunciation",contact_email:"Contact email",cell_phone:"Mobile number"};
let page=location.pathname.slice(base.length+1).replace(/\/$/,"")||"about",profile,original,draft={},avatars=[],targetHash="",busy=false,toastTime,openAsk;
const route=p=>p==="about"?base:base+"/"+p;
const title=()=>sections.find(s=>s[0]===page)?.[1]||"About";
const dirty=()=>!!profile&&Object.keys(draft).some(k=>draft[k]!==original[k]);
const toast=text=>{clearTimeout(toastTime);$("#toast").textContent=text;$("#toast").hidden=false;toastTime=setTimeout(()=>$("#toast").hidden=true,5500)};
const outbound=(href,text,cls="")=>link(href)?'<a rel="noopener noreferrer" target="_blank" class="'+cls+'" href="'+link(href)+'">'+esc(text)+icon("arrow-up-right")+'</a>':"";
const manager=p=>outbound("https://gravatar.com/profile"+(p==="settings"?"":"/"+p),"Open in Gravatar","btn");
const alertUser=(text,retry=true)=>{$("#notice").innerHTML='<div class="warning">'+esc(text)+(retry?'<button id="retry">Try again</button>':'')+'</div>';if($("#retry"))$("#retry").onclick=boot};
async function api(path,method="GET",data){
  const file=data instanceof File;
  const res=await fetch(base+"/api/"+path,{method,redirect:"error",headers:{"x-social-editor":"1","content-type":file?data.type:"application/json"},body:file?data:JSON.stringify(data)});
  if(res.status===204)return null;
  const result=await res.json().catch(()=>null);
  if(res.status===409 && path==="profile" && method==="GET")return null;
  if(!res.ok){
    const code=result?.error?.code||result?.error;
    const message=({membership_required:"You are signed in. This workspace needs a paid SaaSy Social add-on and Gravatar editing permission.",invalid_or_expired_state:"The sign-in link expired. Please reconnect Gravatar.",connect_gravatar:"Reconnect Gravatar to continue.",rate_limit:"Please wait a minute before asking again."})[code];
    const error=new Error(message||({400:"Review the fields and try again.",401:"Your session expired. Refresh the page to sign in again.",403:"Your account does not have permission for this action.",413:"This upload is too large.",429:"Too many requests. Wait a minute and try again.",502:"Gravatar could not complete your request."})[res.status]||"The service is unavailable. Please try again.");
    error.status=res.status;
    throw error;
  }
  return result;
}
async function run(task){
  if(busy)return;
  busy=true;document.body.setAttribute("aria-busy","true");
  try{await task()}catch(e){toast(e.message)}finally{busy=false;document.body.removeAttribute("aria-busy")}
}
function dockMenu(right){
  document.body.classList.toggle("menuRight",right);
  const pin=$("#pinNav");
  pin.setAttribute("aria-pressed",String(right));
  pin.textContent=right?"← Move left":"Pin right →";
}
function nav(){
  document.title=title()+" · Gravatar · SaaSy Social";
  $("#nav").innerHTML='<div class="navTitle"><h2>Gravatar</h2><button id="pinNav" type="button" aria-pressed="false">Pin right →</button></div>'+sections.map(([id,label,n],i)=>
    (i===0?'<small>Profile</small>':i===7?'<small>Presence</small>':i===12?'<hr>':'')+
    '<a href="'+route(id)+'" data-page="'+id+'" '+(page===id?'aria-current="page"':'')+'>'+icon(n)+label+'</a>').join("");
  let right=document.body.classList.contains("menuRight");
  try {right=localStorage.getItem("saasy.social.nav")==="right"}catch{}
  dockMenu(right);
  $("#pinNav").onclick=()=>{
    const next=!document.body.classList.contains("menuRight");
    dockMenu(next);
    try {localStorage.setItem("saasy.social.nav",next?"right":"left")}catch{}
  };
  $("#nav").classList.remove("expanded");$("#menu").setAttribute("aria-expanded","false");
}
function go(p){
  page=p;history.pushState({},"",route(p));render();scrollTo(0,0);
}
function previewSections(){
  const hidden=profile.section_visibility||{};
  const items=[
    ["verified-accounts","Verified accounts",(profile.verified_accounts||[]).filter(x=>!x.is_hidden).map(x=>outbound(x.url,x.service_label)).join(" ")],
    ["interests","Interests",summary("interests")],
    ["photos","Photos",summary("photos")],
    ["links","Links",summary("links")],
    ["wallet","Payment links",(profile.payments?.links||[]).map(x=>outbound(x.url,x.label||x.url)).join(" ")]
  ];
  return items.filter(([k,,body])=>body && body!=='<div class="gallery"></div>' && !hidden["hidden_"+k.replaceAll("-","_")])
    .map(([k,label,body])=>'<section class="peek"><a href="'+route(k)+'" data-page="'+k+'">'+esc(label)+icon("arrow-up-right")+'</a><div>'+body+'</div></section>').join("");
}
function profileCard(){
  const header=profile.header_image?.match(/https:\/\/[^'" )]+/)?.[0];
  return '<div class="profileCard panel"><div class="cover">'+(img(header)?'<img src="'+img(header)+'" alt="">':'')+'</div>'+
    '<div class="profileBody">'+(img(profile.avatar_url)?'<img class="portrait" src="'+img(profile.avatar_url)+'" alt="'+esc(profile.avatar_alt_text)+'">':'<div class="portrait fallback">'+icon("circle-user-round")+'</div>')+
    '<small>'+(dirty()?"Draft preview":"Profile preview")+'</small><h3>'+esc(draft.display_name||"Your name")+'</h3><p>'+esc([draft.job_title,draft.company].filter(Boolean).join(" · "))+'</p><p>'+esc([draft.pronouns,draft.location].filter(Boolean).join(" · "))+'</p><p class="bio">'+esc(draft.description)+'</p>'+outbound(profile.profile_url,"View public profile")+previewSections()+'</div></div>';
}
function socialScene(){
  const signals=["heart","badge-check","images","circle-user-round","link","id-card"];
  return '<figure class="scene" aria-hidden="true"><div class="sky"></div><div class="orbit">'+
    '<div class="beam"></div><div class="beam cross"></div><div class="platform"></div>'+
    '<img class="robot" src="'+base+'/assets/social.webp" alt="">'+
    signals.map(n=>'<span class="signal">'+icon(n)+'</span>').join("")+'</div></figure>';
}
function connectCard(){
  return '<article class="intro panel"><div><small>Gravatar &nbsp; / &nbsp; Setup</small><h1>Connect your<br>Gravatar profile</h1><p>Manage your public bio, profile photos and contact details from SaaSy Social.</p><button class="primary" id="connect">'+icon("link-2")+'Connect Gravatar</button><p class="caption">You’ll sign in with WordPress.com and choose whether to allow access.</p></div>'+socialScene()+'<button id="motion">Pause</button></article>';
}
function about(){
  let fields=Object.entries(names).map(([key,label])=>{
    const bio=key==="description";
    return (key==="contact_email"?'<div class="wide sub"><h3>Contact details</h3><p>Gravatar may omit hidden details. Blank fields stay unchanged unless edited.</p></div>':"")+
      '<label class="'+(bio||key==="display_name"||key==="pronunciation"?"wide":"")+'">'+label+
      (bio?'<textarea name="description" maxlength="4096" rows="5">'+esc(draft[key])+'</textarea>':'<input name="'+key+'" maxlength="4096" type="'+(key==="contact_email"?"email":key==="cell_phone"?"tel":"text")+'" value="'+esc(draft[key])+'">')+'</label>';
  }).join("");
  return '<form id="about" class="panel fields">'+fields+
    '<label class="wide">Contact visibility<select name="hidden_contact_info">'+(typeof draft.hidden_contact_info!=="boolean"?'<option value="">Keep current setting</option>':'')+'<option value="true" '+(draft.hidden_contact_info===true?'selected':'')+'>Hidden</option><option value="false" '+(draft.hidden_contact_info===false?'selected':'')+'>Public</option></select></label>'+
    '<div class="wide actions foot"><button type="button" id="discard">Discard</button><button type="submit" class="primary" id="save" '+(dirty()?"":"disabled")+'>'+icon("check")+'Save to Gravatar</button></div></form>';
}
function avatarPane(){
  return '<div class="panel box"><h3>Avatar library</h3><p>Upload a square PNG or JPEG up to 5 MB. Choose an address and assign an image when you’re ready.</p>'+
  '<label class="btn file">'+icon("upload")+'Upload image<input type="file" id="upload" accept="image/jpeg,image/png"></label><form id="email"><label>Use a different verified address<input type="email" placeholder="Primary email by default" autocomplete="off"></label><button>Check address</button></form><p id="address">Using your primary address</p><div id="library">Loading images…</div></div>';
}
function showImages(){
  if(!$("#library"))return;
  $("#library").innerHTML=avatars.map((a,i)=>'<article class="imageRow" data-index="'+i+'"><img src="'+img(a.image_url)+'" alt="'+esc(a.alt_text)+'"><div><label>Alt text<input maxlength="1000" value="'+esc(a.alt_text)+'"></label><label>Rating<select>'+["G","PG","R","X"].map(r=>'<option '+(a.rating===r?'selected':'')+'>'+r+'</option>').join("")+'</select></label><div class="actions"><button data-op="save">Save details</button><button data-op="use" '+(a.selected?'disabled':'')+'>'+(a.selected?'Selected':'Use avatar')+'</button><button class="danger icon" aria-label="Delete avatar" data-op="delete">'+icon("trash-2")+'</button></div></div></article>').join("")||"No avatars yet.";
}
async function images(){
  const hash=targetHash;
  const items=await api("avatars"+(hash?"?selected_email_hash="+hash:""));
  if(hash===targetHash && page==="avatars"){avatars=items;showImages()}
}
async function editImage(el){
  const row=el.closest(".imageRow"),a=avatars[row.dataset.index],op=el.dataset.op;
  const path="avatars/"+encodeURIComponent(a.image_id);
  if(op==="delete"){
    if(!confirm("Delete this avatar from Gravatar? Other sites may use this image. This cannot be undone."))return;
    await api(path,"DELETE");
  }else if(op==="use"){
    if(!(targetHash||profile.hash))throw new Error("Check a verified address first.");
    await api(path+"/email","POST",{email_hash:targetHash||profile.hash});
  }else await api(path,"PATCH",{alt_text:row.querySelector("input").value,rating:row.querySelector("select").value});
  toast("Avatar library updated.");
  const next=await api("profile");
  if(next){profile=next;preview()}
  await images();
}
function summary(section=page){
  const list=(arr,label)=>arr?.length?arr.map(x=>'<div class="line">'+(outbound(x.url,label(x))||esc(label(x)))+'</div>').join(""):"";
  const items=profile||{};
  const sig=[draft.display_name,[draft.job_title,draft.company].filter(Boolean).join(" | "),items.profile_url].filter(Boolean).join("\n");
  switch(section){
    case "verified-accounts":return list(items.verified_accounts,x=>x.service_label+(x.is_hidden?" · Hidden":""));
    case "links":return list(items.links,x=>x.label||x.url);
    case "interests":return (items.interests||[]).map(x=>'<span class="chip">'+esc(x.name)+'</span>').join("");
    case "wallet":return list(items.payments?.links,x=>x.label||x.url)+list(items.payments?.crypto_wallets,x=>x.label+" · "+x.address);
    case "photos":return '<div class="gallery">'+(items.gallery||[]).filter(x=>img(x.url)).map(x=>'<a target="_blank" rel="noopener noreferrer" href="'+img(x.url)+'"><img loading="lazy" alt="'+esc(x.alt_text)+'" src="'+img(x.url)+'"></a>').join("")+'</div>';
    case "design":return items.background_color?'<p>Background · '+esc(items.background_color)+'</p>':"";
    case "email-signature":return '<textarea aria-label="Signature draft" id="signature" rows="5">'+esc(sig)+'</textarea><button id="copySig">'+icon("copy")+'Copy signature</button>';
    case "card":return '<div class="qr">'+(/^[a-f0-9]{64}$/.test(items.hash)?'<img width="172" height="172" src="https://api.gravatar.com/v3/qr-code/'+items.hash+'?size=200" alt="Profile QR code">':'')+outbound(items.profile_url,items.profile_url)+'<button id="share">Copy link</button></div>';
    case "settings":return '<div class="actions"><button class="danger" id="unlink">Disconnect Gravatar</button></div>';
    default:return "";
  }
}
function preview(){if(profile&&$("#preview")){
    const y=$("#preview").scrollTop;
    $("#preview").innerHTML=profileCard();
    $("#preview").scrollTop=y;
  }}
function render(){
  nav();
  $("#state").textContent=profile?"Gravatar connected":"Gravatar setup";
  const heading='<div class="heading"><div><small>Gravatar</small><h1>'+title()+'</h1></div>'+(profile?'<button id="help">'+icon("sparkles")+'Ask SaaSy</button>':"")+'</div>';
  const alt='<div class="panel box"><p>'+esc(descriptions[page])+'</p>'+(profile?summary():"")+'<div class="foot">'+manager(page)+'</div></div>';
  $("#workspace").innerHTML=!profile?(page==="about"?connectCard():heading+(descriptions[page]?alt:'<p>Connect Gravatar to load your avatar library.</p>')+'<button class="primary" id="connect">Connect Gravatar</button>')+
    (page==="about"?'<div class="features">'+[["about","Edit your profile","Name, bio and contact preferences"],["avatars","Manage avatars","Images, ratings and email assignments"],["card","Share your card","Profile link and QR code"]].map(([id,n,d])=>'<a data-page="'+id+'" href="'+route(id)+'">'+icon(sections.find(s=>s[0]===id)[2])+'<b>'+n+'</b><span>'+d+'</span></a>').join("")+'</div>':""):
    heading+'<div class="columns"><div>'+(page==="about"?about():page==="avatars"?avatarPane():alt)+'</div><aside id="preview"></aside></div>';
  preview();
  if($("#about")){
    $("#about").oninput=e=>{
      const field=e.target;
      draft[field.name]=field.tagName==="SELECT"?(field.value===""?undefined:field.value==="true"):field.value;
      $("#save").disabled=!dirty();preview();
    };
    $("#about").onsubmit=e=>{e.preventDefault();run(async()=>{
      const changes=Object.fromEntries(Object.entries(draft).filter(([k,v])=>v!==original[k]));
      if(!Object.keys(changes).length)return;
      if((changes.hidden_contact_info===false||("contact_email" in changes || "cell_phone" in changes)&&draft.hidden_contact_info!==true)&&!confirm("These contact details may be public. Save changes?"))return;
      load(await api("profile","PATCH",changes));render();toast("Saved to Gravatar.");
    })};
  }
  if($("#motion")){
    const scene=$(".scene");
    const setPaused=value=>{
      scene.classList.toggle("paused",value);
      $("#motion").textContent=value?"Play":"Pause";
    };
    setPaused(matchMedia("(prefers-reduced-motion: reduce)").matches);
    $("#motion").onclick=()=>setPaused(!scene.classList.contains("paused"));
  }
  if(profile&&page==="avatars"){
    targetHash="";
    images().catch(()=>{if($("#library"))$("#library").textContent="Could not load avatars. Refresh to retry."});
    $("#upload").onchange=e=>run(async()=>{
      const file=e.target.files[0];if(!file)return;
      if(file.size>5242880||!["image/jpeg","image/png"].includes(file.type))throw new Error("Choose a PNG or JPEG up to 5 MB.");
      if(!confirm("Upload this image to your Gravatar avatar library?"))return;
      await api("avatars","POST",file);await images();toast("Image uploaded. Choose Use avatar to assign it.");
    });
    $("#email").onsubmit=e=>{e.preventDefault();run(async()=>{
      const email=$("#email input").value.trim().toLowerCase();
      let hash="";
      if(email){
        hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(email))),n=>n.toString(16).padStart(2,"0")).join("");
        if(!(await api("associated-email?email_hash="+hash)).associated)throw new Error("This address isn’t verified on the connected account.");
      }
      if(!$("#address"))return;targetHash=hash;$("#address").textContent=email?"Assigning to "+email:"Using your primary address";await images();
    })};
  }
}
function load(data){
  profile=data;draft={};original={};avatars=[];targetHash="";
  if(!data)return;
  for(const k in names)draft[k]=data[k]??"";
  draft.contact_email=data.contact_info?.email||"";draft.cell_phone=data.contact_info?.cell_phone||"";
  draft.hidden_contact_info=data.section_visibility?.hidden_contact_info;
  original={...draft};
}
document.addEventListener("click",e=>{
  const btn=e.target.closest("button,[data-page]");if(!btn)return;
  if(btn.dataset.page){e.preventDefault();if(!busy)go(btn.dataset.page);return}
  if(btn.id==="menu")return btn.setAttribute("aria-expanded",String($("#nav").classList.toggle("expanded")));
  if(btn.id==="help")return openAsk();
  if(btn.id==="sync"){if(!busy&&(!dirty()||confirm("Discard the local draft and refresh?")))boot();return}
  if(btn.dataset.op)return run(()=>editImage(btn));
  if(btn.id==="discard"){draft={...original};render()}
  if(btn.id==="connect")run(async()=>{
    await api("session","POST");
    const url=new URL((await api("connect","POST")).authorization_url);
    if(url.origin!=="https://public-api.wordpress.com"||url.pathname!=="/oauth2/authorize"||!url.searchParams.get("state"))throw new Error("Unexpected authorization URL.");
    sessionStorage.setItem("saasy.gravatar.state",url.searchParams.get("state"));location.assign(url.href);
  });
  if(btn.id==="unlink")run(async()=>{
    if(dirty()&&!confirm("Discard your unsaved profile draft?"))return;
    if(!confirm("Disconnect this account from SaaSy Social? Your Gravatar profile will remain intact."))return;
    await api("connection","DELETE");load(null);go("about");toast("Disconnected. You can also revoke access on WordPress.com.");
  });
  if(btn.id==="copySig"||btn.id==="share")run(async()=>{await navigator.clipboard.writeText(btn.id==="share"?profile.profile_url:$("#signature").value);toast("Copied.")});
});
window.onpopstate=()=>{page=location.pathname.slice(base.length+1).replace(/\/$/,"")||"about";render()};
window.onbeforeunload=e=>{if(dirty()){e.preventDefault();e.returnValue=""}};
async function boot(){
  $("#notice").replaceChildren();
  const callback=page==="callback";
  const params=new URLSearchParams(location.search);
  if(callback){page="about";history.replaceState({},"",base)}
  nav();
  try{
    await api("session","POST");
    $("#nav").hidden=false;$("#assistant").hidden=false;$("#menu").hidden=false;
    if(callback){
      const pending=sessionStorage.getItem("saasy.gravatar.state");sessionStorage.removeItem("saasy.gravatar.state");
      if(!pending||params.get("state")!==pending||params.getAll("state").length!==1||params.getAll("code").length!==1||params.has("error"))toast("Connection canceled or expired. Try connecting again.");
      else await api("complete","POST",{state:pending,code:params.get("code")});
    }
    load(await api("profile"));render();
  }catch(e){
    load(null);
    if(e.status===403){
      $("#state").textContent="Access required";
      $("#workspace").innerHTML='<article class="panel box"><h1>Social access required</h1><p>Ask your workspace administrator to confirm the Social add-on and your Gravatar editing permission.</p></article>';
      $("#nav").hidden=true;$("#assistant").hidden=true;$("#menu").hidden=true;
    }else render();
    alertUser(e.message);
  }
}
openAsk=mountAsk({root:$("#assistant"),base,request:data=>api("ask","POST",data),profile:()=>profile?draft:null,section:title,apply:bio=>{
  if(!profile)return;if(draft.description && !confirm("Replace the current bio draft with this suggestion?"))return;draft.description=bio;go("about");$("#about textarea").focus();toast("Draft added. Review before saving.");
}});
boot();
