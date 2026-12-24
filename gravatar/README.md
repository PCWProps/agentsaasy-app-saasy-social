# SaaSy Social · Gravatar (development)

The gateway routes to a separate private Cloudflare Worker. The gateway bundle contains no provider code or credentials. The agent-facing [v3 reference](https://docs.gravatar.com/guides/llms-txt/), [OAuth guide](https://docs.gravatar.com/api/oauth/) and [live schema](https://api.gravatar.com/v3/openapi) describe the upstream API.

## Browser integration

Import `mountGravatarEditor` from `editor.mjs` in the authenticated settings view on https://agentsaasy.com. Pass the container element and a function returning the current **platform** bearer token. Call the returned cleanup function on sign-out, workspace change or unmount. The page must allow popups to retain their opener. No application shell or sign-in flow is provided by this package.

The host needs an active tenant, workspace and user membership with `social:gravatar:manage`. Neither the gateway nor this package grants permissions. OAuth does not replace PCW authentication.

## Routes

Base URL is https://pcw-api-gateway-development.pcwprops.workers.dev/v1/agentsaasy/social/gravatar. Only the exact GET callback is public. Preflight is restricted to the registered origin. Every authenticated call uses the current platform session. The private Worker receives only trusted gateway identity and payload metadata.

| Method | Path | Behavior |
| --- | --- | --- |
| POST | /connect | Issue a five-minute state bound to this session and return a consent URL |
| GET | /callback | Send the code and state to the registered opener, then close |
| POST | /complete | Consume matching state once and exchange the code server-side |
| GET | /profile | Return the supported name, bio, location, work and pronunciation fields |
| PATCH | /profile | Send only changed string fields to Gravatar. Empty strings clear fields |
| DELETE | /connection | Delete local state and encrypted token. Users can revoke consent at WordPress.com |

Each tenant/workspace/user tuple has an isolated SQLite Durable Object. The grant is sealed with AES-GCM and bound to that object. The editor never receives the provider token. The app API key cannot replace user consent. Avatar uploads, contacts and bulk sync are outside this profile editor.

## Deployment and rollback

Run `npm test` at the repository root. Deploy `worker.mjs` separately with the Cloudflare Scripts API using the multipart metadata in `development.json` (the name is the script path parameter). On first provision include migration v1 with new_sqlite_classes containing GravatarGrant. Keep workers.dev, previews and public routes disabled on that Worker. Preserve secret bindings. Set GRAVATAR_CLIENT_SECRET from the development secret manager and a distinct random 32-byte base64 GRAVATAR_TOKEN_KEY as Worker secrets. Do not regenerate the latter on redeploy. Losing that key requires users to reconnect.

Deploy auth before the gateway. Verify the discovery namespace and expect 400 for a missing callback state, 401 for anonymous profile access and 403 for missing permission. Roll back the gateway binding first and restore the previous Worker version without deleting grants. Production requires separate configuration and a registered callback.
