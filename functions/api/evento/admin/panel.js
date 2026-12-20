import { requireAuth, json } from "../../../_lib/auth.js";
import { eventoDeTrabajo, idDePeticion, ajustes } from "../../../_lib/evento/db.js";
import { torneoDe, clasificacionCacheada, estadoDelReloj, extensionesDe } from "../../../_lib/evento/torneo-db.js";
import { amistososDeRonda } from "../../../_lib/evento/amistosos.js";
import { siguientePaso, clasificacionFinalDelEvento } from "../../../_lib/evento/cuadro-db.js";

// GET /api/evento/admin/panel[?evento_id=...&ronda_id=...]
//
// Todo el estado del evento en UNA sola lectura. El organizador trabaja desde
// el movil en un local con wifi irregular: es preferible una respuesta algo
// mas grande que seis peticiones que pueden fallar por separado.

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) {
    return json({ evento: null, mensaje: "Todavia no hay ningun evento creado." });
  }

  const torneo = await torneoDe(env, evento.id);
  const config = await ajustes(env, evento.id);

  const conteo = await env.DB.prepare(
    `SELECT
       SUM(CASE WHEN estado = 'activo'   THEN 1 ELSE 0 END) AS activos,
       SUM(CASE WHEN estado = 'retirado' THEN 1 ELSE 0 END) AS retirados,
       COUNT(*) AS total
     FROM evt_participantes WHERE evento_id = ? AND estado != 'excluido'`
  )
    .bind(evento.id)
    .first();

  if (!torneo) {
    return json({ evento: resumenEvento(evento, config), torneo: null, participantes: conteo, rondas: [] });
  }

  const { results: rondas } = await env.DB.prepare(
    `SELECT r.id, r.numero, r.fase, r.estado, r.minutos, r.iniciada_en, r.cerrada_en,
            (SELECT COUNT(*) FROM evt_emparejamientos e WHERE e.ronda_id = r.id AND e.anulado = 0) AS mesas,
            (SELECT COUNT(*) FROM evt_emparejamientos e
               JOIN evt_resultados res ON res.emparejamiento_id = e.id
                    AND res.vigente = 1 AND res.estado = 'confirmado'
              WHERE e.ronda_id = r.id AND e.anulado = 0) AS resueltas,
            (SELECT COUNT(*) FROM evt_emparejamientos e WHERE e.ronda_id = r.id AND e.anulado = 1) AS anuladas
       FROM evt_rondas r WHERE r.torneo_id = ? ORDER BY r.numero ASC`
  )
    .bind(torneo.id)
    .all();

  // Ronda a mostrar: la pedida, o la que este viva, o la ultima.
  const pedida = new URL(request.url).searchParams.get("ronda_id");
  const viva = (rondas || []).find((r) =>
    ["propuesta", "publicada", "en_curso", "pausada", "esperando_resultados"].includes(r.estado)
  );
  const objetivo = pedida
    ? (rondas || []).find((r) => r.id === pedida)
    : viva || (rondas || [])[(rondas || []).length - 1];

  let detalle = null;
  if (objetivo) {
    const fila = await env.DB.prepare(`SELECT * FROM evt_rondas WHERE id = ?`).bind(objetivo.id).first();
    const extras = await extensionesDe(env, objetivo.id);
    const corte = leerCorte(fila.propuesta_json);
    detalle = {
      id: fila.id,
      numero: fila.numero,
      fase: fila.fase,
      estado: fila.estado,
      plazas: corte ? corte.plazas : null,
      reloj: estadoDelReloj(fila, extras),
      avisos: leerAvisos(fila.propuesta_json),
      mesas: (await mesasDeRonda(env, objetivo.id)).map((m) => ({
        ...m,
        // Puesto de cada jugador en el suizo, en las rondas del corte.
        semilla_a: corte && corte.semillas ? corte.semillas[m.jugador_a.id] || null : null,
        semilla_b: corte && corte.semillas && m.jugador_b ? corte.semillas[m.jugador_b.id] || null : null,
      })),
      // Partidas que no cuentan: las de los que se han quedado sin rival.
      amistosos: await amistososDeRonda(env, objetivo.id),
    };
  }

  // Guardada unos segundos y borrada con cada resultado: el panel se consulta
  // cada 30 s y recalcularla siempre era lo que mas leia de D1.
  const clasificacion = await clasificacionCacheada(env, evento, torneo);
  const terminado = ["finalizado", "archivado"].includes(evento.estado);
  const final = terminado ? await clasificacionFinalDelEvento(env, evento, torneo, clasificacion) : null;

  // Mesas en disputa de TODO el torneo: no deben perderse de vista aunque el
  // organizador este mirando otra ronda.
  const { results: disputas } = await env.DB.prepare(
    `SELECT e.id, e.mesa, r.numero AS ronda, pa.nombre AS nombre_a, pb.nombre AS nombre_b,
            res.juegos_a, res.juegos_b
       FROM evt_resultados res
       JOIN evt_emparejamientos e ON e.id = res.emparejamiento_id
       JOIN evt_rondas r ON r.id = e.ronda_id
       JOIN evt_participantes pa ON pa.id = e.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = e.jugador_b_id
      WHERE r.torneo_id = ? AND res.vigente = 1 AND res.estado = 'en_disputa' AND e.anulado = 0
      ORDER BY r.numero DESC, e.mesa ASC`
  )
    .bind(torneo.id)
    .all();

  return json({
    evento: resumenEvento(evento, config),
    torneo: {
      id: torneo.id,
      rondas_suizas: torneo.rondas_suizas,
      minutos_ronda: torneo.minutos_ronda,
      plazas_corte: torneo.plazas_corte,
      clasificacion_visible: torneo.clasificacion_visible === 1,
      estado: torneo.estado,
    },
    participantes: conteo,
    rondas: rondas || [],
    ronda: detalle,
    // Que toca ahora: siguiente ronda del suizo, una fase del corte o terminar.
    corte: siguientePaso(evento, torneo, rondas || [], conteo ? conteo.activos : 0),
    clasificacion_final: final
      ? final.map((f) => ({ posicion: f.posicion, id: f.id, nombre: f.nombre, alias: f.alias, puntos: f.puntos, retirado: f.retirado, fase: f.fase }))
      : null,
    disputas: disputas || [],
    clasificacion: clasificacion.map((f) => ({
      posicion: f.posicion,
      id: f.id,
      nombre: f.nombre,
      alias: f.alias,
      retirado: f.retirado,
      puntos: f.puntos,
      partidas: f.partidasJugadas,
      victorias: f.victorias,
      empates: f.empates,
      derrotas: f.derrotas,
      byes: f.byes,
      omwp: Math.round(f.omwp * 10000) / 10000,
      gwp: Math.round(f.gwp * 10000) / 10000,
      ogwp: Math.round(f.ogwp * 10000) / 10000,
      empate_tecnico: f.empateTecnico,
    })),
    servidor_ahora: new Date().toISOString(),
  });
}

