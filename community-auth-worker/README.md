# MSGX Community Discord Auth

This is a standalone Cloudflare Worker for MSGX Community. It is intentionally separate from the existing MSGX SONORA Worker and must never be merged into that project.

## Required deployment configuration

Deploy this directory as a new Worker named `msgx-community-auth`, then attach the custom domain `auth.msgx.community`.

Set these Worker secrets (never commit their values):
- `DISCORD_CLIENT_ID` — OAuth2 application client ID
- `DISCORD_CLIENT_SECRET` — OAuth2 application client secret
- `SESSION_SECRET` — long random secret (at least 32 bytes)

Worker variables are in `wrangler.toml`:
- `APP_ORIGIN=https://msgx.community`
- `REDIRECT_URI=https://auth.msgx.community/auth/callback`
- `COOKIE_DOMAIN=.msgx.community`

In the Discord Developer Portal, add the exact OAuth2 redirect URL:
`https://auth.msgx.community/auth/callback`
Enable the `identify` scope only. No bot token or email scope is needed.

## Required domain setup

The frontend must be served at `https://msgx.community` (or update APP_ORIGIN to the final HTTPS origin), and the Worker must be available at `https://auth.msgx.community`. Both must share the same registrable domain so the HttpOnly session cookie is first-party. The current GitHub Pages address is not a suitable production origin for this secure shared-cookie setup.

## Endpoints
- `GET /login` — starts Discord OAuth2
- `GET /auth/callback` — exchanges the authorization code and creates a signed HttpOnly session
- `GET /api/me` — returns the authenticated Discord profile
- `GET /logout` — clears the session
- `GET /health` — health check

Session cookie is HMAC-signed, HttpOnly, Secure, SameSite=Lax, and expires after 7 days. The Worker requests only the `identify` scope.
