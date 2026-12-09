# MSGX Community Discord Auth (free hosting)

This Worker is separate from the existing MSGX SONORA Worker. Never merge it into the music Activity Worker.

## Free hosting layout
- Frontend: GitHub Pages at https://msgx-sonora.github.io/community/
- Auth API: a free Cloudflare Worker URL ending in workers.dev
- No custom domain is required.

## Deploy
1. Create a NEW Cloudflare Worker named `msgx-community-auth` from `src/index.js` (or deploy this folder with Wrangler).
2. Enable its workers.dev subdomain. Copy the exact URL Cloudflare assigns, e.g. `https://msgx-community-auth.<your-subdomain>.workers.dev`.
3. Set Worker variables:
   - `APP_ORIGIN=https://msgx-sonora.github.io`
   - `REDIRECT_URI=https://<your-exact-worker-host>/auth/callback`
4. Set Worker secrets:
   - `DISCORD_CLIENT_ID`
   - `DISCORD_CLIENT_SECRET`
   - `SESSION_SECRET` (random secret, 32+ bytes)
5. In Discord Developer Portal → OAuth2, add the exact same `REDIRECT_URI`. The app needs only the `identify` scope.
6. Replace `YOUR-SUBDOMAIN` in:
   - `community/index.html` (AUTH_API and login link)
   - `community/account/index.html` (API)
   with the exact Cloudflare workers.dev subdomain.
7. Commit the frontend changes and wait for GitHub Pages deployment to succeed.

## Flow
- OAuth state uses a short-lived HttpOnly cookie on the Worker host.
- After Discord consent, the Worker issues a signed 7-day session token and returns it in the URL fragment to the GitHub Pages site.
- The site stores the token in localStorage and sends it as a Bearer token to `/api/me`.
- The frontend displays the Discord avatar, global display name and username.
- Logout removes the local session token.

The signed session is not a Discord bot token or Discord OAuth access token. The Worker never sends the client secret to the browser.
