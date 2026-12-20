// Notificaciones push a los jugadores: suscripciones, textos y avisos del torneo.
//
// - El jugador las activa desde su pantalla (public/evento-assets/
//   notificaciones.js). Su navegador nos da una suscripcion Web Push, que se
//   guarda con el idioma en que quiere los avisos (es, en, da, de).
// - Salen solas en los mismos momentos que alimentan la cola de WhatsApp:
//   emparejamientos publicados (cada uno con SU mesa y SU rival), inicio de
//   ronda, avisos de tiempo y clasificacion final. Ademas, la mesa de control
//   puede mandar un aviso libre a todos.
// - El protocolo (VAPID, cifrado, limite de envios) esta en push.js. Sin claves
//   VAPID nada de esto hace nada, y un fallo aqui nunca toca el torneo: las
//   funciones notificarX no lanzan nunca.
//
// Ajuste del evento (evt_ajustes): push_automaticas = false apaga los avisos
// automaticos; el aviso libre de la mesa de control sigue funcionando.

import { nuevoId, ahora, ajustes, guardarAjuste, auditar, registrar, texto } from "./db.js";
import { enviarAParticipantes, pushConfigurado, configVapid, normalizarIdioma, deB64u } from "./push.js";
import { claveAvisoTiempo } from "./outbox.js";

export const MAX_SUSCRIPCIONES_POR_JUGADOR = 5;
// Los que admite el CHECK de evt_push_suscripciones.idioma (migracion 007).
const IDIOMAS_COLUMNA = ["es", "en", "da"];
export const MAX_TITULO = 80;
export const MAX_TEXTO = 300;
const URL_JUGADOR = "/evento/";

// ---------------------------------------------------------------------
//  Textos (es, en, da, de)
// ---------------------------------------------------------------------

const FASES = {
  es: { cuartos: "Cuartos de final", semifinales: "Semifinales", final: "Final", ronda: (n) => `Ronda ${n}` },
  en: { cuartos: "Quarterfinals", semifinales: "Semifinals", final: "Final", ronda: (n) => `Round ${n}` },
  da: { cuartos: "Kvartfinaler", semifinales: "Semifinaler", final: "Finale", ronda: (n) => `Runde ${n}` },
  de: { cuartos: "Viertelfinale", semifinales: "Halbfinale", final: "Finale", ronda: (n) => `Runde ${n}` },
};

function etiqueta(idioma, d) {
  const f = FASES[idioma];
  return ["cuartos", "semifinales", "final"].includes(d.fase) ? f[d.fase] : f.ronda(d.ronda);
}

// Juegos empatados del resultado que el rival ha enviado ("" si no hay).
const EMPATADOS = {
  es: (n) => (n ? ` (${n} ${n === 1 ? "juego empatado" : "juegos empatados"})` : ""),
  en: (n) => (n ? ` (${n} ${n === 1 ? "drawn game" : "drawn games"})` : ""),
  da: (n) => (n ? ` (${n} ${n === 1 ? "uafgjort spil" : "uafgjorte spil"})` : ""),
  de: (n) => (n ? ` (${n} ${n === 1 ? "Spiel unentschieden" : "Spiele unentschieden"})` : ""),
};

