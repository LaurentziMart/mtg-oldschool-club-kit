import { requireAuth, json } from "../../../../../_lib/auth.js";
import { nuevoId, leerJson, auditar, registrar } from "../../../../../_lib/evento/db.js";
import { olvidarClasificacion } from "../../../../../_lib/evento/torneo-db.js";
import { sentarEnAmistoso, amistososDeRonda } from "../../../../../_lib/evento/amistosos.js";

// POST /api/evento/admin/rondas/:id/ausente   { participante_id }
//
// "No puede jugar esta ronda": el que se apunto a mediodia, el que se fue a
// comer, el que llega tarde. Pierde la ronda 0-2 y su rival la gana 2-0.
//
// Lo importante es lo otro: el rival se quedaria sentado mirando. Asi que
// entra en la bolsa de amistosos de la ronda y se le busca pareja entre los
// que estan en su misma situacion (otro rival sin partida, o el del bye).
// Esa mesa amistosa no cuenta para nada: es para que la gente juegue.
//
// Nunca toca una mesa ajena ni una ronda cerrada.

const ESTADOS_RONDA = ["publicada", "en_curso", "pausada", "esperando_resultados"];

export async function onRequestPost({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = (await leerJson(request)) || {};
  const participanteId = typeof cuerpo.participante_id === "string" ? cuerpo.participante_id.trim() : "";
  if (!participanteId || participanteId.length > 64) {
    return json({ error: "Falta el jugador que no puede jugar" }, { status: 400 });
  }

  const ronda = await env.DB.prepare(
    `SELECT r.id, r.numero, r.fase, r.estado, r.torneo_id, t.evento_id
       FROM evt_rondas r JOIN evt_torneos t ON t.id = r.torneo_id
      WHERE r.id = ?`
  )
    .bind(params.id)
    .first();
  if (!ronda) return json({ error: "Ronda no encontrada" }, { status: 404 });
  if (!ESTADOS_RONDA.includes(ronda.estado)) {
    return json(
      {
        error:
          ronda.estado === "propuesta"
            ? `La ronda ${ronda.numero} no esta publicada todavia: publicala o quita al jugador antes de generarla.`
            : `La ronda ${ronda.numero} esta "${ronda.estado}": ya no se puede tocar.`,
      },
      { status: 409 }
    );
  }

  const jugador = await env.DB.prepare(
    `SELECT id, nombre, alias FROM evt_participantes WHERE id = ? AND evento_id = ?`
  )
    .bind(participanteId, ronda.evento_id)
    .first();
  if (!jugador) return json({ error: "Ese jugador no es de este evento" }, { status: 404 });

  const mesa = await env.DB.prepare(
    `SELECT e.id, e.mesa, e.es_bye, e.jugador_a_id, e.jugador_b_id,
            pa.nombre AS nombre_a, pa.alias AS alias_a, pb.nombre AS nombre_b, pb.alias AS alias_b
       FROM evt_emparejamientos e
       JOIN evt_participantes pa ON pa.id = e.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = e.jugador_b_id
      WHERE e.ronda_id = ? AND e.anulado = 0 AND (e.jugador_a_id = ? OR e.jugador_b_id = ?)`
  )
    .bind(params.id, participanteId, participanteId)
    .first();
  if (!mesa) {
    return json({ error: `${jugador.nombre} no tiene mesa en la ronda ${ronda.numero}.` }, { status: 409 });
  }
  if (mesa.es_bye) {
    return json(
      { error: `${jugador.nombre} tiene bye en esta ronda: no hay partida que dar por perdida.` },
      { status: 409 }
    );
  }

  const vigente = await env.DB.prepare(
    `SELECT estado, juegos_a, juegos_b FROM evt_resultados WHERE emparejamiento_id = ? AND vigente = 1`
  )
    .bind(mesa.id)
    .first();
  if (vigente && vigente.estado === "confirmado") {
    return json(
      {
        error: `La mesa ${mesa.mesa} ya tiene resultado (${vigente.juegos_a}-${vigente.juegos_b}). Corrigelo con "Apuntar resultado" si hace falta.`,
        codigo: "ya_confirmado",
      },
      { status: 409 }
    );
  }

  const soyA = mesa.jugador_a_id === participanteId;
  const rivalId = soyA ? mesa.jugador_b_id : mesa.jugador_a_id;
  const rivalNombre = soyA ? mesa.alias_b || mesa.nombre_b : mesa.alias_a || mesa.nombre_a;
  // El ausente pierde: 0-2 desde su lado.
  const juegosA = soyA ? 0 : 2;
  const juegosB = soyA ? 2 : 0;

  const version = await siguienteVersion(env, mesa.id);
  await env.DB.batch([
    env.DB.prepare(`UPDATE evt_resultados SET vigente = 0 WHERE emparejamiento_id = ? AND vigente = 1`).bind(mesa.id),
    env.DB.prepare(
      `INSERT INTO evt_resultados
         (id, emparejamiento_id, version, juegos_a, juegos_b, juegos_empatados, origen, estado, vigente, motivo)
       VALUES (?, ?, ?, ?, ?, 0, 'organizador', 'confirmado', 1, ?)`
    ).bind(nuevoId(), mesa.id, version, juegosA, juegosB, `${jugador.nombre} no puede jugar esta ronda`),
  ]);
  await olvidarClasificacion(ronda.torneo_id);

  // Y al rival, que se ha quedado sin partida, se le busca con quien jugar. El
  // resultado ya esta guardado: si esto fallara (por ejemplo, sin la migracion
  // 010 en esta base), la derrota y la victoria se quedan bien puestas igual.
  let amistoso = { estado: "no_disponible", con: null, mesa: null };
  try {
    amistoso = await sentarEnAmistoso(env, {
      rondaId: params.id,
      participanteId: rivalId,
      motivo: `su rival (${jugador.nombre}) no puede jugar esta ronda`,
    });
  } catch (e) {
    registrar("warn", "amistoso_no_creado", { ronda: ronda.numero, error: String(e && e.message) });
  }

  await auditar(env, {
    eventoId: ronda.evento_id,
    actor: "admin",
    accion: "jugador_ausente",
    entidad: "emparejamiento",
    entidadId: mesa.id,
    detalle: {
      ronda: ronda.numero,
      mesa: mesa.mesa,
      ausente: jugador.nombre,
      rival: rivalNombre,
      amistoso: amistoso.estado,
    },
  });
  registrar("info", "jugador_ausente", { ronda: ronda.numero, mesa: mesa.mesa, jugador: participanteId });

  return json({
    ok: true,
    ronda: ronda.numero,
    mesa: mesa.mesa,
    ausente: jugador.alias || jugador.nombre,
    rival: rivalNombre,
    // "emparejado" (tiene con quien jugar) o "esperando" (de momento, solo).
    amistoso: amistoso.estado,
    con: amistoso.con || null,
    amistosos: await amistososDeRonda(env, params.id),
  });
}

async function siguienteVersion(env, emparejamientoId) {
  const fila = await env.DB.prepare(`SELECT MAX(version) AS v FROM evt_resultados WHERE emparejamiento_id = ?`)
    .bind(emparejamientoId)
    .first();
  return (fila && fila.v ? fila.v : 0) + 1;
}
