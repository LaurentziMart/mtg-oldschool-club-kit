import { requireAuth, json } from "../../../_lib/auth.js";
import { eventoDeTrabajo, idDePeticion } from "../../../_lib/evento/db.js";

// GET /api/evento/admin/inscritos-web?evento_id=...
//
// Personas que se apuntaron en la web del club (tabla `signups`) al evento de la
// web enlazado con este torneo (evt_eventos.evento_web_id). Es la lista que el
// organizador tiene a mano en la mesa de inscripcion.
//
// Solo lectura: nunca modifica `signups`. Las solicitudes rechazadas no salen.
// Cada una indica si ya esta inscrita en el torneo: por el enlace guardado al
// inscribirla desde esta lista o, si se inscribio a mano, porque hay un
// participante con el mismo nombre.

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ error: "Evento no encontrado" }, { status: 404 });
  if (!evento.evento_web_id) return json({ evento_web: null, inscritos: [] });

  const web = await env.DB.prepare(`SELECT id, title, event_date, place FROM events WHERE id = ?`)
    .bind(evento.evento_web_id)
    .first();
  if (!web) return json({ evento_web: null, inscritos: [], aviso: "El evento de la web enlazado ya no existe" });

  const { results } = await env.DB.prepare(
    `SELECT s.id, s.name, s.email, t.telefono, s.status, s.created_at,
            pw.participante_id,
            (SELECT p.id FROM evt_participantes p
              WHERE p.evento_id = ? AND p.nombre = s.name COLLATE NOCASE LIMIT 1) AS mismo_nombre_id
       FROM signups s
       LEFT JOIN signups_telefono t ON t.signup_id = s.id
       LEFT JOIN evt_participantes_web pw ON pw.signup_id = s.id AND pw.evento_id = ?
      WHERE s.event_id = ? AND s.status != 'rejected'
      ORDER BY CASE s.status WHEN 'confirmed' THEN 0 ELSE 1 END, s.name COLLATE NOCASE`
  )
    .bind(evento.id, evento.id, web.id)
    .all();

  return json({
    evento_web: { id: web.id, titulo: web.title, fecha: web.event_date, lugar: web.place },
    inscritos: (results || []).map((s) => ({
      signup_id: s.id,
      nombre: s.name,
      email: s.email,
      telefono: s.telefono || null,
      estado: s.status === "confirmed" ? "confirmada" : "pendiente",
      solicitada_en: s.created_at,
      participante_id: s.participante_id || s.mismo_nombre_id || null,
      enlazado: Boolean(s.participante_id),
    })),
  });
}
