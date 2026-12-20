import { requireAuth, json } from "../../../_lib/auth.js";
import { telefonoConPrefijo, AVISO_PREFIJO } from "../../../_lib/evento/contacto.js";

// POST /api/events/:id/signups  -> crear solicitud (público)
// GET  /api/events/:id/signups  -> listar solicitudes del evento (requiere sesión)

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function onRequestPost({ request, params, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, { status: 400 });
  }

  const name = (body.name || "").trim();
  const email = (body.email || "").trim();
  const message = (body.message || "").trim();
  // Telefono para mandarle por WhatsApp su QR si se le inscribe en un torneo.
  const telefono = telefonoConPrefijo(body.phone);

  if (!name || !email) return json({ error: "Nombre y email son obligatorios" }, { status: 400 });
  if (!EMAIL_RE.test(email)) return json({ error: "Email no válido" }, { status: 400 });
  if (!String(body.phone || "").trim()) return json({ error: "El teléfono es obligatorio" }, { status: 400 });
  if (!telefono) return json({ error: AVISO_PREFIJO }, { status: 400 });
  if (name.length > 120 || email.length > 160 || message.length > 2000) {
    return json({ error: "Datos demasiado largos" }, { status: 400 });
  }

  // El evento debe existir y estar publicado y con inscripciones abiertas.
  const ev = await env.DB.prepare(
    `SELECT id, published, closed FROM events WHERE id = ?`
  )
    .bind(params.id)
    .first();
  if (!ev || !ev.published) return json({ error: "Evento no disponible" }, { status: 404 });
  if (ev.closed) return json({ error: "Las inscripciones para este evento están cerradas" }, { status: 409 });

  // Una sola solicitud por persona y evento: mismo email o mismo telefono.
  // Si se la rechazaron puede volver a pedirla.
  const repetida = await env.DB.prepare(
    `SELECT s.id FROM signups s LEFT JOIN signups_telefono t ON t.signup_id = s.id
      WHERE s.event_id = ? AND s.status <> 'rejected'
        AND (lower(trim(s.email)) = lower(?) OR t.telefono = ?)
      LIMIT 1`
  )
    .bind(params.id, email, telefono)
    .first();
  if (repetida) {
    return json({ error: "Ya estás apuntado a este evento con ese email o teléfono" }, { status: 409 });
  }

  // Solicitud y telefono juntos (batch atomico); last_insert_rowid() es el de
  // la solicitud recien creada.
  const [res] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO signups (event_id, name, email, message) VALUES (?, ?, ?, ?)`)
      .bind(params.id, name, email, message || null),
    env.DB.prepare(`INSERT INTO signups_telefono (signup_id, telefono) VALUES (last_insert_rowid(), ?)`)
      .bind(telefono),
  ]);

  return json({ ok: true, id: res.meta.last_row_id }, { status: 201 });
}

export async function onRequestGet({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.event_id, s.name, s.email, t.telefono AS phone, s.message, s.status, s.created_at, s.decided_at
     FROM signups s LEFT JOIN signups_telefono t ON t.signup_id = s.id
     WHERE s.event_id = ? ORDER BY s.created_at DESC`
  )
    .bind(params.id)
    .all();
  return json({ signups: results });
}
