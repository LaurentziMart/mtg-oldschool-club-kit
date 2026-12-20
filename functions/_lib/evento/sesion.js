// Sesiones de participante, proteccion CSRF y limitacion de intentos.
//
// Es un sistema SEPARADO del de administracion (cookie oraculo_session, en
// functions/_lib/auth.js). Un participante nunca obtiene permisos de admin y
// un admin no necesita PIN. Las dos cookies conviven sin interferir.
//
// A diferencia de la sesion de admin, que es una cookie firmada sin estado,
// la del participante se guarda en evt_sesiones para poder REVOCARLA: el
// organizador tiene que poder cerrar la sesion de alguien durante el evento.

import { nuevoId, ahora, enMinutos, hashIp, auditar, registrar } from "./db.js";
import { generarToken, hashToken, tokenDePeticion, BYTES_TOKEN_JUGADOR } from "./token.js";
import { participanteHermano, CABECERA_PARTICIPANTE } from "./mis-eventos.js";

const COOKIE_SESION = "evt_sesion";
const COOKIE_CSRF = "evt_csrf";
const MINUTOS_SESION = 14 * 60; // cubre de sobra una jornada de torneo

// Limitacion de intentos. El PIN tiene 10^6 combinaciones, asi que la defensa
// real contra el ataque en linea es esta, no el coste del hash.
const INTENTOS_ANTES_DE_BLOQUEAR = 5;
const BLOQUEOS_MINUTOS = [1, 5, 15, 60]; // escalado por cada tanda de fallos
const MAX_FALLOS_POR_IP = 20;
const VENTANA_IP_MINUTOS = 15;

function leerCookie(request, nombre) {
  const cabecera = request.headers.get("Cookie") || "";
  for (const parte of cabecera.split(";")) {
    const [k, ...resto] = parte.trim().split("=");
    if (k === nombre) return resto.join("=");
  }
  return null;
}

function tokenAleatorio(bytes = 32) {
  const datos = crypto.getRandomValues(new Uint8Array(bytes));
  let hex = "";
  for (const b of datos) hex += b.toString(16).padStart(2, "0");
  return hex;
}

/**
 * Crea la sesion en base de datos y devuelve las dos cookies a enviar.
 * SameSite=Lax (no Strict) porque los jugadores llegan desde un QR, que es
 * una navegacion de nivel superior.
 */
export async function crearSesion(env, participanteId, request) {
  const id = tokenAleatorio(32);
  const csrf = tokenAleatorio(32);
  const expira = enMinutos(MINUTOS_SESION);

  await env.DB.prepare(
    `INSERT INTO evt_sesiones (id, participante_id, expira_en, user_agent) VALUES (?, ?, ?, ?)`
  )
    .bind(id, participanteId, expira, (request.headers.get("User-Agent") || "").slice(0, 200))
    .run();

  const comun = `Path=/; Secure; SameSite=Lax; Max-Age=${MINUTOS_SESION * 60}`;
  return {
    cookies: [
      `${COOKIE_SESION}=${id}; HttpOnly; ${comun}`,
      // El token CSRF debe poder leerlo el JavaScript de la pagina para
      // reenviarlo en la cabecera: por eso no es HttpOnly.
      `${COOKIE_CSRF}=${csrf}; ${comun}`,
    ],
    csrf,
    expira,
  };
}

export function cookiesDeCierre() {
  const comun = "Path=/; Secure; SameSite=Lax; Max-Age=0";
  return [`${COOKIE_SESION}=; HttpOnly; ${comun}`, `${COOKIE_CSRF}=; ${comun}`];
}

/**
 * Devuelve el participante autenticado, o null.
 *
 * Acepta dos vias y dice cual uso en `via`:
 *  - "token":  cabecera Authorization con el token del QR personal. Es la via
 *              principal del evento.
 *  - "cookie": sesion por nombre y PIN. Se mantiene como respaldo.
 *
 * Comprueba revocacion y estado en cada peticion: no basta con presentar algo.
 *
 * Con la cabecera X-Participante el jugador mira otro de sus eventos con el
 * mismo enlace (ver mis-eventos.js): se devuelve su participante en ese
 * evento, con `base` = el del enlace. Si no es la misma persona, se ignora.
 */
export async function participanteDeSesion(request, env) {
  const base = await participanteBase(request, env);
  if (!base) return null;
  const elegido = request.headers.get(CABECERA_PARTICIPANTE);
  if (!elegido || elegido === base.id) return base;
  const otro = await participanteHermano(env, base.id, elegido);
  return otro ? { ...base, ...otro, base: base.id } : base;
}

