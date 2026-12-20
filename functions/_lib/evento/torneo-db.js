// Puente entre D1 y el motor de torneo.
//
// El motor (functions/_lib/torneo/) es puro y no sabe nada de bases de datos.
// Este modulo es el unico que traduce entre ambos mundos: lee filas de D1, las
// convierte al formato del motor y guarda de vuelta lo que el motor decide.
//
// Mantener la frontera limpia permite probar el motor sin base de datos y
// reutilizarlo en los proximos eventos del club.

import { calcularClasificacion } from "../torneo/clasificacion.js";
import { generarRonda } from "../torneo/emparejamiento.js";
import { nuevoId, ajustes } from "./db.js";

/**
 * Participantes en el formato del motor. Los retirados siguen apareciendo
 * porque sus resultados pasados afectan a los desempates de sus rivales,
 * pero marcados para que no reciban nuevos emparejamientos.
 */
export async function cargarParticipantes(env, eventoId) {
  const { results } = await env.DB.prepare(
    `SELECT id, nombre, alias, estado FROM evt_participantes
      WHERE evento_id = ? AND estado != 'excluido'
      ORDER BY nombre COLLATE NOCASE ASC`
  )
    .bind(eventoId)
    .all();

  return (results || []).map((p) => ({
    id: p.id,
    nombre: p.nombre,
    alias: p.alias,
    retirado: p.estado === "retirado",
  }));
}

/**
 * Partidas CONFIRMADAS y vigentes de la fase suiza, en formato del motor.
 * Una correccion del organizador crea una version nueva y desactiva la
 * anterior, asi que aqui solo entra la vigente.
 */
export async function cargarPartidas(env, torneoId, { fase = "suizo" } = {}) {
  const { results } = await env.DB.prepare(
    `SELECT r.numero AS ronda, e.mesa, e.jugador_a_id, e.jugador_b_id, e.es_bye,
            res.juegos_a, res.juegos_b, res.juegos_empatados
       FROM evt_emparejamientos e
       JOIN evt_rondas r ON r.id = e.ronda_id
       JOIN evt_resultados res ON res.emparejamiento_id = e.id
      WHERE r.torneo_id = ? AND r.fase = ? AND e.anulado = 0
        AND res.vigente = 1 AND res.estado = 'confirmado'
      ORDER BY r.numero ASC, e.mesa ASC`
  )
    .bind(torneoId, fase)
    .all();

  return (results || []).map((f) => ({
    ronda: f.ronda,
    mesa: f.mesa,
    jugadorA: f.jugador_a_id,
    jugadorB: f.jugador_b_id,
    juegosA: f.juegos_a,
    juegosB: f.juegos_b,
    juegosEmpatados: f.juegos_empatados || 0,
    bye: Boolean(f.es_bye),
  }));
}

export async function torneoDe(env, eventoId) {
  return env.DB.prepare(`SELECT * FROM evt_torneos WHERE evento_id = ?`).bind(eventoId).first();
}

/**
 * Clasificacion actual calculada con el motor a partir de lo que hay en D1.
 */
export async function clasificacionActual(env, evento, torneo) {
  const participantes = await cargarParticipantes(env, evento.id);
  const partidas = await cargarPartidas(env, torneo.id);
  return calcularClasificacion(participantes, partidas, { semilla: evento.semilla });
}

// Datos del torneo guardados unos segundos: la clasificacion y las rondas con
// sus mesas y resultados (el historial de los jugadores).
//
// Cada movil pregunta su estado cada 30-60 s y el panel del organizador cada
// 30 s. Calcular la clasificacion o el historial lee todos los resultados del
// torneo (cientos de filas al final del dia). Con 40 jugadores todo el dia,
// eso pasaria del cupo gratuito de D1 (5 millones de filas leidas al dia; al
// pasarlo, las consultas fallan hasta las 00:00 UTC). Se guardan en la memoria
// del isolate y en la cache de Cloudflare durante SEGUNDOS_CACHE_TORNEO.
// Todo lo que cambia resultados, rondas o jugadores llama a
// olvidarClasificacion, asi que lo guardado no se queda atrasado: los
// segundos solo limitan cuanto se tarda en ver un cambio en otro servidor.
// Ver docs/LIMITES-Y-RENDIMIENTO.md (y tests/e2e/medir-consumo.mjs para medirlo).
export const SEGUNDOS_CACHE_TORNEO = 15;
const NOMBRES_CACHE = ["clasificacion", "historial"];
const enMemoria = new Map();

function claveCache(nombre, torneoId) {
  return `https://cache.oraculo.internal/${nombre}/${encodeURIComponent(torneoId)}`;
}

function cacheDeCloudflare() {
  return typeof caches !== "undefined" && caches.default ? caches.default : null;
}

