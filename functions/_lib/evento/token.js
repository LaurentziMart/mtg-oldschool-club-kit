// Token personal de acceso del jugador.
//
// Flujo acordado con el organizador: en la inscripcion, cada jugador escanea
// un QR personal que abre /evento/#t=<token>. La pagina guarda el token en
// localStorage y lo envia en la cabecera Authorization en cada peticion.
//
// Decisiones de seguridad:
//
// - El token va en el FRAGMENTO de la URL (#t=...), no en la query (?t=...).
//   El navegador nunca envia el fragmento al servidor, asi que no aparece en
//   logs ni se filtra en la cabecera Referer. La pagina lo retira de la barra
//   de direcciones nada mas leerlo.
// - Aleatorio de verdad: el enlace no lleva ni el id ni el nombre del jugador,
//   asi que no se puede "cambiar un numero" para entrar como otro. El de los
//   jugadores es de 16 bytes (128 bits, 22 caracteres: un enlace corto para
//   WhatsApp y aun asi imposible de adivinar); los codigos de vinculacion de la
//   extension y del generador siguen con 32. Por eso basta un SHA-256 para
//   guardarlo, sin el coste de CPU del hash del PIN.
// - Al ir en una cabecera y no en una cookie, un sitio ajeno no puede hacer
//   que el navegador lo envie solo: no hay riesgo de CSRF en este camino.

export const BYTES_TOKEN_JUGADOR = 16;

export function generarToken(longitud = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(longitud));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashToken(token) {
  const datos = new TextEncoder().encode(String(token));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", datos));
  let hex = "";
  for (const b of digest) hex += b.toString(16).padStart(2, "0");
  return hex;
}

// Formato valido: base64url de 16 bytes (22 caracteres, enlaces de jugador
// nuevos) o de 32 (43 caracteres: codigos de vinculacion y enlaces anteriores).
export function formatoValido(token) {
  return typeof token === "string" && /^(?:[A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})$/.test(token);
}

export function tokenDePeticion(request) {
  const cabecera = request.headers.get("Authorization") || "";
  const coincide = /^Bearer\s+(\S+)$/i.exec(cabecera);
  if (!coincide) return null;
  return formatoValido(coincide[1]) ? coincide[1] : null;
}

export function enlaceDeAcceso(origen, token) {
  return `${String(origen).replace(/\/+$/, "")}/evento/#t=${token}`;
}

/**
 * Origen de los enlaces que se abren en OTRO dispositivo (el QR del jugador).
 *
 * Normalmente es el de la propia peticion. En pruebas locales el organizador
 * usa http://127.0.0.1 en el portatil, que un movil no puede abrir: la variable
 * EVT_URL_PUBLICA (la pone `npm run dev:lan`) da la direccion de la red local.
 * En produccion no se define.
 */
export function origenPublico(request, env) {
  const configurado = env && env.EVT_URL_PUBLICA ? String(env.EVT_URL_PUBLICA).trim() : "";
  if (configurado) {
    try {
      const url = new URL(configurado);
      if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
    } catch {
      // Valor mal escrito: se ignora y se usa el de la peticion.
    }
  }
  return new URL(request.url).origin;
}