const TEXTOS = {
  es: {
    emparejamiento: (d) => ({ titulo: etiqueta("es", d), texto: `Mesa ${d.mesa} contra ${d.rival}` }),
    bye: (d) => ({ titulo: etiqueta("es", d), texto: "Tienes bye esta ronda: cuenta como victoria 2-0." }),
    inicio_ronda: (d) => ({ titulo: `${etiqueta("es", d)}: ¡a jugar!`, texto: `El reloj está en marcha: ${d.minutos} minutos. Mesa ${d.mesa}.` }),
    aviso_tiempo: (d) => ({ titulo: etiqueta("es", d), texto: d.minutos === 1 ? "Queda 1 minuto." : `Quedan ${d.minutos} minutos.` }),
    fin_tiempo: (d) => ({ titulo: `${etiqueta("es", d)}: ¡tiempo!`, texto: "Se acabó el tiempo de ronda: terminad el turno en curso y jugad los turnos adicionales." }),
    clasificacion: (d) => ({ titulo: "Clasificación final", texto: `Has quedado en el puesto ${d.puesto}. ¡Gracias por jugar!` }),
    campeon: (d) => ({ titulo: "¡Campeón!", texto: `Has ganado ${d.evento}. ¡Enhorabuena!` }),
    resultado_pendiente: (d) => ({
      titulo: `${etiqueta("es", d)}: confirma el resultado`,
      texto: `${d.rival} ha enviado el resultado: tú ${d.mios} - ${d.suyos} ${d.rival}${EMPATADOS.es(d.empatados)}. Entra para confirmarlo o rechazarlo.`,
    }),
    resultado_apuntado: (d) => ({
      titulo: `${etiqueta("es", d)}: resultado apuntado`,
      texto: `${d.rival} ha apuntado el resultado: tú ${d.mios} - ${d.suyos} ${d.rival}${EMPATADOS.es(d.empatados)}. Si no es correcto, díselo al organizador.`,
    }),
  },
  en: {
    emparejamiento: (d) => ({ titulo: etiqueta("en", d), texto: `Table ${d.mesa} against ${d.rival}` }),
    bye: (d) => ({ titulo: etiqueta("en", d), texto: "You have a bye this round: it counts as a 2-0 win." }),
    inicio_ronda: (d) => ({ titulo: `${etiqueta("en", d)}: time to play!`, texto: `The clock is running: ${d.minutos} minutes. Table ${d.mesa}.` }),
    aviso_tiempo: (d) => ({ titulo: etiqueta("en", d), texto: d.minutos === 1 ? "1 minute left." : `${d.minutos} minutes left.` }),
    fin_tiempo: (d) => ({ titulo: `${etiqueta("en", d)}: time!`, texto: "Time is up: finish the current turn and play the additional turns." }),
    clasificacion: (d) => ({ titulo: "Final standings", texto: `You finished in place ${d.puesto}. Thanks for playing!` }),
    campeon: (d) => ({ titulo: "Champion!", texto: `You won ${d.evento}. Congratulations!` }),
    resultado_pendiente: (d) => ({
      titulo: `${etiqueta("en", d)}: confirm the result`,
      texto: `${d.rival} has sent the result: you ${d.mios} - ${d.suyos} ${d.rival}${EMPATADOS.en(d.empatados)}. Open your page to confirm or reject it.`,
    }),
    resultado_apuntado: (d) => ({
      titulo: `${etiqueta("en", d)}: result recorded`,
      texto: `${d.rival} recorded the result: you ${d.mios} - ${d.suyos} ${d.rival}${EMPATADOS.en(d.empatados)}. If it is wrong, tell the organiser.`,
    }),
  },
  da: {
    emparejamiento: (d) => ({ titulo: etiqueta("da", d), texto: `Bord ${d.mesa} mod ${d.rival}` }),
    bye: (d) => ({ titulo: etiqueta("da", d), texto: "Du har bye i denne runde: det tæller som en 2-0-sejr." }),
    inicio_ronda: (d) => ({ titulo: `${etiqueta("da", d)}: spil!`, texto: `Uret kører: ${d.minutos} minutter. Bord ${d.mesa}.` }),
    aviso_tiempo: (d) => ({ titulo: etiqueta("da", d), texto: d.minutos === 1 ? "1 minut tilbage." : `${d.minutos} minutter tilbage.` }),
    fin_tiempo: (d) => ({ titulo: `${etiqueta("da", d)}: tiden er gået!`, texto: "Rundetiden er slut: gør den aktuelle tur færdig og spil de ekstra ture." }),
    clasificacion: (d) => ({ titulo: "Slutstilling", texto: `Du sluttede som nr. ${d.puesto}. Tak fordi du spillede!` }),
    campeon: (d) => ({ titulo: "Mester!", texto: `Du har vundet ${d.evento}. Tillykke!` }),
    resultado_pendiente: (d) => ({
      titulo: `${etiqueta("da", d)}: bekræft resultatet`,
      texto: `${d.rival} har sendt resultatet: dig ${d.mios} - ${d.suyos} ${d.rival}${EMPATADOS.da(d.empatados)}. Åbn din side for at bekræfte eller afvise det.`,
    }),
    resultado_apuntado: (d) => ({
      titulo: `${etiqueta("da", d)}: resultatet er noteret`,
      texto: `${d.rival} har noteret resultatet: dig ${d.mios} - ${d.suyos} ${d.rival}${EMPATADOS.da(d.empatados)}. Sig til arrangøren, hvis det er forkert.`,
    }),
  },
  de: {
    emparejamiento: (d) => ({ titulo: etiqueta("de", d), texto: `Tisch ${d.mesa} gegen ${d.rival}` }),
    bye: (d) => ({ titulo: etiqueta("de", d), texto: "Du hast in dieser Runde ein Bye: Es zählt als 2:0-Sieg." }),
    inicio_ronda: (d) => ({ titulo: `${etiqueta("de", d)}: Los geht's!`, texto: `Die Uhr läuft: ${d.minutos} Minuten. Tisch ${d.mesa}.` }),
    aviso_tiempo: (d) => ({ titulo: etiqueta("de", d), texto: d.minutos === 1 ? "Noch 1 Minute." : `Noch ${d.minutos} Minuten.` }),
    fin_tiempo: (d) => ({ titulo: `${etiqueta("de", d)}: Zeit!`, texto: "Die Rundenzeit ist vorbei: Beendet den laufenden Zug und spielt die Zusatzzüge." }),
    clasificacion: (d) => ({ titulo: "Endwertung", texto: `Du bist auf Platz ${d.puesto} gelandet. Danke fürs Mitspielen!` }),
    campeon: (d) => ({ titulo: "Champion!", texto: `Du hast ${d.evento} gewonnen. Glückwunsch!` }),
    resultado_pendiente: (d) => ({
      titulo: `${etiqueta("de", d)}: Ergebnis bestätigen`,
      texto: `${d.rival} hat das Ergebnis gesendet: du ${d.mios} - ${d.suyos} ${d.rival}${EMPATADOS.de(d.empatados)}. Öffne deine Seite, um es zu bestätigen oder abzulehnen.`,
    }),
    resultado_apuntado: (d) => ({
      titulo: `${etiqueta("de", d)}: Ergebnis eingetragen`,
      texto: `${d.rival} hat das Ergebnis eingetragen: du ${d.mios} - ${d.suyos} ${d.rival}${EMPATADOS.de(d.empatados)}. Sag dem Veranstalter Bescheid, wenn es falsch ist.`,
    }),
  },
};