async function participanteBase(request, env) {
  const token = tokenDePeticion(request);
  if (token) return participanteDeToken(env, token);

  const id = leerCookie(request, COOKIE_SESION);
  if (!id) return null;

  const fila = await env.DB.prepare(
    `SELECT s.id AS sesion_id, s.expira_en, s.revocada_en,
            p.id, p.evento_id, p.nombre, p.alias, p.estado
       FROM evt_sesiones s
       JOIN evt_participantes p ON p.id = s.participante_id
      WHERE s.id = ?`
  )
    .bind(id)
    .first();

  if (!fila) return null;
  if (fila.revocada_en) return null;
  if (fila.expira_en <= ahora()) return null;
  if (fila.estado === "excluido") return null;

  return {
    via: "cookie",
    sesionId: fila.sesion_id,
    id: fila.id,
    eventoId: fila.evento_id,
    nombre: fila.nombre,
    alias: fila.alias,
    estado: fila.estado,
  };
}

// Minutos entre actualizaciones de ultimo_uso_en. Escribir en cada peticion
// multiplicaria las escrituras en D1 por el sondeo de 30 moviles sin aportar
// nada: basta con saber aproximadamente cuando se uso por ultima vez.
const MINUTOS_ENTRE_MARCAS_DE_USO = 10;

async function participanteDeToken(env, token) {
  const hash = await hashToken(token);
  const fila = await env.DB.prepare(
    `SELECT t.id AS token_id, t.ultimo_uso_en,
            p.id, p.evento_id, p.nombre, p.alias, p.estado
       FROM evt_tokens_participante t
       JOIN evt_participantes p ON p.id = t.participante_id
      WHERE t.token_hash = ? AND t.revocado_en IS NULL`
  )
    .bind(hash)
    .first();

  if (!fila) return null;
  if (fila.estado === "excluido") return null;

  if (!fila.ultimo_uso_en || fila.ultimo_uso_en < enMinutos(-MINUTOS_ENTRE_MARCAS_DE_USO)) {
    await env.DB.prepare(`UPDATE evt_tokens_participante SET ultimo_uso_en = ? WHERE id = ?`)
      .bind(ahora(), fila.token_id)
      .run();
  }

  return {
    via: "token",
    tokenId: fila.token_id,
    id: fila.id,
    eventoId: fila.evento_id,
    nombre: fila.nombre,
    alias: fila.alias,
    estado: fila.estado,
  };
}

/**
 * Crea un token nuevo para el participante y revoca los anteriores.
 * Devuelve el token en claro UNA sola vez: solo se guarda su hash.
 */
export async function emitirToken(env, participanteId, { revocarAnteriores = false } = {}) {
  const token = generarToken(BYTES_TOKEN_JUGADOR);
  const hash = await hashToken(token);
  const sentencias = [];
  // Por defecto los enlaces anteriores siguen valiendo: la mesa de control
  // necesita poder abrir el QR de cualquiera para ensenarselo, y si eso
  // cortase el enlace que ya tiene en su WhatsApp nadie se atreveria a mirarlo.
  // Para cortar de verdad (movil perdido, enlace filtrado) esta revocarTokens.
  if (revocarAnteriores) {
    sentencias.push(
      env.DB.prepare(
        `UPDATE evt_tokens_participante SET revocado_en = ? WHERE participante_id = ? AND revocado_en IS NULL`
      ).bind(ahora(), participanteId)
    );
  }
  sentencias.push(
    env.DB.prepare(
      `INSERT INTO evt_tokens_participante (id, participante_id, token_hash) VALUES (?, ?, ?)`
    ).bind(nuevoId(), participanteId, hash)
  );
  await env.DB.batch(sentencias);
  return token;
}

/** Corta todos los enlaces de un jugador. Devuelve cuantos ha cortado. */
export async function revocarTokens(env, participanteId) {
  const r = await env.DB.prepare(
    `UPDATE evt_tokens_participante SET revocado_en = ? WHERE participante_id = ? AND revocado_en IS NULL`
  )
    .bind(ahora(), participanteId)
    .run();
  return (r.meta && r.meta.changes) || 0;
}

/**
 * CSRF solo aplica a la via de cookie: el navegador adjunta las cookies solo,
 * pero nunca la cabecera Authorization. Con token no hay nada que proteger.
 */
export function comprobarCsrfSiCookie(request, participante) {
  if (participante && participante.via === "token") return { valido: true };
  return comprobarCsrf(request);
}

export async function revocarSesion(env, sesionId) {
  await env.DB.prepare(`UPDATE evt_sesiones SET revocada_en = ? WHERE id = ? AND revocada_en IS NULL`)
    .bind(ahora(), sesionId)
    .run();
}

export async function revocarSesionesDe(env, participanteId) {
  await env.DB.prepare(
    `UPDATE evt_sesiones SET revocada_en = ? WHERE participante_id = ? AND revocada_en IS NULL`
  )
    .bind(ahora(), participanteId)
    .run();
}

