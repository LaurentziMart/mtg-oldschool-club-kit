// Puente entre D1 y el corte final (functions/_lib/torneo/cuadro.js).
//
// Las rondas del corte son rondas normales (evt_rondas con fase cuartos,
// semifinales o final) y cada cruce es una mesa cuyo numero es su llave. El
// ganador no se guarda aparte: sale del resultado vigente y confirmado, asi que
// una correccion del organizador se refleja sola.
//
// Aqui vive tambien el cierre del torneo: al confirmarse la final (o la ultima
// ronda del suizo, si no hay corte) el evento pasa a finalizado y se publica la
// clasificacion final en el grupo.

import { LLAVES, plazasDelCorte, faseInicial, generarCuadro, avanzarCuadro, clasificacionFinal } from "../torneo/cuadro.js";
import { ahora, ajustes, auditar, registrar, eventoPorId } from "./db.js";
import { torneoDe, clasificacionActual, mesasPendientes, guardarSnapshot } from "./torneo-db.js";
import { encolar } from "./outbox-db.js";
import { FASES_CORTE, mensajeClasificacionFinal, claveClasificacionFinal } from "./outbox.js";
import { notificarClasificacionFinal } from "./notificaciones.js";

const RONDA_ABIERTA = ["publicada", "en_curso", "pausada", "esperando_resultados"];
const SIGUIENTE_FASE = { cuartos: "semifinales", semifinales: "final", final: null };

/**
 * Cruces del corte ya publicados, con su ganador. `antesDe` limita a las rondas
 * anteriores a ese numero: sirve para rehacer una propuesta sin contarla.
 */
export async function partidasDelCuadro(env, torneoId, { antesDe = null } = {}) {
  const { results } = await env.DB.prepare(
    `SELECT r.id AS ronda_id, r.numero, r.fase,
            e.id, e.mesa, e.jugador_a_id, e.jugador_b_id,
            res.juegos_a, res.juegos_b
       FROM evt_rondas r
       JOIN evt_emparejamientos e ON e.ronda_id = r.id AND e.anulado = 0
       LEFT JOIN evt_resultados res ON res.emparejamiento_id = e.id AND res.vigente = 1 AND res.estado = 'confirmado'
      WHERE r.torneo_id = ? AND r.fase != 'suizo' AND r.estado NOT IN ('propuesta','anulada') AND r.numero < ?
      ORDER BY r.numero ASC, e.mesa ASC`
  )
    .bind(torneoId, antesDe == null ? Number.MAX_SAFE_INTEGER : antesDe)
    .all();

  return (results || []).map((f) => ({
    rondaId: f.ronda_id,
    emparejamientoId: f.id,
    numero: f.numero,
    fase: f.fase,
    llave: f.mesa,
    mesa: f.mesa,
    jugadorA: f.jugador_a_id,
    jugadorB: f.jugador_b_id,
    juegosA: f.juegos_a,
    juegosB: f.juegos_b,
    ganador: ganadorDe(f),
  }));
}

function ganadorDe(f) {
  if (f.juegos_a == null || f.juegos_b == null || !f.jugador_b_id) return null;
  if (f.juegos_a > f.juegos_b) return f.jugador_a_id;
  if (f.juegos_b > f.juegos_a) return f.jugador_b_id;
  return null;
}

/**
 * Puesto en el suizo de cada jugador del cuadro. Se deduce de la primera fase:
 * la mesa N es la llave N, y la llave dice que semillas se cruzan.
 */
export function semillasDelCuadro(partidas) {
  const semillas = {};
  if (partidas.length === 0) return semillas;
  const primera = partidas.filter((p) => p.numero === partidas[0].numero);
  const llaves = LLAVES[primera.length * 2] || [];
  for (const p of primera) {
    const llave = llaves[p.mesa - 1];
    if (!llave) continue;
    if (p.jugadorA) semillas[p.jugadorA] = llave[0];
    if (p.jugadorB) semillas[p.jugadorB] = llave[1];
  }
  return semillas;
}

/**
 * Cruces de la siguiente fase del corte.
 *
 * @param previas  partidas del cuadro ya jugadas (partidasDelCuadro)
 * @returns uno de:
 *   { fase, plazas, partidas, semillas, puntos, avisos }  hay fase que generar
 *   { completo: true, campeon }                           la final ya tiene ganador
 *   { sinCorte: true }                                    el torneo no tiene corte
 *   { error, codigo, mesas? }                             falta algo para avanzar
 */