/** { titulo, texto } del aviso `tipo` en `idioma` (por defecto, espanol). */
export function textoNotificacion(tipo, idioma, datos = {}) {
  const tabla = TEXTOS[normalizarIdioma(idioma)];
  const fn = tabla[tipo] || TEXTOS.es[tipo];
  if (!fn) throw new Error(`Aviso desconocido: ${tipo}`);
  return fn(datos);
}

// ---------------------------------------------------------------------
//  Suscripciones
// ---------------------------------------------------------------------

// Servicios push de los navegadores. Solo se admiten estos para que nadie use
// el servidor para lanzar peticiones a cualquier sitio.
const SERVICIOS_PUSH = ["fcm.googleapis.com", "android.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];
const HOSTS_LOCALES = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Un endpoint https de un servicio push conocido. En desarrollo (el propio
 * servidor responde en localhost) tambien uno local, para las pruebas e2e.
 */
export function endpointPermitido(endpoint, urlPeticion) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol === "https:" && SERVICIOS_PUSH.some((s) => host === s || host.endsWith(`.${s}`))) return true;
  try {
    const local = HOSTS_LOCALES.includes(new URL(urlPeticion).hostname);
    return local && HOSTS_LOCALES.includes(host) && (url.protocol === "http:" || url.protocol === "https:");
  } catch {
    return false;
  }
}

