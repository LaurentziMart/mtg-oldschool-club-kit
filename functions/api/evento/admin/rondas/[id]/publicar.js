import { requireAuth, json } from "../../../../../_lib/auth.js";
import { nuevoId, ahora, leerJson, ajustes, auditar, registrar } from "../../../../../_lib/evento/db.js";
import { encolar } from "../../../../../_lib/evento/outbox-db.js";
import { mensajeEmparejamientos, claveEmparejamientos } from "../../../../../_lib/evento/outbox.js";
import { notificarEmparejamientos, enSegundoPlano } from "../../../../../_lib/evento/notificaciones.js";
import { olvidarClasificacion } from "../../../../../_lib/evento/torneo-db.js";

// POST /api/evento/admin/rondas/:id/publicar
//
// Hace oficial una propuesta. A partir de aqui los emparejamientos son
// inmutables salvo anulacion administrativa auditada.
//
// Un bye no espera resultado de nadie: al publicar se registra ya como
// victoria 2-0 confirmada, que es lo que fija el encargo.

export async function onRequestPost({ request, params, env, waitUntil }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = (await leerJson(request)) || {};

  const ronda = await env.DB.prepare(
    `SELECT r.*, t.evento_id FROM evt_rondas r JOIN evt_torneos t ON t.id = r.torneo_id WHERE r.id = ?`
  )
    .bind(params.id)
    .first();
  if (!ronda) return json({ error: "Ronda no encontrada" }, { status: 404 });

  if (ronda.estado !== "propuesta") {
    return json(
      { error: `La ronda ${ronda.numero} ya esta en estado "${ronda.estado}" y no se puede volver a publicar.` },
      { status: 409 }
    );
  }

  const evento = await env.DB.prepare(`SELECT id, estado FROM evt_eventos WHERE id = ?`).bind(ronda.evento_id).first();
  if (!evento || !["inscripcion", "en_curso", "top_cut"].includes(evento.estado)) {
    return json(
      { error: `El evento esta en estado "${evento ? evento.estado : "?"}" y ya no admite publicar rondas.` },
      { status: 409 }
    );
  }

  // Si el emparejador tuvo que repetir un cruce, el organizador debe asumirlo
  // explicitamente antes de que los jugadores lo vean.
  let meta = {};
  try {
    meta = JSON.parse(ronda.propuesta_json || "{}");
  } catch {
    meta = {};
  }
  const rematches = (meta.avisos || []).filter((a) => a.tipo === "rematch");
  if (rematches.length > 0 && cuerpo.confirmado !== true) {
    return json(
      {
        error: "Esta ronda repite algun emparejamiento. Confirma que quieres publicarla igualmente.",
        codigo: "requiere_confirmacion",
        avisos: rematches,
      },
      { status: 409 }
    );
  }

  const { results: emparejamientos } = await env.DB.prepare(
    `SELECT id, mesa, jugador_a_id, es_bye FROM evt_emparejamientos WHERE ronda_id = ? AND anulado = 0`
  )
    .bind(params.id)
    .all();

  const sentencias = [
    env.DB.prepare(`UPDATE evt_rondas SET estado = 'publicada' WHERE id = ? AND estado = 'propuesta'`).bind(params.id),
  ];

  // El bye se resuelve solo: 3 puntos y 2-0.
  for (const e of (emparejamientos || []).filter((x) => x.es_bye)) {
    sentencias.push(
      env.DB.prepare(
        `INSERT INTO evt_resultados
           (id, emparejamiento_id, version, juegos_a, juegos_b, juegos_empatados, origen, estado, vigente)
         VALUES (?, ?, 1, 2, 0, 0, 'bye', 'confirmado', 1)`
      ).bind(nuevoId(), e.id)
    );
  }

  // El evento pasa a en_curso en cuanto se publica la primera ronda, y a
  // top_cut con la primera fase del corte.
  if (ronda.fase !== "suizo" && evento.estado !== "top_cut") {
    sentencias.push(
      env.DB.prepare(`UPDATE evt_eventos SET estado = 'top_cut', actualizado_en = ? WHERE id = ?`).bind(ahora(), evento.id)
    );
    sentencias.push(env.DB.prepare(`UPDATE evt_torneos SET estado = 'corte' WHERE evento_id = ?`).bind(evento.id));
  } else if (evento.estado === "inscripcion") {
    sentencias.push(
      env.DB.prepare(`UPDATE evt_eventos SET estado = 'en_curso', actualizado_en = ? WHERE id = ?`).bind(
        ahora(),
        evento.id
      )
    );
    sentencias.push(env.DB.prepare(`UPDATE evt_torneos SET estado = 'suizo' WHERE evento_id = ?`).bind(evento.id));
  }

  await env.DB.batch(sentencias);
  // Ronda nueva en el historial y el bye ya puntua.
  await olvidarClasificacion(ronda.torneo_id);

  // Emparejamientos al grupo: util para quien no mire el movil. Va despues del
  // batch y fuera de el: si falla, la ronda ya esta publicada igualmente.
  try {
    const config = await ajustes(env, ronda.evento_id);
    if (config.whatsapp_emparejamientos !== false) {
      const semillas = (meta.corte && meta.corte.semillas) || {};
      const { results: filas } = await env.DB.prepare(
        `SELECT e.mesa, e.es_bye, e.jugador_a_id, e.jugador_b_id,
                pa.nombre AS nombre_a, pa.alias AS alias_a, pb.nombre AS nombre_b, pb.alias AS alias_b
           FROM evt_emparejamientos e
           JOIN evt_participantes pa ON pa.id = e.jugador_a_id
           LEFT JOIN evt_participantes pb ON pb.id = e.jugador_b_id
          WHERE e.ronda_id = ? AND e.anulado = 0
          ORDER BY e.es_bye ASC, e.mesa ASC`
      )
        .bind(params.id)
        .all();
      const anuladas = await env.DB.prepare(`SELECT COUNT(*) AS n FROM evt_emparejamientos WHERE ronda_id = ? AND anulado = 1`)
        .bind(params.id)
        .first();
      await encolar(env, ronda.evento_id, {
        clave: claveEmparejamientos(params.id, anuladas ? anuladas.n : 0),
        texto: mensajeEmparejamientos(config, {
          ronda: ronda.numero,
          fase: ronda.fase,
          plazas: meta.corte ? meta.corte.plazas : null,
          mesas: (filas || []).map((m) => ({
            mesa: m.mesa,
            bye: Boolean(m.es_bye),
            nombreA: m.alias_a || m.nombre_a,
            nombreB: m.alias_b || m.nombre_b,
            semillaA: semillas[m.jugador_a_id] || null,
            semillaB: semillas[m.jugador_b_id] || null,
          })),
        }),
        referencia: `ronda:${params.id}`,
      });
    }
  } catch (e) {
    registrar("error", "whatsapp_encolar_emparejamientos_fallido", { ronda: ronda.numero, error: String(e && e.message) });
  }

  // Notificacion push personal: a cada jugador, su mesa y su rival. En segundo
  // plano y sin lanzar nunca: la ronda ya esta publicada pase lo que pase.
  await enSegundoPlano(waitUntil, notificarEmparejamientos(env, params.id));

  await auditar(env, {
    eventoId: ronda.evento_id,
    actor: "admin",
    accion: "ronda_publicada",
    entidad: "ronda",
    entidadId: params.id,
    detalle: { numero: ronda.numero, mesas: (emparejamientos || []).length, rematches: rematches.length },
  });
  registrar("info", "ronda_publicada", { ronda: ronda.numero, mesas: (emparejamientos || []).length });

  return json({
    ok: true,
    ronda_id: params.id,
    numero: ronda.numero,
    estado: "publicada",
    byes_resueltos: (emparejamientos || []).filter((x) => x.es_bye).length,
  });
}
