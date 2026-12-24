// Mount in the signed-in SaaSy Social account settings screen. Keep the platform
// token in the host's session manager. The provider token never enters the browser.
const endpoint = "https://pcw-api-gateway-development.pcwprops.workers.dev/v1/agentsaasy/social/gravatar";
const names = {
  display_name: "Display name", first_name: "First name", last_name: "Last name",
  description: "About", company: "Company", job_title: "Job title", location: "Location",
  pronouns: "Pronouns", pronunciation: "Name pronunciation"
};

export function mountGravatarEditor(container, getAccessToken) {
  const element = (tag, text) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  };
  const form = element("form");
  const status = element("p");
  status.setAttribute("role", "status");
  const fields = element("fieldset");
  fields.append(element("legend","Public Gravatar profile"));
  const inputs = {};
  for (const [key, label] of Object.entries(names)) {
    const row = element("label", label);
    const input = element(key === "description" ? "textarea" : "input");
    input.name = key;
    input.maxLength = 4096;
    row.append(input);
    fields.append(row);
    inputs[key] = input;
  }
  const connect = element("button", "Connect Gravatar");
  const unlink = element("button", "Disconnect");
  const save = element("button", "Save to Gravatar");
  connect.type = unlink.type = "button";
  save.type = "submit";
  fields.append(save, unlink);
  fields.hidden = connect.hidden = true;
  form.append(element("h2","Gravatar"), status, connect, fields);
  container.replaceChildren(form);
  let original = {}, cancelPopup, busy = false;
  const lifetime = new AbortController();

  async function call(path, method = "GET", data) {
    const token = await getAccessToken();
    if (!token) throw new Error("Sign in to SaaSy Social to continue.");
    const res = await fetch(endpoint + path, {
      method, credentials: "omit", redirect: "error", cache: "no-store", signal: lifetime.signal,
      headers: { authorization: "Bearer " + token, ...(data ? {"content-type":"application/json"} : {}) },
      body: JSON.stringify(data),
    });
    if (res.status === 409) {
      fields.hidden = true;
      connect.hidden = false;
      throw new Error("Connect your Gravatar account to edit your profile.");
    }
    if (!res.ok) throw new Error(({
      401: "Sign in again to continue.", 403: "Your workspace has not enabled Gravatar editing.",
      429: "Gravatar is busy. Please try again later."
    })[res.status] || "The request failed. Check your connection and try again.");
    return res.status === 204 ? null : res.json();
  }

  function display(profile) {
    for (const [key, input] of Object.entries(inputs)) {
      input.value = original[key] = profile[key] ?? "";
    }
    fields.hidden = false;
    connect.hidden = true;
    status.textContent = "Changes you save here update your public Gravatar profile.";
  }

  async function run(task) {
    if (busy || lifetime.signal.aborted) return;
    busy = fields.disabled = connect.disabled = true;
    status.textContent = "Working…";
    try { await task(); }
    catch (e) { status.textContent = e.message; }
    finally { busy = fields.disabled = connect.disabled = false; }
  }

  connect.onclick = () => run(async () => {
    const popup = window.open("about:blank", "_blank", "popup,width=580,height=720");
    if (!popup) throw new Error("Allow the Gravatar sign-in window and try again.");
    try {
      const { authorization_url } = await call("/connect","POST");
      const url = new URL(authorization_url);
      const state = url.searchParams.get("state");
      if (!state || url.origin !== "https://public-api.wordpress.com" || url.pathname !== "/oauth2/authorize") {
        throw new Error("Invalid authorization URL.");
      }
      status.textContent = "Approve the connection in the WordPress.com window.";
      const code = await new Promise((resolve, reject) => {
        const receive = event => {
          if (event.origin !== new URL(endpoint).origin || event.source !== popup ||
              event.data?.type !== "saasy.gravatar" || event.data.state !== state) return;
          event.data.code ? resolve(event.data.code) : cancelPopup();
        };
        cancelPopup = () => reject(new Error("Connection canceled or expired. Please try again."));
        const timer = setTimeout(cancelPopup, 300000);
        const poll = setInterval(() => { if (popup.closed) cancelPopup(); }, 1000);
        cleanup = () => {
          clearTimeout(timer);
          clearInterval(poll);
          window.removeEventListener("message", receive);
          cancelPopup = undefined;
        };
        window.addEventListener("message", receive);
        popup.location.replace(url.href);
      });
      await call("/complete", "POST", { state, code });
      display(await call("/profile"));
    } finally { cleanup?.(); popup.close(); }
  });
  let cleanup;

  form.onsubmit = event => {
    event.preventDefault();
    return run(async () => {
      const diff = Object.fromEntries(Object.entries(inputs)
        .filter(([key,input]) => input.value !== original[key]).map(([key,input]) => [key,input.value]));
      if (!Object.keys(diff).length) { status.textContent = "No changes to save."; return; }
      display(await call("/profile","PATCH",diff));
      status.textContent = "Saved to Gravatar.";
    });
  };
  unlink.onclick = () => run(async () => {
    await call("/connection","DELETE");
    display({});
    fields.hidden = true;
    connect.hidden = false;
    status.textContent = "Disconnected locally. Revoke app access in WordPress.com to withdraw consent.";
  });
  run(async () => display(await call("/profile")));
  return () => { lifetime.abort(); cancelPopup?.(); form.remove(); };
}