function longitudB64u(valor) {
  try {
    return deB64u(valor).length;
  } catch {
    return -1;
  }
}

/** Valida el JSON de PushSubscription que manda el navegador. */
export function validarSuscripcion(s, urlPeticion) {
  if (!s || typeof s !== "object") return { ok: false, status: 400, error: "Falta la suscripción" };
  const endpoint = typeof s.endpoint === "string" ? s.endpoint.trim() : "";
  const claves = s.keys && typeof s.keys === "object" ? s.keys : {};
  if (!endpoint || endpoint.length > 1000 || !endpointPermitido(endpoint, urlPeticion)) {
    return { ok: false, status: 400, error: "Servicio de notificaciones no admitido" };
  }
  const p256dh = String(claves.p256dh || "").replace(/=+$/, "");
  const auth = String(claves.auth || "").replace(/=+$/, "");
  if (longitudB64u(p256dh) !== 65 || deB64u(p256dh)[0] !== 4 || longitudB64u(auth) !== 16) {
    return { ok: false, status: 400, error: "Claves de suscripción no válidas" };
  }
  return { ok: true, suscripcion: { endpoint, p256dh, auth } };
}

/**
 * Guarda (o actualiza) la suscripcion del jugador. Si el mismo navegador ya
 * estaba suscrito con otro jugador (movil prestado), pasa a este.
 */
