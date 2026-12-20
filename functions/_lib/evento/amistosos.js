// Mesas amistosas: con quien juega el que se ha quedado sin partida.
//
// Pasa cuando el rival de alguien no puede jugar la ronda (se apunto tarde, se
// fue a comer) y cuando a alguien le toca el bye. Esa gente gana sus puntos
// igual, pero se queda sentada. Aqui se les junta de dos en dos para que echen
// una partida mientras los demas juegan.
//
// Nada de esto cuenta para la clasificacion: son filas de evt_amistosos, no
// emparejamientos. Ver migrations/010_amistosos.sql.

import { nuevoId, registrar } from "./db.js";

/**
 * Sienta a un jugador en una mesa amistosa de la ronda. Si ya hay alguien
 * esperando, se emparejan; si no, se queda esperando a que llegue otro.
 *
 * @returns { estado: "emparejado"|"esperando"|"ya_estaba", con, mesa }
 */
export async function sentarEnAmistoso(env, { rondaId, participanteId, motivo }) {
  if (!participanteId) return { estado: "esperando", con: null, mesa: null };

  const ya = await env.DB.prepare(
    `SELECT a.id, a.mesa, a.jugador_a_id, a.jugador_b_id,
            pa.nombre AS nombre_a, pa.alias AS alias_a, pb.nombre AS nombre_b, pb.alias AS alias_b
       FROM evt_amistosos a
       JOIN evt_participantes pa ON pa.id = a.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = a.jugador_b_id
      WHERE a.ronda_id = ? AND (a.jugador_a_id = ? OR a.jugador_b_id = ?)`
  )
    .bind(rondaId, participanteId, participanteId)
    .first();
  if (ya) {
    const soyA = ya.jugador_a_id === participanteId;
    const otro = soyA ? ya.alias_b || ya.nombre_b : ya.alias_a || ya.nombre_a;
    return { estado: ya.jugador_b_id ? "ya_estaba" : "esperando", con: otro || null, mesa: ya.mesa };
  }

  // Quien lleva mas rato esperando entra primero.
  const esperando = await env.DB.prepare(
    `SELECT a.id, a.jugador_a_id, pa.nombre, pa.alias
       FROM evt_amistosos a JOIN evt_participantes pa ON pa.id = a.jugador_a_id
      WHERE a.ronda_id = ? AND a.jugador_b_id IS NULL
      ORDER BY a.creado_en LIMIT 1`
  )
    .bind(rondaId)
    .first();

  if (esperando) {
    const mesa = await siguienteMesa(env, rondaId);
    await env.DB.prepare(`UPDATE evt_amistosos SET jugador_b_id = ?, mesa = ? WHERE id = ? AND jugador_b_id IS NULL`)
      .bind(participanteId, mesa, esperando.id)
      .run();
    registrar("info", "amistoso_emparejado", { ronda: rondaId, mesa });
    return { estado: "emparejado", con: esperando.alias || esperando.nombre, mesa };
  }

  // Si no hay nadie esperando pero esta ronda tiene un bye, ese es justo quien
  // tampoco tiene con quien jugar: se sientan juntos.
  const conBye = await env.DB.prepare(
    `SELECT e.jugador_a_id AS id, p.nombre, p.alias
       FROM evt_emparejamientos e JOIN evt_participantes p ON p.id = e.jugador_a_id
      WHERE e.ronda_id = ? AND e.anulado = 0 AND e.es_bye = 1
        AND e.jugador_a_id <> ?
        AND NOT EXISTS (SELECT 1 FROM evt_amistosos a
                         WHERE a.ronda_id = e.ronda_id
                           AND (a.jugador_a_id = e.jugador_a_id OR a.jugador_b_id = e.jugador_a_id))
      LIMIT 1`
  )
    .bind(rondaId, participanteId)
    .first();
  if (conBye) {
    const mesa = await siguienteMesa(env, rondaId);
    await env.DB.prepare(
      `INSERT INTO evt_amistosos (id, ronda_id, mesa, jugador_a_id, jugador_b_id, motivo)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(nuevoId(), rondaId, mesa, participanteId, conBye.id, motivo || null)
      .run();
    registrar("info", "amistoso_con_el_del_bye", { ronda: rondaId, mesa });
    return { estado: "emparejado", con: conBye.alias || conBye.nombre, mesa };
  }

  await env.DB.prepare(
    `INSERT INTO evt_amistosos (id, ronda_id, mesa, jugador_a_id, jugador_b_id, motivo)
     VALUES (?, ?, NULL, ?, NULL, ?)`
  )
    .bind(nuevoId(), rondaId, participanteId, motivo || null)
    .run();
  return { estado: "esperando", con: null, mesa: null };
}

/** Saca a un jugador de los amistosos de la ronda. El que esperaba con el, sigue esperando. */
export async function levantarDeAmistoso(env, rondaId, participanteId) {
  const fila = await env.DB.prepare(
    `SELECT id, jugador_a_id, jugador_b_id FROM evt_amistosos
      WHERE ronda_id = ? AND (jugador_a_id = ? OR jugador_b_id = ?)`
  )
    .bind(rondaId, participanteId, participanteId)
    .first();
  if (!fila) return false;

  if (fila.jugador_a_id === participanteId && fila.jugador_b_id) {
    // Se va el primero: el otro se queda en su sitio, esperando.
    await env.DB.prepare(`UPDATE evt_amistosos SET jugador_a_id = ?, jugador_b_id = NULL, mesa = NULL WHERE id = ?`)
      .bind(fila.jugador_b_id, fila.id)
      .run();
  } else if (fila.jugador_b_id === participanteId) {
    await env.DB.prepare(`UPDATE evt_amistosos SET jugador_b_id = NULL, mesa = NULL WHERE id = ?`).bind(fila.id).run();
  } else {
    await env.DB.prepare(`DELETE FROM evt_amistosos WHERE id = ?`).bind(fila.id).run();
  }
  return true;
}

/** Las mesas amistosas de la ronda, con sus nombres. [] si no hay tabla. */
export async function amistososDeRonda(env, rondaId) {
  try {
    return await leerAmistosos(env, rondaId);
  } catch (e) {
    registrar("warn", "amistosos_no_disponibles", { error: String(e && e.message) });
    return [];
  }
}

async function leerAmistosos(env, rondaId) {
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.mesa, a.motivo,
            a.jugador_a_id, pa.nombre AS nombre_a, pa.alias AS alias_a,
            a.jugador_b_id, pb.nombre AS nombre_b, pb.alias AS alias_b
       FROM evt_amistosos a
       JOIN evt_participantes pa ON pa.id = a.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = a.jugador_b_id
      WHERE a.ronda_id = ?
      ORDER BY a.mesa IS NULL, a.mesa, a.creado_en`
  )
    .bind(rondaId)
    .all();
  return (results || []).map((f) => ({
    id: f.id,
    mesa: f.mesa,
    motivo: f.motivo,
    jugador_a: { id: f.jugador_a_id, nombre: f.alias_a || f.nombre_a },
    jugador_b: f.jugador_b_id ? { id: f.jugador_b_id, nombre: f.alias_b || f.nombre_b } : null,
  }));
}

/** La mesa amistosa de un jugador en la ronda, o null. Para su movil. */
export async function amistosoDeJugador(env, rondaId, participanteId) {
  try {
    return await leerAmistosoDeJugador(env, rondaId, participanteId);
  } catch {
    return null;
  }
}

async function leerAmistosoDeJugador(env, rondaId, participanteId) {
  const f = await env.DB.prepare(
    `SELECT a.mesa, a.jugador_a_id, a.jugador_b_id,
            pa.nombre AS nombre_a, pa.alias AS alias_a, pb.nombre AS nombre_b, pb.alias AS alias_b
       FROM evt_amistosos a
       JOIN evt_participantes pa ON pa.id = a.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = a.jugador_b_id
      WHERE a.ronda_id = ? AND (a.jugador_a_id = ? OR a.jugador_b_id = ?)`
  )
    .bind(rondaId, participanteId, participanteId)
    .first();
  if (!f) return null;
  const soyA = f.jugador_a_id === participanteId;
  const rival = soyA ? f.alias_b || f.nombre_b : f.alias_a || f.nombre_a;
  return { mesa: f.mesa, rival: rival || null };
}

// Las mesas amistosas se numeran aparte de las del torneo, para que nadie se
// confunda de sitio: A1, A2...
async function siguienteMesa(env, rondaId) {
  const f = await env.DB.prepare(`SELECT MAX(mesa) AS m FROM evt_amistosos WHERE ronda_id = ?`).bind(rondaId).first();
  return (f && f.m ? f.m : 0) + 1;
}
