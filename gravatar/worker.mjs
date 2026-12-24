// Service binding only. The gateway validates the session and replaces identity headers.
const fields = ["display_name", "description", "location", "company", "job_title",
  "pronouns", "pronunciation", "first_name", "last_name", "contact_email", "cell_phone", "hidden_contact_info"];
const readable = [...fields.filter(k => !["cell_phone","contact_email","hidden_contact_info"].includes(k)), "avatar_url", "avatar_alt_text", "profile_url", "hash", "user_login",
  "contact_info", "section_visibility", "links", "gallery", "interests", "verified_accounts",
  "payments", "languages", "timezone", "header_image", "background_color", "last_profile_edit"];
const pick = (value, keys) => Object.fromEntries(keys.filter(k => value != null && Object.hasOwn(value,k)).map(k => [k,value[k]]));
const avatar = a => pick(a, ["image_id","image_url","alt_text","selected","rating","updated_date"]);
const hash = s => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const error = (status, code) => Response.json({ error: { code } }, { status });
const empty = () => new Response(null, { status: 204 });
const nonce = () => crypto.randomUUID();
const encoder = new TextEncoder();

async function payload(request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0, text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 16384) { await reader.cancel(); return null; }
      text += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(text + decoder.decode());
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch { return null; }
}

// This popup never exchanges codes. The opener must return the code with the same
// authenticated session that started the flow. Never infer a target origin from input.
function callback(url, origin) {
  const params = url.searchParams;
  if (!/^[0-9a-f-]{36}$/.test(params.get("state") || "") || params.getAll("state").length !== 1 ||
      (!params.has("error") && !params.has("access_denied") &&
        (params.getAll("code").length !== 1 || !params.get("code") || params.get("code").length > 2048))) {
    return error(400, "invalid_callback");
  }
  const id = nonce();
  const html = `<!doctype html><meta charset="utf-8"><title>SaaSy Social</title>
    <p>Return to SaaSy Social to finish connecting Gravatar. If the link failed, restart from your profile.</p>
    <script nonce="${id}">
      const q = new URLSearchParams(location.search);
      history.replaceState(null, "", location.pathname);
      if (window.opener) {
        window.opener.postMessage({type:"saasy.gravatar", state:q.get("state"),
          code:q.has("error")||q.has("access_denied") ? null : q.get("code")}, ${JSON.stringify(origin)});
        window.close();
      }
    </script>`;
  return new Response(html, { headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    "referrer-policy": "no-referrer", "x-content-type-options": "nosniff",
    "content-security-policy": `default-src 'none'; script-src 'nonce-${id}'; base-uri 'none'; frame-ancestors 'none'`,
  } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.headers.get("x-pcw-gateway") !== "core-api-gateway") return error(403, "gateway_required");
    if (request.method === "GET" && url.pathname === "/callback") return callback(url, env.SOCIAL_ORIGIN);
    const identity = ["tenant", "workspace", "user"].map(k => request.headers.get("x-pcw-" + k + "-id"));
    if (identity.some(id => !id) || !request.headers.get("x-pcw-session-id") ||
        request.headers.get("x-pcw-tenant-status") !== "active") return error(403, "active_membership_required");
    if (!env.GRAVATAR_CLIENT_SECRET || !env.GRAVATAR_TOKEN_KEY) return error(503, "configuration_required");
    const key = env.GRANTS.idFromName(JSON.stringify(identity));
    return env.GRANTS.get(key).fetch(request);
  },
};

