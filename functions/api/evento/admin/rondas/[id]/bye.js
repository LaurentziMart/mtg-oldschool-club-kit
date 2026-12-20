import { requireAuth, json } from "../../../../../_lib/auth.js";
import { nuevoId, leerJson, auditar, registrar } from "../../../../../_lib/evento/db.js";
import { olvidarClasificacion } from "../../../../../_lib/evento/torneo-db.js";

// POST /api/evento/admin/rondas/:id/bye   { participante_id }
//
// Da un bye en esta ronda a un jugador que no tiene mesa en ella: el que llega
// tarde, cuando la ronda ya esta emparejada y no se quiere tocar lo que ya
// esta jugandose. Vale 2-0 y 3 puntos, igual que cualquier otro bye.
//
// El emparejador solo reparte byes al generar la ronda, asi que hasta ahora la
// unica salida era volver a emparejar, que rompe las mesas en curso.
//
// - Ronda en propuesta: se crea solo la mesa de bye y el resultado lo pone
//   "publicar" cuando se publique, por el camino de siempre.
// - Ronda ya publicada o en curso: se crea tambien el resultado, porque ese
//   momento ya paso.
//
// Nunca toca una mesa ajena ni una ronda cerrada.

const ESTADOS_RONDA = ["propuesta", "publicada", "en_curso", "pausada", "esperando_resultados"];

export async function onRequestPost({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = (await leerJson(request)) || {};
  const participanteId = typeof cuerpo.participante_id === "string" ? cuerpo.participante_id.trim() : "";
  if (!participanteId || participanteId.length > 64) {
    return json({ error: "Falta el jugador al que dar el bye" }, { status: 400 });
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
      { error: `La ronda ${ronda.numero} esta "${ronda.estado}": ya no admite byes nuevos.` },
      { status: 409 }
    );
  }
  // En el corte juegan los clasificados del cuadro: un bye ahi no significa nada.
  if (ronda.fase !== "suizo") {
    return json({ error: "En las rondas del corte no se pueden dar byes a mano." }, { status: 409 });
  }

  const jugador = await env.DB.prepare(
    `SELECT id, nombre, alias, estado FROM evt_participantes WHERE id = ? AND evento_id = ?`
  )
    .bind(participanteId, ronda.evento_id)
    .first();
  if (!jugador) return json({ error: "Ese jugador no es de este evento" }, { status: 404 });
  if (jugador.estado !== "activo") {
    return json({ error: `${jugador.nombre} esta "${jugador.estado}": reactivalo antes de darle el bye.` }, { status: 409 });
  }

  // Una sola mesa por jugador y ronda (lo mismo que exigen los indices unicos).
  const yaTiene = await env.DB.prepare(
    `SELECT id, mesa, es_bye FROM evt_emparejamientos
      WHERE ronda_id = ? AND anulado = 0 AND (jugador_a_id = ? OR jugador_b_id = ?)`
  )
    .bind(params.id, participanteId, participanteId)
    .first();
  if (yaTiene) {
    return json(
      {
        error: yaTiene.es_bye
          ? `${jugador.nombre} ya tiene bye en la ronda ${ronda.numero}.`
          : `${jugador.nombre} ya juega en la mesa ${yaTiene.mesa} de la ronda ${ronda.numero}.`,
      },
      { status: 409 }
    );
  }

  const emparejamientoId = nuevoId();
  const sentencias = [
    env.DB.prepare(
      `INSERT INTO evt_emparejamientos
         (id, ronda_id, mesa, jugador_a_id, jugador_b_id, es_bye, puntos_a, puntos_b, repeticiones)
       VALUES (?, ?, NULL, ?, NULL, 1, 0, NULL, 0)`
    ).bind(emparejamientoId, params.id, participanteId),
  ];
  // Con la ronda ya publicada, "publicar" no va a volver a pasar por aqui.
  const resuelto = ronda.estado !== "propuesta";
  if (resuelto) {
    sentencias.push(
      env.DB.prepare(
        `INSERT INTO evt_resultados
           (id, emparejamiento_id, version, juegos_a, juegos_b, juegos_empatados, origen, estado, vigente)
         VALUES (?, ?, 1, 2, 0, 0, 'bye', 'confirmado', 1)`
      ).bind(nuevoId(), emparejamientoId)
    );
  }
  await env.DB.batch(sentencias);
  // La clasificacion esta cacheada: con 3 puntos nuevos deja de valer.
  await olvidarClasificacion(ronda.torneo_id);

  await auditar(env, {
    eventoId: ronda.evento_id,
    actor: "admin",
    accion: "bye_concedido",
    entidad: "emparejamiento",
    entidadId: emparejamientoId,
    detalle: { ronda: ronda.numero, jugador: jugador.nombre, participante_id: participanteId, resuelto },
  });
  registrar("info", "bye_concedido", { ronda: ronda.numero, jugador: participanteId, resuelto });

  return json({
    ok: true,
    emparejamiento_id: emparejamientoId,
    ronda: ronda.numero,
    jugador: jugador.alias || jugador.nombre,
    // true: ya tiene sus 3 puntos. false: los tendra al publicar la ronda.
    puntuado: resuelto,
  });
}
