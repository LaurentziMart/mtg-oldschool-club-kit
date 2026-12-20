// Avisos automaticos de tiempo de ronda sobre la cola de WhatsApp.
//
// programarAvisosDeTiempo se llama con cada latido de la extension: encola el
// aviso que toque y descarta los que se hayan quedado viejos. La clave de cada
// aviso (ronda, minutos extra y minuto anunciado) impide duplicarlo aunque
// lleguen varios latidos a la vez.
//
// Un aviso de tiempo solo vale en su momento. Por eso sale antes que el resto
// de la cola (ver reclamarSiguiente) y se cancela, en vez de enviarse tarde, si
// ya no dice la verdad.
//
// Los mismos avisos salen tambien como notificacion push a los jugadores que
// siguen jugando (notificaciones.js), aunque WhatsApp este apagado. Esos no
// pasan por la cola: su propia clave en evt_push_avisos evita repetirlos.

import { ajustes, registrar } from "./db.js";
import { encolar } from "./outbox-db.js";
import { torneoDe, estadoDelReloj, extensionesDe, mesasPendientes } from "./torneo-db.js";
import { opcionesDeAvisos, hitoVigente } from "./avisos-tiempo.js";
import { mensajeAvisoTiempo, mensajeFinTiempo, claveAvisoTiempo, leerClaveAvisoTiempo } from "./outbox.js";
import { notificarAvisoTiempo, enSegundoPlano } from "./notificaciones.js";
import { pushConfigurado } from "./push.js";

const PATRON_CLAVE = "time:%";

// Mesas que siguen jugando. Una en disputa ya ha terminado la partida: espera
// al organizador, no al reloj.
async function mesasJugando(env, rondaId) {
  return (await mesasPendientes(env, rondaId)).filter((m) => !m.en_disputa).length;
}

/**
 * Encola el aviso que toque en las rondas en marcha y cancela los caducados.
 * Nunca lanza: un fallo aqui no puede tumbar el latido de la extension.
 */
export async function programarAvisosDeTiempo(env, evento, config = null, waitUntil = null) {
  try {
    const ajustesEvento = config || (await ajustes(env, evento.id));
    const opciones = opcionesDeAvisos(ajustesEvento);
    const cancelados = await caducarAvisosDeTiempo(env, evento, opciones);
    const whatsapp = ajustesEvento.whatsapp_activo === true;
    const push = pushConfigurado(env) && ajustesEvento.push_automaticas !== false;
    if ((!whatsapp && !push) || !opciones.activo) return { encolados: 0, cancelados };

    const torneo = await torneoDe(env, evento.id);
    if (!torneo) return { encolados: 0, cancelados };
    const { results: rondas } = await env.DB.prepare(
      `SELECT * FROM evt_rondas
        WHERE torneo_id = ? AND estado = 'en_curso' AND iniciada_en IS NOT NULL AND pausada_en IS NULL`
    )
      .bind(torneo.id)
      .all();

    let encolados = 0;
    for (const ronda of rondas || []) {
      const extension = await extensionesDe(env, ronda.id);
      const reloj = estadoDelReloj(ronda, extension);
      const minuto = hitoVigente(reloj.segundos_restantes, ronda.minutos + extension, opciones);
      if (minuto === null) continue;
      const jugando = await mesasJugando(env, ronda.id);
      if (jugando === 0) continue;

      if (push) await enSegundoPlano(waitUntil, notificarAvisoTiempo(env, evento.id, ronda, extension, minuto));
      if (!whatsapp) continue;

      const datos = { ronda: ronda.numero, fase: ronda.fase, minutos: minuto, mesasPendientes: jugando };
      const r = await encolar(env, evento.id, {
        clave: claveAvisoTiempo(ronda.id, extension, minuto),
        texto: minuto === 0 ? mensajeFinTiempo(ajustesEvento, datos) : mensajeAvisoTiempo(ajustesEvento, datos),
        referencia: `ronda:${ronda.id}`,
      });
      if (r.encolado) encolados++;
    }
    return { encolados, cancelados };
  } catch (e) {
    registrar("error", "avisos_tiempo_fallidos", { evento: evento.id, error: String(e && e.message) });
    return { encolados: 0, cancelados: 0 };
  }
}

/**
 * Cancela los avisos de tiempo pendientes que ya no dicen la verdad. Devuelve
 * cuantos ha cancelado.
 */
export async function caducarAvisosDeTiempo(env, evento, opciones) {
  const { results } = await env.DB.prepare(
    `SELECT id, clave_idempotencia FROM evt_outbox
      WHERE evento_id = ? AND estado = 'pendiente' AND clave_idempotencia LIKE ?`
  )
    .bind(evento.id, PATRON_CLAVE)
    .all();

  let cancelados = 0;
  for (const fila of results || []) {
    const clave = leerClaveAvisoTiempo(fila.clave_idempotencia);
    if (!clave) continue;
    const motivo = await motivoParaDescartar(env, clave, opciones);
    if (!motivo) continue;
    const r = await env.DB.prepare(
      `UPDATE evt_outbox SET estado = 'cancelado', error = ?, proximo_intento_en = NULL
        WHERE id = ? AND estado = 'pendiente'`
    )
      .bind(`Aviso de tiempo descartado: ${motivo}`, fila.id)
      .run();
    if (r.meta && r.meta.changes > 0) cancelados++;
  }
  return cancelados;
}

async function motivoParaDescartar(env, clave, opciones) {
  if (!opciones.activo) return "los avisos de tiempo estan desactivados";
  const ronda = await env.DB.prepare(`SELECT * FROM evt_rondas WHERE id = ?`).bind(clave.rondaId).first();
  if (!ronda || !["en_curso", "pausada"].includes(ronda.estado)) return "la ronda ya no esta en juego";
  const extension = await extensionesDe(env, ronda.id);
  if (extension !== clave.extension) return "se ha ampliado el tiempo de la ronda";
  const reloj = estadoDelReloj(ronda, extension);
  if (hitoVigente(reloj.segundos_restantes, ronda.minutos + extension, opciones) !== clave.minuto) {
    return "el tiempo que anunciaba ya no es correcto";
  }
  if ((await mesasJugando(env, ronda.id)) === 0) return "ya estan todos los resultados";
  return null;
}

/** Si hay algun aviso de tiempo esperando: la extension lo envia sin la pausa normal. */
export async function hayAvisosDeTiempoPendientes(env, eventoId) {
  const fila = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM evt_outbox WHERE evento_id = ? AND estado = 'pendiente' AND clave_idempotencia LIKE ?`
  )
    .bind(eventoId, PATRON_CLAVE)
    .first();
  return Boolean(fila && fila.n > 0);
}
