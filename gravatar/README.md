# Gravatar in SaaSy Social

The [development editor](https://app.agentsaasy.com/social/gravatar) uses the Agent SaaSy wordmark, original Social motion graphics and Ask SaaSy character. The module name is text. The launcher in editor.mjs needs only a container. The marketing site has no callback or application session.

## Supported operations

| Section | In SaaSy Social | Continue on Gravatar |
| --- | --- | --- |
| About | Edit display and personal names, bio, work, location, pronouns, pronunciation, email, cell and contact visibility | Additional contact fields |
| Avatars | Upload PNG or JPEG up to 5 MiB, edit alt text and rating, check verified address, assign or delete | Manage account emails |
| Verified accounts, links, interests, photos, wallet, design | Inspect returned data, header and background value | Verify or modify content, gallery, theme and payment details |
| Email signature, Card & QR | Copy a local plain-text signature, copy profile link, preview QR | Customize published versions |
| AI profile, smart redirects, account settings | Section links and local disconnect | Manage account, redirects, AI settings and domain |

Each section is a child of /social/gravatar. Browser navigation preserves the pending profile draft in memory. The preview omits sections marked hidden. Ask SaaSy uses the selected section and question. Name, role, company and bio require a per-question opt-in. Applying a suggestion never saves it.

See the [Gravatar API schema](https://api.gravatar.com/v3/openapi) and [OAuth guide](https://docs.gravatar.com/api/oauth/). Provider-owned settings open in a separate tab. Return and refresh after edits.

## Login and service boundary

Cloudflare Access protects the editor path and all children. The host exchanges the Access assertion through AUTH and requires a paid, current agentsaasy-social add-on for the tenant and an active membership with social:gravatar:manage. The platform session is encrypted in an assertion-bound, Secure, HttpOnly cookie. Social does not issue identity or assign permissions.

The editor begins WordPress.com consent by POSTing to api/connect. It checks the returned state on /social/gravatar/callback and removes the query string. A matching one-time state and platform session are required within five minutes for api/complete. The gateway callback remains for compatibility. The gateway validates permissions before forwarding to the private connector. A separate SQLite Durable Object per tenant, workspace and user encrypts its OAuth grant. Disconnect deletes the local grant. Provider consent can be withdrawn at WordPress.com.

## Deployment

Run npm test at the repository root. Deploy development.json as Scripts API metadata with name as the script identifier and worker.mjs as the ES module. Initial provisioning requires a v1 SQLite migration for GravatarGrant. Set GRAVATAR_CLIENT_SECRET via the development secret manager and GRAVATAR_TOKEN_KEY to a separate random 32-byte base64 secret. Preserve the key across deploys or users must reconnect.

Deploy auth, API gateway and the private Ask SaaSy service before the host. Use app/host.json with app/host.mjs and three text modules named index.html, style.css and client.txt (from client.mjs). Preserve the host SESSION_KEY secret, a separate random 32-byte base64 value. Keep workers.dev and previews disabled. Bind only the HTTPS routes for the exact editor and its slash wildcard under app.agentsaasy.com. Do not claim the whole hostname. Include the Access application and an approved development membership before testing consent. Restore prior versions in reverse order without deleting grants or altering unrelated routes.

On desktop the navigation rail can move to the right. At widths of 1120px and up, Ask SaaSy can also dock beside the editor. The two preferences are stored locally. The Social scene uses CSS, the existing design-system mascot and Lucide symbols. Pause and reduced-motion support are built in.
