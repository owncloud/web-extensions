# jitsi-conference full-stack example

A complete, self-contained Docker Compose stack for exercising this PR end to end: oCIS, Keycloak
(shared identity provider for both oCIS and jitsi-admin, per [`DECISIONS.md`](../docs/DECISIONS.md)
D2), [H2-invent/jitsi-admin](https://github.com/H2-invent/jitsi-admin) (its own MariaDB + websocket
hub), [LiveKit](https://livekit.io) as the meeting backend jitsi-admin schedules rooms on, LiveKit's
official demo frontend so you can actually join a call in a browser, and Mailpit to catch the emails
Keycloak/jitsi-admin send.

This is deliberately **separate** from the repo's root `docker-compose.yml` (used by every other
package + CI). That file's oCIS service uses plain basic auth on a single host with path-prefix
routing; jitsi-admin needs its own vhost (for OAuth redirect URIs) and Keycloak/OIDC, neither of
which fit the shared file without changing it for everyone else. Run this one standalone instead.

## Prerequisites

- Docker with Compose v2. The jitsi-admin images are amd64 only, so on Apple Silicon they run under
  emulation (slower first start, otherwise fine).
- The extension itself built: from the repo root, `pnpm --filter jitsi-conference build` (this
  stack mounts `../dist` directly rather than rebuilding it)

## Setup

1. Add these to `/etc/hosts` (all pointing at `127.0.0.1`):

   ```
   127.0.0.1 ocis.owncloud.test keycloak.owncloud.test jitsi.owncloud.test livekit.owncloud.test meet.owncloud.test
   ```

2. Copy `.env.example` to `.env` and fill in every secret it lists (each has a generation command
   in a comment above it). Leave `JITSI_ADMIN_API_KEY`/`JITSI_ADMIN_SERVER` blank for now - see
   step 4. If you want to join calls from Firefox, also set `LIVEKIT_NODE_IP` (see "Joining a call"
   below).

