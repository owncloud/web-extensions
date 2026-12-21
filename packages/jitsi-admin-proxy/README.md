# jitsi-admin-proxy

Server-side sidecar for the `jitsi-conference` extension's "Call all Space members" feature (see
`../web-app-jitsi-conference/README.md`). It exists because jitsi-admin's room-provisioning API
(`/api/v1/room`, `/api/v1/user`) authenticates with a static, per-server API key rather than a
forwarded end-user token (see `../web-app-jitsi-conference/docs/DECISIONS.md`, D3) — a browser extension cannot hold that key
itself, so this proxy holds it instead and only ever accepts requests from an already-authenticated
oCIS user.

## What it does

1. Rejects any request whose `Origin` header doesn't match `OCIS_URL` (mandatory server-side check
   per `CLAUDE.md` — CORS headers alone are not sufficient).
2. Validates the caller's oCIS OIDC bearer token against oCIS's own `/userinfo` endpoint.
3. Creates a room in jitsi-admin (owned by the calling user's email) and invites each supplied
   participant by email — jitsi-admin sends the invitation emails itself, so this proxy never needs
   to talk to any oCIS notification API.
4. Returns `{ roomCreated, invited, failed }` so the caller can show the user which invites, if any,
   didn't go through.

## Configuration (environment variables)

| Variable | Required | Description |
|---|---|---|
| `OCIS_URL` | yes | Base URL of the oCIS instance; used both for the origin check and OIDC discovery. |
| `JITSI_ADMIN_URL` | yes | Base URL of the jitsi-admin instance. |
| `JITSI_ADMIN_API_KEY` | yes | The registered `Server`'s API key in jitsi-admin — a service credential, never a user token. |
| `JITSI_ADMIN_SERVER` | yes | URL of the jitsi-admin `Server` (registered Jitsi/LiveKit backend) new rooms are created on, exactly as registered in jitsi-admin. |
| `PORT` | no | Listen port, defaults to `3031`. |
| `ROOM_DURATION_MINUTES` | no | Duration passed to jitsi-admin when creating a room, defaults to `60`. |
| `JITSI_ADMIN_TIMEZONE` | no | Time zone jitsi-admin runs in, defaults to `Europe/Berlin`. jitsi-admin ignores the offset in a room's start time, so the proxy sends local time in this zone. |
| `MAX_PARTICIPANTS` | no | Hard cap on participants per request, defaults to `50`. |
| `RATE_LIMIT_RPM` | no | Requests per user per rolling minute, defaults to `10`. |
| `REQUEST_TIMEOUT_MS` | no | Timeout for the jitsi-admin API calls, defaults to `15000`. |

## jitsi-admin API contract

Verified against a live `h2invent/jitsi-admin-main` instance:

- Parameters are sent **form-encoded**. jitsi-admin reads them with Symfony's `$request->get()`,
  which ignores a JSON body.
- `POST /api/v1/room` takes `name`, `email` (the room owner), `server` (the Server's URL),
  `start` and `duration`, and returns the room's `uid`.
- `POST /api/v1/user` takes `uid` (the room's uid) and `email` of the participant to invite.
  jitsi-admin then sends the invitation email itself.
- Failures such as a wrong API key are returned as **HTTP 200** with
  `{"error": true, "text": "..."}`, so the proxy checks the `error` flag, not just the status.

## Known limitation: the caller must be a jitsi-admin user of the Server

jitsi-admin looks the Server up by its URL, the API key **and** the room owner's email. The proxy
passes the calling oCIS user's email as the owner, so room creation fails with
`No Server found` unless that user exists in jitsi-admin and has access to the configured Server.