export async function siguienteFaseDelCorte(env, evento, torneo, previas) {
  const clasificacion = await clasificacionActual(env, evento, torneo);
  const puntos = Object.fromEntries(clasificacion.map((f) => [f.id, f.puntos]));

  if (previas.length === 0) {
    // Si se ha retirado gente y no llegan para el corte, se juega uno menor.
    const configuradas = plazasDelCorte(torneo.plazas_corte);
    const activos = clasificacion.filter((f) => !f.retirado).length;
    const plazas = plazasDelCorte(Math.min(configuradas, activos));
    if (plazas < 2) return { sinCorte: true };

    const cuadro = generarCuadro(clasificacion, { plazas });
    const avisos = cuadro.avisos.slice();
    if (plazas < configuradas) {
      avisos.unshift({
        tipo: "corte_reducido",
        mensaje: `Solo hay ${activos} jugadores activos: el corte se juega como Top ${plazas} en lugar de Top ${configuradas}.`,
      });
    }
    const semillas = Object.fromEntries(cuadro.clasificados.map((c) => [c.id, c.semilla]));
    return { fase: cuadro.fase, plazas, partidas: cuadro.partidas, semillas, puntos, avisos };
  }

  const ultimaRonda = previas[previas.length - 1];
  const sinGanador = previas.filter((p) => p.numero === ultimaRonda.numero && !p.ganador);
  if (sinGanador.length > 0) {
    const fase = FASES_CORTE[ultimaRonda.fase] ? FASES_CORTE[ultimaRonda.fase].titulo.toLowerCase() : ultimaRonda.fase;
    const mesas = sinGanador.map((p) => p.mesa);
    return {
      error:
        mesas.length === 1
          ? `Falta el ganador de la mesa ${mesas[0]} (${fase}). Registra su resultado antes de seguir.`
          : `Falta el ganador de las mesas ${mesas.join(", ")} (${fase}). Registra sus resultados antes de seguir.`,
      codigo: "sin_ganador",
      mesas: sinGanador.map((p) => ({ id: p.emparejamientoId, mesa: p.mesa })),
    };
  }

  const avance = avanzarCuadro(previas);
  if (avance.completo) return { completo: true, campeon: avance.campeon };

  const nuevas = avance.partidas.slice(previas.length);
  if (nuevas.length === 0) {
    return { error: "El cuadro no puede avanzar con los cruces que hay. Revisa las rondas del corte.", codigo: "cuadro_incoherente" };
  }
  const semillas = semillasDelCuadro(previas);
  for (const p of nuevas) {
    p.semillaA = semillas[p.jugadorA] || null;
    p.semillaB = semillas[p.jugadorB] || null;
  }
  const plazas = previas.filter((p) => p.numero === previas[0].numero).length * 2;
  return { fase: nuevas[0].fase, plazas, partidas: nuevas, semillas, puntos, avisos: [] };
}

/**
 * Lo que toca a continuacion, para el boton principal del panel. Puro: trabaja
 * con la lista de rondas que el panel ya ha leido (con su numero de mesas).
 *
 * paso: "suizo" | "cuartos" | "semifinales" | "final" | "terminar" | "terminado"
 */
export function siguientePaso(evento, torneo, rondas, activos) {
  const configuradas = plazasDelCorte(torneo.plazas_corte);
  const efectivas = plazasDelCorte(Math.min(configuradas, Number(activos) || 0));
  const base = { plazas: efectivas, plazas_configuradas: configuradas };
  if (["finalizado", "archivado"].includes(evento.estado)) return { ...base, paso: "terminado" };

  const validas = (rondas || []).filter((r) => r.estado !== "anulada");
  const corte = validas.filter((r) => r.fase !== "suizo" && r.estado !== "propuesta");
  if (corte.length === 0) {
    if (validas.filter((r) => r.fase === "suizo").length < torneo.rondas_suizas) return { ...base, paso: "suizo" };
    return { ...base, paso: efectivas >= 2 ? faseInicial(efectivas) : "terminar" };
  }

  const plazas = validas.filter((r) => r.numero === corte[0].numero)[0].mesas * 2 || efectivas;
  return { ...base, plazas, paso: SIGUIENTE_FASE[corte[corte.length - 1].fase] || "terminar" };
}

/** Clasificacion final: primero el cuadro y despues el resto segun el suizo. */
export async function clasificacionFinalDelEvento(env, evento, torneo, filasSuizo = null) {
  const filas = filasSuizo || (await clasificacionActual(env, evento, torneo));
  return clasificacionFinal(filas, await partidasDelCuadro(env, torneo.id));
}

/**
 * Da el torneo por terminado si ya no queda nada por jugar: la final tiene
 * ganador o, sin corte, la ultima ronda del suizo esta resuelta.
 *
 * Se llama tras cada resultado oficial y al cerrar una ronda. Nunca lanza: un
 * fallo aqui no puede deshacer el resultado que lo ha provocado.
 */
