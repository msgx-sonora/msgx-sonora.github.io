/**
 * MSGX Community Discord OAuth2 service.
 * Deploy as a SEPARATE Cloudflare Worker; do not merge into MSGX SONORA Worker.
 */
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...headers}});
const enc=new TextEncoder();
const b64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const unb64u=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"===".slice((s.length+3)%4)),c=>c.charCodeAt(0));
const random=()=>b64u(crypto.getRandomValues(new Uint8Array(32)));
const cookie=(name,value,attrs)=>`${name}=${value}; ${attrs}`;
async function key(env){return crypto.subtle.importKey("raw",enc.encode(env.SESSION_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);}
async function sign(payload,env){const body=b64u(enc.encode(JSON.stringify(payload)));const sig=await crypto.subtle.sign("HMAC",await key(env),enc.encode(body));return body+"."+b64u(sig);}
async function verify(token,env){try{const [body,sig]=token.split(".");if(!body||!sig)return null;const ok=await crypto.subtle.verify("HMAC",await key(env),unb64u(sig),enc.encode(body));if(!ok)return null;const p=JSON.parse(new TextDecoder().decode(unb64u(body)));return p.exp>Date.now()/1000?p:null;}catch{return null;}}
function getCookie(req,name){const raw=req.headers.get("Cookie")||"";for(const part of raw.split(";")){const [k,...v]=part.trim().split("=");if(k===name)return v.join("=");}return "";}
function cookieDomain(env){return env.COOKIE_DOMAIN||".msgx.community";}
function baseCookie(env){return `Path=/; Domain=${cookieDomain(env)}; Secure; HttpOnly; SameSite=Lax`;}
function cors(env,origin){const allowed=env.APP_ORIGIN;if(origin!==allowed)return {};return {"access-control-allow-origin":allowed,"access-control-allow-credentials":"true","vary":"Origin"};}
export default {
 async fetch(req,env){
  const url=new URL(req.url),origin=req.headers.get("Origin")||"";
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:{...cors(env,origin),"access-control-allow-methods":"GET, OPTIONS","access-control-allow-headers":"Content-Type"}});
  if(!env.DISCORD_CLIENT_ID||!env.DISCORD_CLIENT_SECRET||!env.SESSION_SECRET||!env.APP_ORIGIN)return json({error:"Auth service is not configured."},503);
  if(url.pathname==="/health")return json({service:"MSGX Community Auth",configured:true});
  if(url.pathname==="/login"){
   const state=random(),redirect=new URL("https://discord.com/oauth2/authorize");
   redirect.searchParams.set("client_id",env.DISCORD_CLIENT_ID);redirect.searchParams.set("response_type","code");
   redirect.searchParams.set("redirect_uri",env.REDIRECT_URI||"https://auth.msgx.community/auth/callback");
   redirect.searchParams.set("scope","identify");redirect.searchParams.set("state",state);
   const h=new Headers({"location":redirect.toString()});h.append("set-cookie",cookie("msgx_oauth_state",state,"Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600"));return new Response(null,{status:302,headers:h});
  }
  if(url.pathname==="/auth/callback"){
   const code=url.searchParams.get("code"),state=url.searchParams.get("state"),saved=getCookie(req,"msgx_oauth_state");
   if(!code||!state||!saved||state!==saved)return new Response("Invalid OAuth state. Please start login again.",{status:400});
   const tokenRes=await fetch("https://discord.com/api/oauth2/token",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.DISCORD_CLIENT_ID,client_secret:env.DISCORD_CLIENT_SECRET,grant_type:"authorization_code",code,redirect_uri:env.REDIRECT_URI||"https://auth.msgx.community/auth/callback"})});
   if(!tokenRes.ok)return new Response("Discord authorization failed. Please try again.",{status:502});
   const token=await tokenRes.json(),userRes=await fetch("https://discord.com/api/users/@me",{headers:{authorization:`Bearer ${token.access_token}`}});
   if(!userRes.ok)return new Response("Could not retrieve your Discord profile.",{status:502});
   const u=await userRes.json(),profile={id:u.id,username:u.username,global_name:u.global_name||u.username,avatar:u.avatar||null,exp:Math.floor(Date.now()/1000)+60*60*24*7};
   const session=await sign(profile,env),dest=new URL(env.APP_ORIGIN);dest.pathname="/community/";dest.searchParams.set("login","success");
   const h=new Headers({"location":dest.toString()});h.append("set-cookie",cookie("msgx_session",session,baseCookie(env)+"; Max-Age=604800"));h.append("set-cookie",cookie("msgx_oauth_state","", "Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0"));return new Response(null,{status:302,headers:h});
  }
  if(url.pathname==="/api/me"){
   const token=getCookie(req,"msgx_session"),p=await verify(token,env);
   const headers={...cors(env,origin),"cache-control":"no-store"};
   if(!p)return json({authenticated:false},200,headers);
   const avatar=p.avatar?`https://cdn.discordapp.com/avatars/${p.id}/${p.avatar}.${p.avatar.startsWith("a_")?"gif":"png"}?size=128`:"https://cdn.discordapp.com/embed/avatars/0.png";
   return json({authenticated:true,user:{id:p.id,username:p.username,global_name:p.global_name,avatar_url:avatar}},200,headers);
  }
  if(url.pathname==="/logout"){
   const dest=new URL(env.APP_ORIGIN);dest.pathname="/community/";
   return new Response(null,{status:302,headers:{"location":dest.toString(),"set-cookie":cookie("msgx_session","",baseCookie(env)+"; Max-Age=0")}});
  }
  return json({error:"Not found"},404);
 }
};
