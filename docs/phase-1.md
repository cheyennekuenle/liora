# Liora — Phase 1
**A little light in every day.**

Liora is a planned, owner-only productivity PWA. This archive is the original
independent project foundation, not a usable application or an authenticated
system yet. All requests deliberately receive HTTP 503.

## Run local validation
Requires Node.js 22 or newer. No third-party packages are needed.

```sh
npm run check
npm test
```

No deployment is expected or authorized by this package. Do not add any route,
enable preview URLs, or connect a database yet.

## Isolation guarantees in this source
- New project name and directory.
- No account identifiers, credentials, production destinations, data bindings,
  external API calls or cross-application integrations.
- No persistent or shared data, no cookies and no login or signup.
- Worker public and preview URLs disabled in the starter config.
- Security-response policy disallows active content, framing and caching.
- No runtime dependencies; no automatic deployment scripts.

## Planned architecture
A dedicated Cloudflare Worker and dedicated storage in an isolated Liora
account/environment, with independently managed credentials and access rights.
A responsive installable PWA will follow once authentication and session
controls are established. No private data will be cached offline initially.
No Astra, AI, Willow & Wisp, Vayro or other application integration is planned.

## Next checkpoint
Create a private Liora repository after confirming its intended account.
Review authentication and threat model before provisioning infrastructure.
Passkeys, TOTP, encrypted data/storage policy, recovery and secure PWA
installation are future milestones, not implemented or claimed here.

Source-level tests run in Node; Cloudflare-runtime and live deployment tests
remain pending. Do not treat the HTTP security headers as a replacement for
actual access control.