function resumenEvento(evento, config) {
  return {
    id: evento.id,
    nombre: evento.nombre,
    fecha: evento.fecha,
    direccion: evento.direccion,
    formato: evento.formato,
    estado: evento.estado,
    zona_horaria: evento.zona_horaria,
    ajustes: config,
  };
}

function leerCorte(propuestaJson) {
  try {
    const meta = JSON.parse(propuestaJson || "{}");
    return meta.corte || null;
  } catch {
    return null;
  }
}

function leerAvisos(propuestaJson) {
  try {
    const meta = JSON.parse(propuestaJson || "{}");
    return { avisos: meta.avisos || [], reemparejada: meta.reemparejada === true, motivo: meta.motivo || null };
  } catch {
    return { avisos: [], reemparejada: false, motivo: null };
  }
}

// Estado completo de cada mesa: quien ha comunicado, si falta confirmar, si
// hay disputa y cual es el resultado vigente.
async function mesasDeRonda(env, rondaId) {
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.mesa, e.es_bye, e.puntos_a, e.puntos_b, e.repeticiones,
            e.jugador_a_id, e.jugador_b_id,
            pa.nombre AS nombre_a, pa.alias AS alias_a,
            pb.nombre AS nombre_b, pb.alias AS alias_b,
            res.juegos_a, res.juegos_b, res.juegos_empatados, res.estado AS estado_resultado,
            res.version, res.origen, res.motivo,
            pr.id AS propuesta_id, pr.propuesto_por, pr.juegos_a AS prop_a, pr.juegos_b AS prop_b
       FROM evt_emparejamientos e
       JOIN evt_participantes pa ON pa.id = e.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = e.jugador_b_id
       LEFT JOIN evt_resultados res ON res.emparejamiento_id = e.id AND res.vigente = 1
       LEFT JOIN evt_resultados_propuestos pr ON pr.emparejamiento_id = e.id AND pr.estado = 'pendiente'
      WHERE e.ronda_id = ? AND e.anulado = 0
      ORDER BY e.mesa ASC`
  )
    .bind(rondaId)
    .all();

  return (results || []).map((m) => ({
    id: m.id,
    mesa: m.mesa,
    es_bye: Boolean(m.es_bye),
    repeticiones: m.repeticiones,
    jugador_a: { id: m.jugador_a_id, nombre: m.nombre_a, alias: m.alias_a, puntos: m.puntos_a },
    jugador_b: m.jugador_b_id
      ? { id: m.jugador_b_id, nombre: m.nombre_b, alias: m.alias_b, puntos: m.puntos_b }
      : null,
    resultado: m.estado_resultado
      ? {
          estado: m.estado_resultado,
          juegos_a: m.juegos_a,
          juegos_b: m.juegos_b,
          juegos_empatados: m.juegos_empatados,
          version: m.version,
          origen: m.origen,
          motivo: m.motivo,
        }
      : null,
    propuesta: m.propuesta_id
      ? {
          id: m.propuesta_id,
          propuesto_por: m.propuesto_por,
          juegos_a: m.prop_a,
          juegos_b: m.prop_b,
        }
      : null,
    // Estado resumido para pintar el semaforo de la mesa.
    situacion: situacionDeMesa(m),
  }));
}

function situacionDeMesa(m) {
  if (m.es_bye) return "bye";
  if (m.estado_resultado === "confirmado") return "confirmada";
  if (m.estado_resultado === "en_disputa") return "disputa";
  if (m.estado_resultado === "anulado") return "anulada";
  if (m.propuesta_id) return "esperando_confirmacion";
  return "jugando";
}