export class GravatarGrant {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.store = ctx.storage;
  }

  async tokenKey() {
    const raw = Uint8Array.from(atob(this.env.GRAVATAR_TOKEN_KEY), c => c.charCodeAt(0));
    return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  }

  cipher(iv) {
    return { name: "AES-GCM", iv, additionalData: encoder.encode(this.ctx.id.toString()) };
  }

  async fetch(request) {
    try {
      // Serialize connect, exchange, edits and unlink, including provider I/O.
      return await this.ctx.blockConcurrencyWhile(async () => {
        try { return await this.handle(request); }
        catch { return error(502, "gravatar_unavailable"); }
      });
    } catch { return error(503, "connection_unavailable"); }
  }

  async handle(request) {
    const action = request.method + " " + new URL(request.url).pathname;
    const session = request.headers.get("x-pcw-session-id");
    const config = { client_id: this.env.GRAVATAR_CLIENT_ID, redirect_uri: this.env.GRAVATAR_REDIRECT_URI };
    if (action === "DELETE /connection") {
      await this.store.deleteAll();
      return empty();
    }
    if (action === "POST /connect") {
      const state = nonce();
      await this.store.put("pending", { session, state, expires: Date.now() + 300000 });
      const url = new URL("https://public-api.wordpress.com/oauth2/authorize");
      url.search = new URLSearchParams({ ...config, response_type: "code", state,
        "scope[0]": "auth", "scope[1]": "gravatar-profile:read", "scope[2]": "gravatar-profile:manage" });
      return Response.json({ authorization_url: url.href });
    }
    if (action === "POST /complete") {
      const data = await payload(request);
      const pending = await this.store.get("pending");
      if (!pending || pending.session !== session || pending.expires <= Date.now() ||
          pending.state !== data?.state || typeof data.code !== "string" || !data.code || data.code.length > 2048) {
        return error(400, "invalid_or_expired_state");
      }
      await this.store.delete("pending");
      const response = await fetch("https://public-api.wordpress.com/oauth2/token", {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(9000),
        body: new URLSearchParams({ ...config, client_secret: this.env.GRAVATAR_CLIENT_SECRET,
          grant_type: "authorization_code", code: data.code }),
      });
      if (!response.ok) return error(400, "authorization_failed");
      const { access_token } = await response.json();
      if (typeof access_token !== "string" || !access_token) return error(502, "invalid_provider_response");
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt(this.cipher(iv), await this.tokenKey(), encoder.encode(access_token));
      await this.store.put("grant", { iv, sealed });
      return empty();
    }
    const url = new URL(request.url);
    const image = /^\/avatars\/([0-9a-f]{1,64})(\/email)?$/.exec(url.pathname);
    const grant = await this.store.get("grant");
    if (!grant) return error(409, "connect_gravatar");
    let body, query = "";
    if (action === "PATCH /profile") {
      const update = await payload(request);
      if (!update || !Object.keys(update).length || Object.entries(update).some(([key, value]) =>
        !fields.includes(key) || (key === "hidden_contact_info" ? typeof value !== "boolean"
          : typeof value !== "string" || value.length > 4096))) return error(400, "invalid_profile");
      body = JSON.stringify(update);
    } else if (action === "GET /associated-email") {
      const address = url.searchParams.get("email_hash");
      if (!hash(address)) return error(400, "invalid_email_hash");
      query = "?email_hash=" + address;
    } else if (action === "GET /avatars") {
      const address = url.searchParams.get("selected_email_hash");
      if (address && !hash(address)) return error(400, "invalid_email_hash");
      if (address) query = "?selected_email_hash=" + address;
    } else if (action === "POST /avatars") {
      const type = request.headers.get("content-type") || "";
      if (!["image/jpeg","image/png"].includes(type)) return error(415, "jpeg_or_png_only");
      const stream = request.body?.getReader();
      if (!stream) return error(400,"missing_image");
      let size = 0;
      const parts = [];
      while (true) {
        const {value,done} = await stream.read();
        if (done) break;
        size += value.length;
        if (size > 5242880) { await stream.cancel(); return error(413,"image_too_large"); }
        parts.push(value);
      }
      const file = new Blob(parts,{type});
      const start = new Uint8Array(await file.slice(0,8).arrayBuffer());
      const magic = type === "image/png" ? [137,80,78,71,13,10,26,10] : [255,216,255];
      if (!magic.every((v,i) => start[i] === v)) return error(400,"invalid_image");
      body = new FormData();
      body.append("image", file, type === "image/png" ? "avatar.png" : "avatar.jpg");
      query = "?select_avatar=false";
    } else if (image && image[2] && request.method === "POST") {
      const data = await payload(request);
      if (!hash(data?.email_hash)) return error(400,"invalid_email_hash");
      body = JSON.stringify({email_hash:data.email_hash});
    } else if (image && !image[2] && request.method === "PATCH") {
      const data = await payload(request);
      if (!data || !Object.keys(data).length || Object.entries(data).some(([k,v]) =>
        k === "rating" ? !["G","PG","R","X"].includes(v)
          : k !== "alt_text" || typeof v !== "string" || v.length > 1000)) return error(400,"invalid_image_metadata");
      body = JSON.stringify(data);
    } else if (action !== "GET /profile" && !(image && !image[2] && request.method === "DELETE")) {
      return error(404,"unknown_operation");
    }
    const token = new TextDecoder().decode(await crypto.subtle.decrypt(this.cipher(grant.iv), await this.tokenKey(), grant.sealed));
    const response = await fetch("https://api.gravatar.com/v3/me" + url.pathname + query, {
      method: request.method, redirect: "manual", signal: AbortSignal.timeout(9000), body,
      headers: { authorization: "Bearer " + token, ...(typeof body === "string" ? {"content-type": "application/json"} : {}), accept: "application/json" },
    });
    if (response.status === 401) {
      await this.store.delete("grant");
      return error(409, "connect_gravatar");
    }
    if (response.status === 429) return error(429, "rate_limited");
    if (!response.ok) return error(response.status < 400 || response.status >= 500 ? 502 : response.status, "gravatar_request_failed");
    if (response.status === 204) return empty();
    const result = await response.json();
    if (action === "GET /avatars") return Response.json(result.map(avatar));
    if (action === "GET /associated-email") return Response.json({associated:result.associated === true});
    return Response.json(url.pathname === "/profile" ? pick(result, readable) : avatar(result));
  }
}
