// Notificaciones Web Push para los jugadores, sin dependencias: solo WebCrypto.
//
// - Autenticacion VAPID (RFC 8292): un JWT ES256 firmado con la clave privada
//   del servidor, en la cabecera "Authorization: vapid t=<jwt>, k=<publica>".
// - Contenido cifrado (RFC 8291, codificacion aes128gcm de RFC 8188): ECDH P-256
//   con la clave del navegador, HKDF-SHA-256 y AES-128-GCM. El servicio push
//   (Google, Mozilla, Apple...) solo ve bytes cifrados.
//
// Claves (secretos de Pages; en local, en .dev.vars):
//   VAPID_PUBLIC_KEY   punto P-256 sin comprimir (65 bytes) en base64url. Es la
//                      que usa el navegador al suscribirse.
//   VAPID_PRIVATE_KEY  escalar d de la clave privada (32 bytes) en base64url.
//   VAPID_SUBJECT      opcional: contacto para los servicios push (mailto: o
//                      https:). Por defecto, la URL de la web.
// Se generan con: node scripts/generar-vapid.mjs
//
// Sin claves, todo es un no-op silencioso (se registra en el log): la web
// funciona igual, solo que sin notificaciones.
//
// Limite de subpeticiones: el plan gratuito de Workers admite 50 fetch() por
// invocacion, y cada notificacion es un fetch al servicio push del navegador.
// Por eso cada llamada a enviarAParticipantes envia como mucho
// MAX_ENVIOS_POR_LLAMADA (45), dejando margen para el resto de la peticion.
// Con unos 35 jugadores sobra; si hubiese mas suscripciones que hueco, primero
// va la mas reciente de cada jugador y despues las de sus otros dispositivos.
// (Las consultas a D1 van por binding y no cuentan para ese limite de 50.)

import { ahora, registrar } from "./db.js";
import { sqlMismaPersona } from "./mis-eventos.js";

export const MAX_ENVIOS_POR_LLAMADA = 45;
export const TTL_SEGUNDOS = 3600; // un aviso del torneo no sirve de nada horas despues
export const SUJETO_POR_DEFECTO = "https://oraculo-del-norte.pages.dev";
export const IDIOMAS = ["es", "en", "da", "de"];
const SEGUNDOS_VALIDEZ_JWT = 12 * 3600; // RFC 8292: como mucho 24 h
const MS_LIMITE_ENVIO = 6000;
const TAMANO_REGISTRO = 4096;
// Un mensaje cifrado no puede pasar de 4096 bytes en total: cabecera (86) +
// etiqueta GCM (16) + delimitador (1). Se deja margen.
const MAX_BYTES_CONTENIDO = 3000;
// Tras tantos fallos seguidos (no 404/410) la suscripcion se da por muerta.
const MAX_FALLOS = 15;

const codificador = new TextEncoder();

// ---------------------------------------------------------------------
//  base64url y bytes
// ---------------------------------------------------------------------

