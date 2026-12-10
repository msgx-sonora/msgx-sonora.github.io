const ORIGIN = "https://msgx-community.github.io";
const REDIRECT_URI = "https://msgx-community.0648235014zaza.workers.dev/callback";
const DISCORD_AUTHORIZE = "https://discord.com/oauth2/authorize";
const DISCORD_TOKEN = "https://discord.com/api/oauth2/token";
const DISCORD_ME = "https://discord.com/api/users/@me";
const SESSION_TTL = 7 * 24 * 60 * 60;
const getDiscordClientId = env => env.DISCORD_CLIENT_ID || env.DISCORD_CLIENT;

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": ORIGIN,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Vary": "Origin"
  };
}

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(),
      ...extra
    }
  });
}

function htmlError(message, status = 400) {
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>MSGX Login</title><body style="background:#090909;color:#ead9b7;font:16px sans-serif;padding:40px;text-align:center"><h2>MSGX Community</h2><p>${message}</p><a style="color:#c9ad7b" href="https://msgx-community.github.io/">กลับไปหน้า Community</a></body></html>`, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
  });
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replaceAll("+", "-").replaceAll("/", "_");
}

function fromBase64url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(base64);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

async function signSession(user, secret) {
  const payload = base64url(new TextEncoder().encode(JSON.stringify({
    user,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL
  })));
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return payload + "." + base64url(new Uint8Array(signature));
}

async function readSession(token, secret) {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const key = await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
    );
    const valid = await crypto.subtle.verify(
      "HMAC", key, fromBase64url(parts[1]), new TextEncoder().encode(parts[0])
    );
    if (!valid) return null;
    const data = JSON.parse(new TextDecoder().decode(fromBase64url(parts[0])));
    if (!data.user || !data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data.user;
  } catch {
    return null;
  }
}

function getCookie(request, name) {
  const cookie = request.headers.get("Cookie") || "";
  const match = cookie.match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
  return match ? decodeURIComponent(match[1]) : "";
}

function avatarUrl(user) {
  if (user.avatar) {
    const ext = user.avatar.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=256`;
  }
  const index = Number((BigInt(user.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();

    if (url.pathname === "/api/me" && method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const discordClientId = getDiscordClientId(env);
    if (!discordClientId || !env.DISCORD_CLIENT_SECRET || !env.SESSION_SECRET) {
      return url.pathname.startsWith("/api/")
        ? json({ authenticated: false, error: "server_not_configured" }, 503)
        : htmlError("ระบบยังตั้งค่าไม่ครบ กรุณาตรวจสอบ Worker Secrets", 503);
    }

    if (url.pathname === "/login" && method === "GET") {
      const state = crypto.randomUUID();
      const authorize = new URL(DISCORD_AUTHORIZE);
      authorize.search = new URLSearchParams({
        client_id: discordClientId,
        redirect_uri: REDIRECT_URI,
        response_type: "code",
        scope: "identify",
        state
      }).toString();

      return new Response(null, {
        status: 302,
        headers: {
          "Location": authorize.toString(),
          "Set-Cookie": `msgx_oauth_state=${encodeURIComponent(state)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`,
          "Cache-Control": "no-store"
        }
      });
    }

    if (url.pathname === "/callback" && method === "GET") {
      const oauthError = url.searchParams.get("error");
      if (oauthError) return htmlError("คุณยกเลิกหรือไม่อนุญาตการเข้าสู่ระบบ Discord", 400);

      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const savedState = getCookie(request, "msgx_oauth_state");
      if (!code || !state || !savedState || state !== savedState) {
        return htmlError("ยืนยันความปลอดภัยไม่สำเร็จ กรุณาเริ่มเข้าสู่ระบบใหม่", 400);
      }

      const tokenResponse = await fetch(DISCORD_TOKEN, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: discordClientId,
          client_secret: env.DISCORD_CLIENT_SECRET,
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT_URI
        })
      });

      if (!tokenResponse.ok) return htmlError("Discord ไม่สามารถยืนยันการเข้าสู่ระบบได้ กรุณาลองใหม่", 502);
      const tokenData = await tokenResponse.json();

      const userResponse = await fetch(DISCORD_ME, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` }
      });
      if (!userResponse.ok) return htmlError("ไม่สามารถอ่านข้อมูลบัญชี Discord ได้", 502);
      const discordUser = await userResponse.json();

      const user = {
        id: discordUser.id,
        username: discordUser.username,
        global_name: discordUser.global_name || null,
        avatar_url: avatarUrl(discordUser)
      };
      const session = await signSession(user, env.SESSION_SECRET);
      return new Response(null, {
        status: 302,
        headers: {
          "Location": ORIGIN + "/#msgx_session=" + encodeURIComponent(session),
          "Set-Cookie": "msgx_oauth_state=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0",
          "Cache-Control": "no-store"
        }
      });
    }

    if (url.pathname === "/api/me" && method === "GET") {
      const authorization = request.headers.get("Authorization") || "";
      const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
      const user = token ? await readSession(token, env.SESSION_SECRET) : null;
      return user
        ? json({ authenticated: true, user })
        : json({ authenticated: false }, 401);
    }

    if (url.pathname === "/health" && method === "GET") {
      return json({ ok: true, service: "MSGX Community Auth" });
    }

    return json({ error: "not_found" }, 404);
  }
};