/** calcular() una vez cada SEGUNDOS_CACHE_TORNEO por torneo; el resultado tiene que ser JSON. */
export async function guardadoUnosSegundos(nombre, torneoId, calcular) {
  const clave = claveCache(nombre, torneoId);
  const ahoraMs = Date.now();
  const enMem = enMemoria.get(clave);
  if (enMem && enMem.hasta > ahoraMs) return enMem.valor;

  const cache = cacheDeCloudflare();
  if (cache) {
    try {
      const guardada = await cache.match(clave);
      if (guardada) {
        const valor = await guardada.json();
        // No se sabe cuanto le queda en la cache: en memoria, poco.
        enMemoria.set(clave, { valor, hasta: ahoraMs + 5000 });
        return valor;
      }
    } catch {
      // sin cache: se calcula
    }
  }

  const valor = await calcular();
  enMemoria.set(clave, { valor, hasta: ahoraMs + SEGUNDOS_CACHE_TORNEO * 1000 });
  if (cache) {
    try {
      await cache.put(
        clave,
        new Response(JSON.stringify(valor), {
          headers: { "Content-Type": "application/json", "Cache-Control": `max-age=${SEGUNDOS_CACHE_TORNEO}` },
        })
      );
    } catch {
      // la cache es solo un ahorro
    }
  }
  return valor;
}

/** La clasificacion del suizo, guardada unos segundos (para jugadores y panel). */
export function clasificacionCacheada(env, evento, torneo) {
  return guardadoUnosSegundos("clasificacion", torneo.id, () => clasificacionActual(env, evento, torneo));
}

/** Borra lo guardado de un torneo: tras cambiar resultados, rondas o jugadores. */
export async function olvidarClasificacion(torneoId) {
  const cache = cacheDeCloudflare();
  for (const nombre of NOMBRES_CACHE) {
    const clave = claveCache(nombre, torneoId);
    enMemoria.delete(clave);
    if (!cache) continue;
    try {
      await cache.delete(clave);
    } catch {
      // caduca sola en unos segundos
    }
  }
}

/** Igual, a partir del evento. */
export async function olvidarClasificacionDelEvento(env, eventoId) {
  const torneo = await torneoDe(env, eventoId);
  if (torneo) await olvidarClasificacion(torneo.id);
}

/**
 * Propuesta de emparejamiento para una ronda, SIN publicar.
 * El organizador la revisa (rematches, floats, bye) antes de hacerla oficial.
 */
export async function proponerRonda(env, evento, torneo, numero) {
  const participantes = await cargarParticipantes(env, evento.id);
  const partidas = await cargarPartidas(env, torneo.id);
  const propuesta = generarRonda({
    participantes,
    partidas,
    ronda: numero,
    semilla: evento.semilla,
    // Jugadores con mesa fija (los marca la mesa de control).
    mesasFijas: await mesasFijasDe(env, evento.id),
  });

  // Se adjuntan los nombres para que el panel no tenga que cruzarlos.
  const porId = new Map(participantes.map((p) => [p.id, p]));
  propuesta.emparejamientos = propuesta.emparejamientos.map((m) => ({
    ...m,
    nombreA: nombreDe(porId.get(m.jugadorA)),
    nombreB: m.jugadorB ? nombreDe(porId.get(m.jugadorB)) : null,
  }));

  return propuesta;
}

/**
 * Mesas fijas del evento: { participanteId: numero de mesa }. Acepta tambien
 * el ajuste antiguo "mesa_fija" (un solo jugador, siempre en la mesa 1).
 */
export async function mesasFijasDe(env, eventoId) {
  const conf = await ajustes(env, eventoId);
  const salida = {};
  if (typeof conf.mesa_fija === "string" && conf.mesa_fija) salida[conf.mesa_fija] = 1;
  if (conf.mesas_fijas && typeof conf.mesas_fijas === "object") {
    for (const [id, n] of Object.entries(conf.mesas_fijas)) {
      if (Number.isInteger(n) && n > 0) salida[id] = n;
    }
  }
  return salida;
}

function nombreDe(p) {
  if (!p) return "?";
  return p.alias ? `${p.nombre} (${p.alias})` : p.nombre;
}

/**
 * Estado de una ronda de cara al reloj. La autoridad es el servidor: el movil
 * solo calcula la cuenta atras a partir de estos valores y de su desfase.
 */
export function estadoDelReloj(ronda, extensionesMinutos = 0) {
  if (!ronda) return null;

  const base = {
    estado: ronda.estado,
    minutos: ronda.minutos,
    iniciada_en: ronda.iniciada_en,
    fin_previsto_en: ronda.fin_previsto_en,
    pausada_en: ronda.pausada_en,
    pausa_acumulada_seg: ronda.pausa_acumulada_seg || 0,
    extension_minutos: extensionesMinutos,
    servidor_ahora: new Date().toISOString(),
  };

  if (!ronda.iniciada_en) {
    base.segundos_restantes = (ronda.minutos + extensionesMinutos) * 60;
    base.en_marcha = false;
    return base;
  }

  const inicio = Date.parse(ronda.iniciada_en.replace(" ", "T") + "Z");
  const duracion = (ronda.minutos + extensionesMinutos) * 60 * 1000;
  const pausado = (ronda.pausa_acumulada_seg || 0) * 1000;

  // Si esta pausada, el reloj se congela en el momento de la pausa.
  const referencia = ronda.pausada_en ? Date.parse(ronda.pausada_en.replace(" ", "T") + "Z") : Date.now();

  const transcurrido = referencia - inicio - pausado;
  base.segundos_restantes = Math.round((duracion - transcurrido) / 1000);
  base.en_marcha = !ronda.pausada_en && ronda.estado === "en_curso";
  return base;
}