3. Bring the stack up:

   ```
   docker compose up -d
   ```

   First boot takes a few minutes (Keycloak importing both realms, jitsi-admin running its
   migrations, LiveKit Meet's image building from source). `docker compose ps` should settle with
   everything healthy.

4. **Wiring up jitsi-admin (can't be automated from a compose file):**

   1. Log into `https://jitsi.owncloud.test` with one of the demo users below and add a Server.
      Tick the LiveKit option, enter `livekit.owncloud.test` as its URL, and put your `.env`'s
      `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` into the App ID / App secret fields.
   2. Open that Server's enterprise settings (`/server/enterprise?id=<server id>`) and generate an
      API key there.
   3. Copy the API key and the Server URL, exactly as you entered it (`livekit.owncloud.test`), into
      `.env`'s `JITSI_ADMIN_API_KEY` / `JITSI_ADMIN_SERVER`.
   4. Add every user who should be able to start a call from oCIS to the Server's user list, **including
      the account that created the Server**. Being the Server's administrator is not enough: the room
      API only accepts owners who are on that list, and fails with "No Server found" otherwise (see the
      proxy README's "Known limitation").

   Then:

   ```
   docker compose up -d --force-recreate jitsi-admin-proxy
   ```

   Until this step is done, the extension's "Start video call" menu entry and sidebar panels show
   up fine, but room provisioning (`POST /jitsi-admin-proxy/rooms`) will fail.

## Certificates

Traefik serves its own self-signed certificate for every host, so the browser warns on each of the
five domains, and you have to accept the warning on all of them (Keycloak and LiveKit too, even
though you never open them directly). Traefik also regenerates that certificate whenever its
configuration changes, for example when a container with Traefik labels is recreated. Accepted
exceptions then stop working: calls show "Disconnected" and logins fail until you accept the new
certificate again.

To avoid that, create a locally trusted certificate with [mkcert](https://github.com/FiloSottile/mkcert)
and serve it as Traefik's default from a `docker-compose.override.yml` (git-ignored):

```
mkcert -install
mkdir certs.local && cd certs.local
mkcert -cert-file owncloud.test.pem -key-file owncloud.test-key.pem \
  ocis.owncloud.test keycloak.owncloud.test jitsi.owncloud.test livekit.owncloud.test meet.owncloud.test
cat > tls.yml <<'YAML'
tls:
  stores:
    default:
      defaultCertificate:
        certFile: /etc/traefik/certs/owncloud.test.pem
        keyFile: /etc/traefik/certs/owncloud.test-key.pem
YAML
```

In the override, mount `./certs.local` at `/etc/traefik/certs` in the `traefik` service and add
`--providers.file.filename=/etc/traefik/certs/tls.yml` to its command. Firefox uses its own
certificate store: restart it after `mkcert -install`.

## Joining a call

The extension only creates rooms in jitsi-admin and sends the invitations. To actually join a call
on this stack's LiveKit, use LiveKit Meet at `https://meet.owncloud.test`. jitsi-admin's own
"Start" button opens rooms through Meetling's hosted LiveKit middleware (`livekit.meetling.de`), which
this stack doesn't include, so it doesn't work here out of the box.

LiveKit tells browsers to send audio and video to `LIVEKIT_NODE_IP` (ports 7881/tcp and
7882-7889/udp). The default, `127.0.0.1`, works in Chrome. Firefox ignores loopback addresses: the
call keeps reconnecting and nobody sees the other participants' video. To test with Firefox, set
`LIVEKIT_NODE_IP` to your machine's LAN IP (macOS: `ipconfig getifaddr en0`) and run
`docker compose up -d livekit`. Update it when you switch networks.

## Demo users

Keycloak imports the same demo users oCIS itself ships (`config/keycloak/ocis-realm.dist.json` is
this repo's standard oCIS demo realm) into **both** the `oCIS` and `jitsiadmin` realms, reusing the
same password hashes - so the same login works in oCIS and jitsi-admin. Verified directly against a
running instance of this stack (all others in the realm - `admin`, `katherine`, `moss` - are real
accounts too, just not password-guessed here to avoid tripping Keycloak's brute-force lockout; see
[oCIS's own demo-users docs](https://doc.owncloud.com/ocis/latest/deployment/general/general-info.html#demo-users-and-groups)):

| username | password |
|---|---|
| einstein | relativity |
| marie | radioactivity |
| richard | superfluidity |

## Gotchas discovered building this (all already fixed in this compose file - documented here so a
future upgrade doesn't silently reintroduce them)

- **jitsi-admin images change their runtime between releases.** The images are pinned to 1.6.6.
  It serves HTTP on port 8080 (nginx) as `nobody`, needs RabbitMQ for Symfony messenger
  (`RABBITMQ_DSN`, `RABBITMQ_TLS_MODE`), and runs cron with supercronic, which takes the whole
  crontab line from `CRON_COMMAND_n` and ignores `CRON_SCHEDULE_n`/`CRON_USER_n`. The worker
  (`app-queu`) inherits a healthcheck that pings php-fpm, so it's disabled there. 1.7.x also needs
  `APP_RUN_INIT=true` before it runs its database migrations. Check these again when bumping the
  version.
- **oCIS needs a few settings behind Traefik with an external IdP.** `PROXY_TLS=false` because
  Traefik terminates TLS; a CSP that allows Keycloak (`config/ocis/csp.yaml`), or the browser
  can't reach the login service; and `OCIS_USER_SEARCH_DISPLAYED_ATTRIBUTES=mail`, or the extension
  can't resolve anyone's email address and invites nobody.
- **The public hostnames have to work inside the Docker network too.** oCIS, the proxy and
  jitsi-admin call each other and Keycloak through their public URLs. `/etc/hosts` doesn't apply
  inside containers, so the names are network aliases of the Traefik service.
- **`league/oauth2-client` silently ignores `verify: false`.** jitsi-admin's OAuth token exchange to
  Keycloak fails with `cURL error 60: unable to get local issuer certificate` against Keycloak's
  self-signed cert. The obvious fix - `knpu_oauth2_client.http_client_options.verify: false` - has no
  effect: `AbstractProvider::__construct` only honors `verify` when a `proxy` option is also set (a
  deliberate safety gate, not a bug). `config/jitsi-admin/knpu_oauth2_client_insecure.yaml` works
  around this by handing jitsi-admin a pre-configured Guzzle client instead, which bypasses that
  restriction entirely.
- **Duplicating users across Keycloak realms needs their credential IDs stripped.** Copying a
  user's `credentials` array verbatim between realms that share one Postgres database fails Keycloak's
  import with a primary-key collision (`CredentialEntity` IDs are unique per-database, not
  per-realm) - drop the `id` field from each credential entry and let Keycloak generate a new one.
- **oCIS's `apps.yaml` `${VAR|default}` templating only substitutes top-level `config.*` values.**
  A nested value (e.g. `jitsiAdminProxy.endpoint` here) comes through to the browser as the literal
  unsubstituted string. Hardcode nested values instead, same as this repo's other extensions'
  `llm.endpoint` fields already do.
- **Don't publish LiveKit's "normal" UDP port range on Docker Desktop.** LiveKit's own docs suggest
  publishing `rtc.port_range_start`-`port_range_end` (commonly 50000-60000, 10,000+ ports) directly.
  On Docker Desktop for Mac/Windows, Docker spawns one `docker-proxy` process per published port -
  publishing that many can grind the whole daemon to a near-halt badly enough that *other, unrelated*
  containers become briefly unreachable too. `config/livekit/livekit.yaml` uses LiveKit's `udp_port`
  mux setting instead (a handful of ports, all WebRTC media multiplexed through them) - this is
  LiveKit's own recommended setting for constrained/desktop environments, not a workaround.