export function aB64u(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function deB64u(texto) {
  // Tolerante con lo que se pega en el panel de Cloudflare: comillas, saltos
  // de linea o la linea entera "VAPID_PUBLIC_KEY=..." que imprime el generador.
  const limpio = String(texto || "")
    .replace(/^\s*["']?\s*(?:VAPID_[A-Z_]+\s*=\s*)?["']?/, "")
    .replace(/["'\s]/g, "")
    .replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!/^[A-Za-z0-9+/]*$/.test(limpio)) throw new Error("base64url no valido");
  const bin = atob(limpio + "=".repeat((4 - (limpio.length % 4)) % 4));
  const salida = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) salida[i] = bin.charCodeAt(i);
  return salida;
}

function unir(...partes) {
  const total = partes.reduce((n, p) => n + p.length, 0);
  const salida = new Uint8Array(total);
  let i = 0;
  for (const p of partes) {
    salida.set(p, i);
    i += p.length;
  }
  return salida;
}

async function hmac(clave, datos) {
  const k = await crypto.subtle.importKey("raw", clave, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, datos));
}

// HKDF de un solo bloque (la salida nunca pasa de 32 bytes): RFC 5869 con
// HMAC-SHA-256, extract + expand, tal y como lo escribe la RFC 8291.
async function hkdf(sal, ikm, info, longitud) {
  const prk = await hmac(sal, ikm);
  return (await hmac(prk, unir(info, new Uint8Array([1])))).slice(0, longitud);
}

// ---------------------------------------------------------------------
//  Claves
// ---------------------------------------------------------------------

function jwkDe(publica, privada = null) {
  const jwk = { kty: "EC", crv: "P-256", x: aB64u(publica.slice(1, 33)), y: aB64u(publica.slice(33, 65)), ext: true };
  if (privada) jwk.d = aB64u(privada);
  return jwk;
}

function esPuntoP256(bytes) {
  return bytes instanceof Uint8Array && bytes.length === 65 && bytes[0] === 4;
}

/**
 * Configuracion VAPID a partir del entorno, o null si falta o no es valida.
 * Nunca lanza: sin claves, las notificaciones simplemente no salen.
 */
/** Diagnostico sin secretos: si hay claves y, si no valen, por que. */
export function estadoVapid(env) {
  if (!env || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return { configurado: false, motivo: `falta ${!env || !env.VAPID_PUBLIC_KEY ? "VAPID_PUBLIC_KEY" : "VAPID_PRIVATE_KEY"}` };
  }
  try {
    const publica = deB64u(env.VAPID_PUBLIC_KEY);
    const privada = deB64u(env.VAPID_PRIVATE_KEY);
    if (!esPuntoP256(publica)) return { configurado: false, motivo: `VAPID_PUBLIC_KEY no es una clave publica P-256 (${publica.length} bytes)` };
    if (privada.length !== 32) return { configurado: false, motivo: `VAPID_PRIVATE_KEY no mide 32 bytes (${privada.length})` };
    return { configurado: true, motivo: null };
  } catch (e) {
    return { configurado: false, motivo: String(e && e.message) };
  }
}

export function configVapid(env) {
  if (!env || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  try {
    const publica = deB64u(env.VAPID_PUBLIC_KEY);
    const privada = deB64u(env.VAPID_PRIVATE_KEY);
    if (!esPuntoP256(publica) || privada.length !== 32) throw new Error("longitud de clave incorrecta");
    const sujeto = String(env.VAPID_SUBJECT || "").trim() || SUJETO_POR_DEFECTO;
    return { publica, privada, publicaB64u: aB64u(publica), sujeto };
  } catch (e) {
    registrar("warn", "push_vapid_invalido", { error: String(e && e.message) });
    return null;
  }
}

export function pushConfigurado(env) {
  return configVapid(env) !== null;
}

// ---------------------------------------------------------------------
//  VAPID (RFC 8292)
// ---------------------------------------------------------------------

/** JWT ES256 para el servicio push de `audiencia` (su origen: https://host). */
export async function firmarVapid(config, audiencia, ahoraSeg = Math.floor(Date.now() / 1000)) {
  const cabecera = aB64u(codificador.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const cuerpo = aB64u(codificador.encode(JSON.stringify({ aud: audiencia, exp: ahoraSeg + SEGUNDOS_VALIDEZ_JWT, sub: config.sujeto })));
  const clave = await crypto.subtle.importKey("jwk", jwkDe(config.publica, config.privada), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  // WebCrypto devuelve la firma ya en formato r||s (64 bytes), que es el de JWS.
  const firma = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, clave, codificador.encode(`${cabecera}.${cuerpo}`));
  return `${cabecera}.${cuerpo}.${aB64u(firma)}`;
}

// ---------------------------------------------------------------------
//  Cifrado del contenido (RFC 8291 / RFC 8188)
// ---------------------------------------------------------------------

/**
 * Cifra `contenido` para la suscripcion { p256dh, auth } (ambas en base64url o
 * bytes). Devuelve el cuerpo completo del mensaje: cabecera aes128gcm
 * (sal, tamano de registro, clave publica del servidor) + texto cifrado.
 *
 * `fijo` solo es para las pruebas (vector de la RFC 8291, apendice A):
 * { sal, publica, privada } en bytes. En uso normal, sal y par de claves son
 * nuevos en cada mensaje.
 */
export async function cifrarContenido(contenido, suscripcion, fijo = null) {
  const datos = typeof contenido === "string" ? codificador.encode(contenido) : contenido;
  const uaPublica = typeof suscripcion.p256dh === "string" ? deB64u(suscripcion.p256dh) : suscripcion.p256dh;
  const secretoAuth = typeof suscripcion.auth === "string" ? deB64u(suscripcion.auth) : suscripcion.auth;
  if (!esPuntoP256(uaPublica)) throw new Error("p256dh no valida");
  if (secretoAuth.length < 16) throw new Error("auth no valida");

  const sal = fijo ? fijo.sal : crypto.getRandomValues(new Uint8Array(16));
  let asPrivada;
  let asPublica;
  if (fijo) {
    asPublica = fijo.publica;
    asPrivada = await crypto.subtle.importKey("jwk", jwkDe(fijo.publica, fijo.privada), { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  } else {
    const par = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    asPrivada = par.privateKey;
    asPublica = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  }

  const uaClave = await crypto.subtle.importKey("raw", uaPublica, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secretoEcdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaClave }, asPrivada, 256));

  // RFC 8291, seccion 3.4
  const infoClave = unir(codificador.encode("WebPush: info\0"), uaPublica, asPublica);
  const ikm = await hkdf(secretoAuth, secretoEcdh, infoClave, 32);
  const cek = await hkdf(sal, ikm, codificador.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(sal, ikm, codificador.encode("Content-Encoding: nonce\0"), 12);

  // Un solo registro: contenido + delimitador 0x02 (ultimo registro), sin relleno.
  const claro = unir(datos, new Uint8Array([2]));
  const claveAes = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, claveAes, claro));

  const cabecera = new Uint8Array(16 + 4 + 1 + asPublica.length);
  cabecera.set(sal, 0);
  new DataView(cabecera.buffer).setUint32(16, TAMANO_REGISTRO);
  cabecera[20] = asPublica.length;
  cabecera.set(asPublica, 21);
  return unir(cabecera, cifrado);
}

// ---------------------------------------------------------------------
//  Peticion al servicio push
// ---------------------------------------------------------------------

/** Lo que recibe el service worker: { titulo, texto, url, etiqueta }. */
export function contenidoDe(mensaje) {
  const recorta = (s, n) => {
    const t = String(s == null ? "" : s);
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  };
  const datos = {
    titulo: recorta(mensaje.titulo, 120),
    texto: recorta(mensaje.texto, 600),
    url: mensaje.url || "/evento/",
  };
  if (mensaje.etiqueta) datos.etiqueta = recorta(mensaje.etiqueta, 60);
  let bytes = codificador.encode(JSON.stringify(datos));
  if (bytes.length > MAX_BYTES_CONTENIDO) {
    datos.texto = recorta(datos.texto, 200);
    bytes = codificador.encode(JSON.stringify(datos));
  }
  return bytes;
}

/**
 * Construye la peticion HTTP para una suscripcion: { url, init } listos para
 * fetch(). `firmas` es una cache de JWT por origen del servicio push, para no
 * firmar uno por mensaje.
 */
export async function construirPeticion(suscripcion, mensaje, config, { ttl = TTL_SEGUNDOS, urgencia = "high", tema = null, firmas = null } = {}) {
  const audiencia = new URL(suscripcion.endpoint).origin;
  let jwt = firmas && firmas.get(audiencia);
  if (!jwt) {
    jwt = await firmarVapid(config, audiencia);
    if (firmas) firmas.set(audiencia, jwt);
  }
  const cuerpo = await cifrarContenido(contenidoDe(mensaje), suscripcion);
  const cabeceras = {
    Authorization: `vapid t=${jwt}, k=${config.publicaB64u}`,
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: String(ttl),
    Urgency: urgencia,
  };
  // Topic (RFC 8030): un aviso nuevo con el mismo tema sustituye al que aun no
  // se haya entregado. Solo admite base64url y hasta 32 caracteres.
  if (tema) cabeceras.Topic = String(tema).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  return { url: suscripcion.endpoint, init: { method: "POST", headers: cabeceras, body: cuerpo } };
}

// ---------------------------------------------------------------------
//  Envio a los jugadores
// ---------------------------------------------------------------------

export function normalizarIdioma(valor) {
  const v = String(valor || "").toLowerCase().slice(0, 2);
  return IDIOMAS.includes(v) ? v : "es";
}

// La mas reciente de cada jugador primero; despues, sus otros dispositivos.
function priorizar(filas, maximo) {
  const vistos = new Set();
  const primeras = [];
  const resto = [];
  for (const f of filas) {
    if (vistos.has(f.participante_id)) resto.push(f);
    else {
      vistos.add(f.participante_id);
      primeras.push(f);
    }
  }
  return { lista: [...primeras, ...resto].slice(0, maximo), omitidas: Math.max(0, filas.length - maximo) };
}

/**
 * Envia una notificacion a los jugadores del evento.
 *
 * participanteIds: lista de ids, o null para todos los suscritos del evento.
 * mensajes: { es: {titulo, texto, url?, etiqueta?}, en: ..., da: ... } (falta
 *   un idioma -> se usa "es"), o una funcion (participanteId, idioma) que
 *   devuelve el mensaje de ese jugador (o null para no enviarle nada): asi
 *   cada uno recibe su mesa y su rival.
 * opciones: { ttl, urgencia, tema, fetch }
 *
 * Nunca lanza. Devuelve { enviados, fallidos, borrados, omitidos, motivo? }.
 * Un 404/410 del servicio push significa que la suscripcion ya no existe: se
 * borra. Cualquier otro fallo se anota en la suscripcion (fallos, ultimo_error).
 */
export async function enviarAParticipantes(env, eventoId, participanteIds, mensajes, opciones = {}) {
  const resultado = { enviados: 0, fallidos: 0, borrados: 0, omitidos: 0 };
  const config = configVapid(env);
  if (!config) {
    registrar("info", "push_sin_vapid", { evento_id: eventoId });
    return { ...resultado, motivo: "sin_vapid" };
  }
  if (Array.isArray(participanteIds) && participanteIds.length === 0) return resultado;

  try {
    // Tambien los moviles que se suscribieron desde el enlace de otro evento
    // de la misma persona (mismo email o telefono, ver mis-eventos.js): con un enlace el
    // jugador sigue todos sus eventos. Su participante_id se traduce al de
    // este evento. Si un movil esta en las dos listas, vale la de este evento.
    const { results } = await env.DB.prepare(
      `SELECT id, participante_id, endpoint, p256dh, auth, COALESCE((SELECT i.idioma FROM evt_push_idiomas i WHERE i.endpoint = evt_push_suscripciones.endpoint), evt_push_suscripciones.idioma) AS idioma, fallos, creada_en, 0 AS ajena
         FROM evt_push_suscripciones
        WHERE evento_id = ?
       UNION ALL
       SELECT s.id, p.id AS participante_id, s.endpoint, s.p256dh, s.auth, COALESCE((SELECT i.idioma FROM evt_push_idiomas i WHERE i.endpoint = s.endpoint), s.idioma) AS idioma, s.fallos, s.creada_en, 1 AS ajena
         FROM evt_push_suscripciones s
         JOIN evt_participantes_contacto cs ON cs.participante_id = s.participante_id
         JOIN evt_participantes_contacto cp ON ${sqlMismaPersona("cs", "cp")}
         JOIN evt_participantes p ON p.id = cp.participante_id AND p.evento_id = ? AND p.estado <> 'excluido'
        WHERE s.evento_id <> ?
        ORDER BY ajena ASC, creada_en DESC`
    )
      .bind(eventoId, eventoId, eventoId)
      .all();
    const filtro = Array.isArray(participanteIds) ? new Set(participanteIds) : null;
    const vistos = new Set();
    const candidatas = (results || []).filter((f) => {
      if (vistos.has(f.endpoint)) return false;
      vistos.add(f.endpoint);
      return !filtro || filtro.has(f.participante_id);
    });
    const { lista, omitidas } = priorizar(candidatas, MAX_ENVIOS_POR_LLAMADA);
    resultado.omitidos = omitidas;
    if (omitidas > 0) registrar("warn", "push_tope_envios", { evento_id: eventoId, omitidas, tope: MAX_ENVIOS_POR_LLAMADA });

    const hacerFetch = opciones.fetch || fetch;
    const firmas = new Map();
    const sentencias = [];
    const momento = ahora();

    await Promise.all(
      lista.map(async (s) => {
        const idioma = normalizarIdioma(s.idioma);
        const mensaje = typeof mensajes === "function" ? mensajes(s.participante_id, idioma) : mensajes[idioma] || mensajes.es;
        if (!mensaje) return;
        let estado = 0;
        let error = null;
        try {
          const { url, init } = await construirPeticion(s, mensaje, config, { ...opciones, firmas });
          const senal = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(MS_LIMITE_ENVIO) : undefined;
          const r = await hacerFetch(url, { ...init, signal: senal });
          estado = r.status;
          if (!r.ok) error = `${r.status} ${(await r.text().catch(() => "")).slice(0, 160)}`.trim();
        } catch (e) {
          error = String((e && e.message) || e).slice(0, 160);
        }

        if (!error) {
          resultado.enviados++;
          sentencias.push(
            env.DB.prepare(`UPDATE evt_push_suscripciones SET ultimo_envio_en = ?, fallos = 0, ultimo_error = NULL WHERE id = ?`).bind(momento, s.id)
          );
        } else if (estado === 404 || estado === 410 || (s.fallos || 0) + 1 >= MAX_FALLOS) {
          resultado.borrados++;
          sentencias.push(env.DB.prepare(`DELETE FROM evt_push_suscripciones WHERE id = ?`).bind(s.id));
        } else {
          resultado.fallidos++;
          sentencias.push(
            env.DB.prepare(`UPDATE evt_push_suscripciones SET fallos = fallos + 1, ultimo_error = ? WHERE id = ?`).bind(
              `${momento} ${error}`.slice(0, 200),
              s.id
            )
          );
        }
      })
    );

    if (sentencias.length > 0) await env.DB.batch(sentencias);
    registrar("info", "push_enviado", { evento_id: eventoId, ...resultado });
    return resultado;
  } catch (e) {
    registrar("error", "push_fallido", { evento_id: eventoId, error: String(e && e.message) });
    return { ...resultado, motivo: "error" };
  }
}