export async function comprobarFinDelTorneo(env, eventoId, actor = "sistema") {
  try {
    const evento = await eventoPorId(env, eventoId);
    if (!evento || !["en_curso", "top_cut"].includes(evento.estado)) return { finalizado: false };
    const torneo = await torneoDe(env, evento.id);
    if (!torneo) return { finalizado: false };

    const ultima = await env.DB.prepare(
      `SELECT * FROM evt_rondas WHERE torneo_id = ? AND estado != 'anulada' ORDER BY numero DESC LIMIT 1`
    )
      .bind(torneo.id)
      .first();
    if (!ultima || ultima.estado === "propuesta") return { finalizado: false };

    let terminado = false;
    if (ultima.fase === "final") {
      const partidas = await partidasDelCuadro(env, torneo.id);
      terminado = partidas.some((p) => p.fase === "final" && p.ganador);
    } else if (ultima.fase === "suizo" && ultima.numero >= torneo.rondas_suizas) {
      const resuelta = ultima.estado === "cerrada" || (await mesasPendientes(env, ultima.id)).length === 0;
      if (resuelta) {
        const activos = await env.DB.prepare(
          `SELECT COUNT(*) AS n FROM evt_participantes WHERE evento_id = ? AND estado = 'activo'`
        )
          .bind(evento.id)
          .first();
        terminado = plazasDelCorte(Math.min(plazasDelCorte(torneo.plazas_corte), activos ? activos.n : 0)) < 2;
      }
    }
    if (!terminado) return { finalizado: false };
    return await finalizarTorneo(env, evento, torneo, { actor });
  } catch (e) {
    registrar("error", "comprobar_fin_fallido", { evento: eventoId, error: String(e && e.message) });
    return { finalizado: false, error: true };
  }
}

/**
 * Cierra el torneo: evento finalizado, rondas abiertas cerradas, borradores de
 * ronda descartados y clasificacion final al grupo.
 *
 * Con cambiarEstado = false el estado ya lo ha cambiado quien llama (el boton
 * "Finalizar evento" del panel) y aqui solo se hace el resto.
 */
export async function finalizarTorneo(env, evento, torneo, { actor = "sistema", cambiarEstado = true } = {}) {
  const momento = ahora();
  if (cambiarEstado) {
    const cambio = await env.DB.prepare(
      `UPDATE evt_eventos SET estado = 'finalizado', actualizado_en = ? WHERE id = ? AND estado IN ('en_curso','top_cut')`
    )
      .bind(momento, evento.id)
      .run();
    // Si dos confirmaciones llegan a la vez, solo una cierra el torneo.
    if (!(cambio.meta && cambio.meta.changes > 0)) return { finalizado: false };
  }

  const { results: abiertas } = await env.DB.prepare(
    `SELECT id, numero FROM evt_rondas WHERE torneo_id = ? AND estado IN ('publicada','en_curso','pausada','esperando_resultados')`
  )
    .bind(torneo.id)
    .all();

  await env.DB.batch([
    env.DB.prepare(`UPDATE evt_torneos SET estado = 'finalizado' WHERE id = ?`).bind(torneo.id),
    env.DB.prepare(
      `UPDATE evt_rondas SET estado = 'cerrada', cerrada_en = ?
        WHERE torneo_id = ? AND estado IN (${RONDA_ABIERTA.map(() => "?").join(",")})`
    ).bind(momento, torneo.id, ...RONDA_ABIERTA),
    // Una propuesta sin publicar nunca fue oficial: ya no tiene sentido.
    env.DB.prepare(
      `DELETE FROM evt_emparejamientos WHERE ronda_id IN (SELECT id FROM evt_rondas WHERE torneo_id = ? AND estado = 'propuesta')`
    ).bind(torneo.id),
    env.DB.prepare(`DELETE FROM evt_rondas WHERE torneo_id = ? AND estado = 'propuesta'`).bind(torneo.id),
  ]);

  const filasSuizo = await clasificacionActual(env, evento, torneo);
  for (const r of abiertas || []) await guardarSnapshot(env, torneo.id, r.numero, filasSuizo);

  const filas = await clasificacionFinalDelEvento(env, evento, torneo, filasSuizo);
  const campeon = filas.find((f) => f.fase === "campeon") || null;

  let whatsapp = false;
  try {
    const config = await ajustes(env, evento.id);
    if (config.whatsapp_clasificacion_final !== false) {
      const datos = { texto: mensajeClasificacionFinal(config, { evento: evento.nombre, filas }), referencia: `evento:${evento.id}` };
      let r = await encolar(env, evento.id, { ...datos, clave: claveClasificacionFinal(evento.id) });
      // Ya se publico en un cierre anterior (el evento se reabrio): esta es otra.
      if (!r.encolado && r.motivo !== "whatsapp_desactivado") {
        r = await encolar(env, evento.id, { ...datos, clave: claveClasificacionFinal(evento.id, momento.replace(/[^0-9]/g, "")) });
      }
      whatsapp = r.encolado === true;
    }
  } catch (e) {
    registrar("error", "whatsapp_encolar_clasificacion_fallido", { evento: evento.id, error: String(e && e.message) });
  }

  // Notificacion push a cada jugador con su puesto. Aqui no hay waitUntil (se
  // llama desde varios sitios): se espera, con el limite de tiempo de cada
  // envio, y nunca lanza.
  await notificarClasificacionFinal(env, evento, filas);

  await auditar(env, {
    eventoId: evento.id,
    actor,
    accion: "evento_finalizado",
    entidad: "evento",
    entidadId: evento.id,
    detalle: { campeon: campeon ? campeon.id : null, jugadores: filas.length, rondas_cerradas: (abiertas || []).length, whatsapp },
  });
  registrar("info", "evento_finalizado", { evento: evento.id, whatsapp });

  return { finalizado: true, clasificacion: filas, campeon, whatsapp };
}
