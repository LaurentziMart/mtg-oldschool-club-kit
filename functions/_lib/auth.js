// Utilidades de sesión y autenticación para las Cloudflare Functions.
// La contraseña se compara contra env.ADMIN_PASSWORD (secreto cifrado).
// La sesión es una cookie firmada con HMAC-SHA256 usando env.SESSION_SECRET.

const COOKIE_NAME = "oraculo_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 horas

const encoder = new TextEncoder();

function base64urlEncode(bytes) {
  let bin = "";
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64urlDecodeToString(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 ? "=".repeat(4 - (b64.length % 4)) : "";
  const bin = atob(b64 + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function importKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function sign(payloadB64, secret) {
  const key = await importKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(payloadB64));
  return base64urlEncode(sig);
}

// Comparación en tiempo constante para evitar timing attacks.
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

// Crea el valor de la cookie de sesión firmada.
export async function createSessionCookie(user, env) {
  const secret = env.SESSION_SECRET;
  if (!secret) throw new Error("Falta SESSION_SECRET");
  const now = Math.floor(Date.now() / 1000);
  const payload = { u: user, exp: now + SESSION_TTL_SECONDS };
  const payloadB64 = base64urlEncode(encoder.encode(JSON.stringify(payload)));
  const sig = await sign(payloadB64, secret);
  const value = `${payloadB64}.${sig}`;
  return (
    `${COOKIE_NAME}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; ` +
    `Max-Age=${SESSION_TTL_SECONDS}`
  );
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  const parts = header.split(";");
  for (const part of parts) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=");
  }
  return null;
}

// Verifica la cookie de sesión. Devuelve el usuario o null.
export async function getSession(request, env) {
  const secret = env.SESSION_SECRET;
  if (!secret) return null;
  const raw = readCookie(request, COOKIE_NAME);
  if (!raw) return null;
  const dot = raw.lastIndexOf(".");
  if (dot < 0) return null;
  const payloadB64 = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = await sign(payloadB64, secret);
  if (!timingSafeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(base64urlDecodeToString(payloadB64));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return { user: payload.u };
  } catch {
    return null;
  }
}

// Comprueba credenciales de login contra las variables de entorno.
export function checkCredentials(user, password, env) {
  const expectedUser = env.ADMIN_USER || "admin";
  const expectedPass = env.ADMIN_PASSWORD;
  if (!expectedPass) return false;
  const userOk = timingSafeEqual(String(user || ""), expectedUser);
  const passOk = timingSafeEqual(String(password || ""), expectedPass);
  return userOk && passOk;
}

// Helper: exige sesión válida. Lanza una Response 401 si no la hay.
export async function requireAuth(request, env) {
  const session = await getSession(request, env);
  if (!session) {
    throw new Response(JSON.stringify({ error: "No autorizado" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  return session;
}

// Respuestas JSON de conveniencia.
export function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json; charset=utf-8", ...(init.headers || {}) },
  });
}