export async function guardarSuscripcion(env, participante, cuerpo, urlPeticion) {
  if (!pushConfigurado(env)) return { ok: false, status: 409, error: "Las notificaciones no están configuradas" };
  const v = validarSuscripcion(cuerpo && cuerpo.suscripcion, urlPeticion);
  if (!v.ok) return v;
  const { endpoint, p256dh, auth } = v.suscripcion;
  const idioma = normalizarIdioma(cuerpo.idioma);
  const momento = ahora();
  // El CHECK de la 007 solo admite es, en y da: el idioma de verdad va en
  // evt_push_idiomas (migracion 009) y aqui uno que la columna acepta.
  const idiomaColumna = IDIOMAS_COLUMNA.includes(idioma) ? idioma : "en";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO evt_push_idiomas (endpoint, idioma, actualizado_en) VALUES (?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET idioma = excluded.idioma, actualizado_en = excluded.actualizado_en`
    ).bind(endpoint, idioma, momento),
    env.DB.prepare(
      `INSERT INTO evt_push_suscripciones (id, evento_id, participante_id, endpoint, p256dh, auth, idioma, creada_en, actualizada_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET
         evento_id = excluded.evento_id, participante_id = excluded.participante_id,
         p256dh = excluded.p256dh, auth = excluded.auth, idioma = excluded.idioma,
         actualizada_en = excluded.actualizada_en, fallos = 0, ultimo_error = NULL`
    ).bind(nuevoId(), participante.eventoId, participante.id, endpoint, p256dh, auth, idiomaColumna, momento, momento),
    // Como mucho unas pocas por jugador: las mas antiguas sobran.
    env.DB.prepare(
      `DELETE FROM evt_push_suscripciones
        WHERE participante_id = ?
          AND id NOT IN (SELECT id FROM evt_push_suscripciones WHERE participante_id = ?
                          ORDER BY actualizada_en DESC, rowid DESC LIMIT ?)`
    ).bind(participante.id, participante.id, MAX_SUSCRIPCIONES_POR_JUGADOR),
  ]);
  registrar("info", "push_suscripcion", { participante: participante.id, idioma });
  return { ok: true, idioma };
}

export async function quitarSuscripcion(env, participante, endpoint) {
  const fin = texto(endpoint, 1000);
  if (!fin) return { ok: false, status: 400, error: "Falta el endpoint" };
  const r = await env.DB.prepare(`DELETE FROM evt_push_suscripciones WHERE endpoint = ? AND participante_id = ?`)
    .bind(fin, participante.id)
    .run();
  return { ok: true, borrada: Boolean(r.meta && r.meta.changes > 0) };
}

export function clavePublica(env) {
  const config = configVapid(env);
  return config ? config.publicaB64u : null;
}

// ---------------------------------------------------------------------
//  Mesa de control
// ---------------------------------------------------------------------

export async function resumenNotificacionesAdmin(env, evento) {
  const config = await ajustes(env, evento.id);
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.nombre, p.alias, COUNT(s.id) AS dispositivos,
            GROUP_CONCAT(DISTINCT COALESCE((SELECT i.idioma FROM evt_push_idiomas i WHERE i.endpoint = s.endpoint), s.idioma)) AS idiomas,
            MAX(s.ultimo_envio_en) AS ultimo_envio,
            SUM(CASE WHEN s.fallos > 0 THEN 1 ELSE 0 END) AS con_fallos
       FROM evt_push_suscripciones s
       JOIN evt_participantes p ON p.id = s.participante_id
      WHERE s.evento_id = ?
      GROUP BY p.id
      ORDER BY p.nombre COLLATE NOCASE`
  )
    .bind(evento.id)
    .all();
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM evt_participantes WHERE evento_id = ? AND estado <> 'excluido'`)
    .bind(evento.id)
    .first();
  const jugadores = (results || []).map((f) => ({
    id: f.id,
    nombre: f.nombre,
    alias: f.alias || null,
    dispositivos: f.dispositivos,
    idiomas: String(f.idiomas || "").split(",").filter(Boolean),
    ultimo_envio: f.ultimo_envio || null,
    con_fallos: f.con_fallos || 0,
  }));
  return {
    evento: { id: evento.id, nombre: evento.nombre },
    configurado: pushConfigurado(env),
    automaticas: config.push_automaticas !== false,
    suscritos: jugadores.length,
    dispositivos: jugadores.reduce((n, j) => n + j.dispositivos, 0),
    total_jugadores: total ? total.n : 0,
    jugadores,
  };
}

export async function configurarAutomaticas(env, evento, activas) {
  await guardarAjuste(env, evento.id, "push_automaticas", activas === true);
  await auditar(env, { eventoId: evento.id, actor: "admin", accion: "push_automaticas", detalle: { activas: activas === true } });
  return { ok: true };
}

/** Aviso libre de la organizacion a todos los suscritos (mismo texto en todos los idiomas). */
export async function enviarMensajeLibre(env, evento, { titulo, texto: cuerpo }) {
  if (!pushConfigurado(env)) return { ok: false, status: 409, error: "Faltan las claves VAPID: las notificaciones no están configuradas" };
  const t = texto(titulo, MAX_TITULO) || evento.nombre || "Oráculo del Norte";
  const c = texto(cuerpo, MAX_TEXTO);
  if (!c) return { ok: false, status: 400, error: "Escribe el texto del aviso" };
  const resultado = await enviarAParticipantes(env, evento.id, null, { es: { titulo: t, texto: c, url: URL_JUGADOR } });
  await auditar(env, { eventoId: evento.id, actor: "admin", accion: "push_aviso_libre", detalle: { titulo: t, ...resultado } });
  return { ok: true, resultado };
}

// ---------------------------------------------------------------------
//  Avisos automaticos del torneo
// ---------------------------------------------------------------------

async function automaticasActivas(env, eventoId) {
  if (!pushConfigurado(env)) {
    registrar("info", "push_sin_vapid", { evento_id: eventoId });
    return false;
  }
  return (await ajustes(env, eventoId)).push_automaticas !== false;
}

async function rondaDe(env, rondaId) {
  return env.DB.prepare(`SELECT r.*, t.evento_id FROM evt_rondas r JOIN evt_torneos t ON t.id = r.torneo_id WHERE r.id = ?`)
    .bind(rondaId)
    .first();
}

// Mesa y rival de cada jugador de la ronda: Map(participanteId -> { mesa, bye, rival }).
async function mesasDeLaRonda(env, rondaId, { soloJugando = false } = {}) {
  const { results } = await env.DB.prepare(
    `SELECT e.mesa, e.es_bye, e.jugador_a_id, e.jugador_b_id,
            pa.nombre AS nombre_a, pa.alias AS alias_a, pb.nombre AS nombre_b, pb.alias AS alias_b,
            (SELECT COUNT(*) FROM evt_resultados r
              WHERE r.emparejamiento_id = e.id AND r.vigente = 1 AND r.estado IN ('confirmado','anulado','en_disputa')) AS cerrados
       FROM evt_emparejamientos e
       JOIN evt_participantes pa ON pa.id = e.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = e.jugador_b_id
      WHERE e.ronda_id = ? AND e.anulado = 0`
  )
    .bind(rondaId)
    .all();
  const mapa = new Map();
  for (const m of results || []) {
    // "Jugando": sin resultado cerrado ni en disputa (esos ya no miran el reloj).
    if (soloJugando && (m.es_bye || m.cerrados > 0)) continue;
    if (m.es_bye) {
      mapa.set(m.jugador_a_id, { mesa: m.mesa, bye: true, rival: null });
      continue;
    }
    mapa.set(m.jugador_a_id, { mesa: m.mesa, bye: false, rival: m.alias_b || m.nombre_b });
    if (m.jugador_b_id) mapa.set(m.jugador_b_id, { mesa: m.mesa, bye: false, rival: m.alias_a || m.nombre_a });
  }
  return mapa;
}

function conDestino(t, etiquetaAviso) {
  return { ...t, url: URL_JUGADOR, etiqueta: etiquetaAviso };
}

/** Emparejamientos publicados: a cada jugador, su mesa y su rival (o su bye). */
export async function notificarEmparejamientos(env, rondaId) {
  try {
    const ronda = await rondaDe(env, rondaId);
    if (!ronda || !(await automaticasActivas(env, ronda.evento_id))) return null;
    const mesas = await mesasDeLaRonda(env, rondaId);
    const datos = { ronda: ronda.numero, fase: ronda.fase };
    return await enviarAParticipantes(env, ronda.evento_id, [...mesas.keys()], (pid, idioma) => {
      const m = mesas.get(pid);
      if (!m) return null;
      const tipo = m.bye ? "bye" : "emparejamiento";
      return conDestino(textoNotificacion(tipo, idioma, { ...datos, mesa: m.mesa, rival: m.rival }), `ronda-${ronda.numero}`);
    });
  } catch (e) {
    registrar("error", "push_emparejamientos_fallido", { ronda: rondaId, error: String(e && e.message) });
    return null;
  }
}

/** Arranca el reloj: a los que juegan (no al del bye), con su mesa. */
export async function notificarInicioRonda(env, rondaId, minutos) {
  try {
    const ronda = await rondaDe(env, rondaId);
    if (!ronda || !(await automaticasActivas(env, ronda.evento_id))) return null;
    const mesas = await mesasDeLaRonda(env, rondaId, { soloJugando: true });
    const datos = { ronda: ronda.numero, fase: ronda.fase, minutos };
    return await enviarAParticipantes(env, ronda.evento_id, [...mesas.keys()], (pid, idioma) => {
      const m = mesas.get(pid);
      return m ? conDestino(textoNotificacion("inicio_ronda", idioma, { ...datos, mesa: m.mesa }), `ronda-${ronda.numero}`) : null;
    });
  } catch (e) {
    registrar("error", "push_inicio_ronda_fallido", { ronda: rondaId, error: String(e && e.message) });
    return null;
  }
}

/**
 * Aviso de tiempo de ronda a los que siguen jugando. Se llama con cada latido
 * de la extension: la clave en evt_push_avisos impide repetirlo.
 */
export async function notificarAvisoTiempo(env, eventoId, ronda, extension, minuto) {
  try {
    if (!(await automaticasActivas(env, eventoId))) return null;
    const r = await env.DB.prepare(`INSERT INTO evt_push_avisos (clave, evento_id) VALUES (?, ?) ON CONFLICT (clave) DO NOTHING`)
      .bind(`push:${claveAvisoTiempo(ronda.id, extension, minuto)}`, eventoId)
      .run();
    if (!(r.meta && r.meta.changes > 0)) return null;
    const mesas = await mesasDeLaRonda(env, ronda.id, { soloJugando: true });
    const tipo = minuto === 0 ? "fin_tiempo" : "aviso_tiempo";
    const datos = { ronda: ronda.numero, fase: ronda.fase, minutos: minuto };
    return await enviarAParticipantes(
      env,
      eventoId,
      [...mesas.keys()],
      (pid, idioma) => conDestino(textoNotificacion(tipo, idioma, datos), `tiempo-${ronda.numero}`),
      // Un aviso de tiempo viejo es mentira: caduca pronto y el nuevo sustituye al anterior.
      { ttl: minuto === 0 ? 300 : 120, tema: `tiempo-${ronda.numero}` }
    );
  } catch (e) {
    registrar("error", "push_aviso_tiempo_fallido", { evento_id: eventoId, error: String(e && e.message) });
    return null;
  }
}

/**
 * Un jugador ha enviado el resultado de su mesa: aviso a su rival para que lo
 * confirme o lo rechace. Los juegos van desde el punto de vista de quien lo
 * recibe (los suyos primero).
 */
export async function notificarResultadoPendiente(env, { eventoId, ronda, fase, rivalId, proponente, mios, suyos, empatados }) {
  try {
    if (!rivalId || !(await automaticasActivas(env, eventoId))) return null;
    const datos = { ronda, fase, rival: proponente, mios, suyos, empatados };
    return await enviarAParticipantes(
      env,
      eventoId,
      [rivalId],
      (pid, idioma) => conDestino(textoNotificacion("resultado_pendiente", idioma, datos), `resultado-${ronda}`),
      { tema: `resultado-${ronda}` }
    );
  } catch (e) {
    registrar("error", "push_resultado_pendiente_fallido", { evento_id: eventoId, error: String(e && e.message) });
    return null;
  }
}

/**
 * Un jugador ha apuntado el resultado de su mesa y vale ya: aviso al rival para
 * que lo sepa, no para que confirme nada. Los juegos van desde el punto de
 * vista de quien lo recibe (los suyos primero).
 */
export async function notificarResultadoApuntado(env, { eventoId, ronda, fase, rivalId, proponente, mios, suyos, empatados }) {
  try {
    if (!rivalId || !(await automaticasActivas(env, eventoId))) return null;
    const datos = { ronda, fase, rival: proponente, mios, suyos, empatados };
    return await enviarAParticipantes(
      env,
      eventoId,
      [rivalId],
      (pid, idioma) => conDestino(textoNotificacion("resultado_apuntado", idioma, datos), `resultado-${ronda}`),
      { tema: `resultado-${ronda}` }
    );
  } catch (e) {
    registrar("error", "push_resultado_apuntado_fallido", { evento_id: eventoId, error: String(e && e.message) });
    return null;
  }
}

/** Fin del torneo: a cada jugador, su puesto (o la enhorabuena al campeon). */
export async function notificarClasificacionFinal(env, evento, filas) {
  try {
    if (!(await automaticasActivas(env, evento.id))) return null;
    const puestos = new Map((filas || []).map((f) => [f.id, f]));
    return await enviarAParticipantes(env, evento.id, [...puestos.keys()], (pid, idioma) => {
      const f = puestos.get(pid);
      if (!f) return null;
      const tipo = f.fase === "campeon" ? "campeon" : "clasificacion";
      return conDestino(textoNotificacion(tipo, idioma, { puesto: f.posicion, evento: evento.nombre }), "final");
    });
  } catch (e) {
    registrar("error", "push_clasificacion_fallido", { evento_id: evento.id, error: String(e && e.message) });
    return null;
  }
}

/**
 * Deja la tarea en segundo plano con waitUntil (la respuesta no espera a los
 * servicios push). Sin waitUntil, la espera: los envios tienen su propio
 * limite de tiempo.
 */
export async function enSegundoPlano(waitUntil, tarea) {
  if (typeof waitUntil === "function") {
    try {
      waitUntil(tarea);
      return;
    } catch {
      // sin contexto de ejecucion: se espera aqui
    }
  }
  await tarea;
}