/**
 * Minutos de extension aplicables a una mesa: las globales de la ronda mas
 * las suyas propias.
 */
export async function extensionesDe(env, rondaId, emparejamientoId = null) {
  const { results } = await env.DB.prepare(
    `SELECT minutos, emparejamiento_id FROM evt_extensiones WHERE ronda_id = ?`
  )
    .bind(rondaId)
    .all();

  let total = 0;
  for (const e of results || []) {
    if (!e.emparejamiento_id) total += e.minutos;
    else if (emparejamientoId && e.emparejamiento_id === emparejamientoId) total += e.minutos;
  }
  return total;
}

/**
 * Guarda un snapshot de la clasificacion al cerrar una ronda. Sirve para el
 * historial, para el paquete de emergencia y para congelar el corte del Top 8.
 */
export async function guardarSnapshot(env, torneoId, ronda, filas) {
  await env.DB.prepare(
    `INSERT INTO evt_clasificacion_snapshots (id, torneo_id, ronda, filas_json) VALUES (?, ?, ?, ?)
     ON CONFLICT (torneo_id, ronda) DO UPDATE SET filas_json = excluded.filas_json, creado_en = datetime('now')`
  )
    .bind(nuevoId(), torneoId, ronda, JSON.stringify(filas))
    .run();
}

/**
 * Rondas cuyos emparejamientos se calcularon ANTES de la ronda indicada y que,
 * por tanto, quedan desactualizados si se corrige un resultado de esa ronda.
 *
 * Es el caso real: se descubre en la ronda 4 que un resultado de la ronda 2
 * estaba mal. Al corregirlo cambia la clasificacion, y las rondas 3 y 4 se
 * emparejaron con la clasificacion antigua.
 *
 * No se re-empareja nunca de forma automatica: en un torneo real lo habitual
 * es que los emparejamientos ya publicados se mantengan y solo se corrija la
 * clasificacion. Pero el organizador tiene que SABERLO para poder decidir.
 */
export async function rondasAfectadasPor(env, torneoId, numeroRonda) {
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.numero, r.estado, r.fase,
            (SELECT COUNT(*) FROM evt_emparejamientos e
               JOIN evt_resultados res ON res.emparejamiento_id = e.id
                    AND res.vigente = 1 AND res.estado = 'confirmado'
              WHERE e.ronda_id = r.id AND e.anulado = 0) AS resultados_confirmados
       FROM evt_rondas r
      WHERE r.torneo_id = ? AND r.numero > ? AND r.estado != 'anulada'
      ORDER BY r.numero ASC`
  )
    .bind(torneoId, numeroRonda)
    .all();

  return (results || []).map((r) => ({
    id: r.id,
    numero: r.numero,
    estado: r.estado,
    resultados_confirmados: r.resultados_confirmados,
    // Se puede re-emparejar sin perder nada si aun no hay resultados.
    reemparejable_sin_perdida: r.resultados_confirmados === 0,
  }));
}

/**
 * Mesas de una ronda cuyo resultado todavia no es oficial. Impide generar la
 * ronda siguiente con partidas sin cerrar.
 *
 * Una mesa que el organizador ANULO ya esta decidida (no cuenta), asi que no
 * se considera pendiente: igual que la trata el panel al cerrar la ronda.
 */
export async function mesasPendientes(env, rondaId) {
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.mesa, e.jugador_a_id, e.jugador_b_id, e.es_bye,
            pa.nombre AS nombre_a, pb.nombre AS nombre_b,
            (SELECT COUNT(*) FROM evt_resultados r
              WHERE r.emparejamiento_id = e.id AND r.vigente = 1 AND r.estado IN ('confirmado','anulado')) AS confirmados,
            (SELECT COUNT(*) FROM evt_resultados r
              WHERE r.emparejamiento_id = e.id AND r.vigente = 1 AND r.estado = 'en_disputa') AS disputas
       FROM evt_emparejamientos e
       JOIN evt_participantes pa ON pa.id = e.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = e.jugador_b_id
      WHERE e.ronda_id = ? AND e.anulado = 0
      ORDER BY e.mesa ASC`
  )
    .bind(rondaId)
    .all();

  return (results || []).filter((m) => m.confirmados === 0).map((m) => ({
    id: m.id,
    mesa: m.mesa,
    nombre_a: m.nombre_a,
    nombre_b: m.nombre_b,
    en_disputa: m.disputas > 0,
  }));
}