/**
 * Exige sesion de participante. Lanza una Response 401 si no la hay, igual
 * que hace requireAuth con el panel de administracion.
 */
export async function exigirParticipante(request, env) {
  const participante = await participanteDeSesion(request, env);
  if (!participante) {
    throw new Response(JSON.stringify({ error: "Sesion no valida o caducada", codigo: "sesion_invalida" }), {
      status: 401,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }
  return participante;
}

/**
 * Proteccion CSRF para operaciones mutables basadas en cookies.
 * Doble comprobacion: el token de la cabecera debe coincidir con el de la
 * cookie, y el Origin debe ser el propio sitio.
 */
export function comprobarCsrf(request) {
  const origen = request.headers.get("Origin");
  if (origen) {
    try {
      if (new URL(origen).host !== new URL(request.url).host) {
        return { valido: false, error: "Origen no permitido" };
      }
    } catch {
      return { valido: false, error: "Origen no valido" };
    }
  }

  const cookie = leerCookie(request, COOKIE_CSRF);
  const cabecera = request.headers.get("X-CSRF-Token");
  if (!cookie || !cabecera) return { valido: false, error: "Falta el token CSRF" };
  if (cookie.length !== cabecera.length) return { valido: false, error: "Token CSRF invalido" };

  let salida = 0;
  for (let i = 0; i < cookie.length; i++) salida |= cookie.charCodeAt(i) ^ cabecera.charCodeAt(i);
  if (salida !== 0) return { valido: false, error: "Token CSRF invalido" };

  return { valido: true };
}

// ---------------------------------------------------------------------
//  Limitacion de intentos
// ---------------------------------------------------------------------

export function minutosDeBloqueo(fallosPrevios) {
  const tanda = Math.floor(fallosPrevios / INTENTOS_ANTES_DE_BLOQUEAR) - 1;
  if (tanda < 0) return 0;
  return BLOQUEOS_MINUTOS[Math.min(tanda, BLOQUEOS_MINUTOS.length - 1)];
}

/**
 * Comprueba si el participante esta bloqueado ahora mismo.
 */
export function estaBloqueado(participante) {
  if (!participante || !participante.bloqueado_hasta) return false;
  return participante.bloqueado_hasta > ahora();
}

/**
 * Comprueba si una IP ha fallado demasiadas veces en la ventana reciente.
 * Se cuenta sobre la auditoria, que ya registra cada fallo, en lugar de
 * mantener una tabla aparte que pudiera desincronizarse.
 */
export async function ipDemasiadosFallos(env, ipHash) {
  const desde = enMinutos(-VENTANA_IP_MINUTOS);
  const fila = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM evt_auditoria
      WHERE ip_hash = ? AND accion = 'login_fallido' AND creado_en > ?`
  )
    .bind(ipHash, desde)
    .first();
  return (fila && fila.n ? fila.n : 0) >= MAX_FALLOS_POR_IP;
}

/**
 * Registra un intento fallido y aplica el bloqueo incremental.
 */
export async function registrarFallo(env, participante, request) {
  const ipHash = await hashIp(request, env);
  const fallos = (participante.intentos_fallidos || 0) + 1;
  const minutos = minutosDeBloqueo(fallos);
  const bloqueadoHasta = minutos > 0 ? enMinutos(minutos) : null;

  await env.DB.prepare(
    `UPDATE evt_participantes SET intentos_fallidos = ?, bloqueado_hasta = ?, actualizado_en = ? WHERE id = ?`
  )
    .bind(fallos, bloqueadoHasta, ahora(), participante.id)
    .run();

  await auditar(env, {
    eventoId: participante.evento_id,
    actor: `participante:${participante.id}`,
    accion: "login_fallido",
    entidad: "participante",
    entidadId: participante.id,
    detalle: { fallos, bloqueadoMinutos: minutos },
    ipHash,
  });

  registrar("warn", "login_fallido", { participante: participante.id, fallos, bloqueo_minutos: minutos });
  return { fallos, bloqueadoHasta, minutos };
}

export async function registrarAcierto(env, participante, request) {
  await env.DB.prepare(
    `UPDATE evt_participantes SET intentos_fallidos = 0, bloqueado_hasta = NULL, actualizado_en = ? WHERE id = ?`
  )
    .bind(ahora(), participante.id)
    .run();

  await auditar(env, {
    eventoId: participante.evento_id,
    actor: `participante:${participante.id}`,
    accion: "login_correcto",
    entidad: "participante",
    entidadId: participante.id,
    ipHash: await hashIp(request, env),
  });
}

export const CONSTANTES_SESION = {
  COOKIE_SESION,
  COOKIE_CSRF,
  MINUTOS_SESION,
  INTENTOS_ANTES_DE_BLOQUEAR,
  BLOQUEOS_MINUTOS,
  MAX_FALLOS_POR_IP,
  VENTANA_IP_MINUTOS,
};
