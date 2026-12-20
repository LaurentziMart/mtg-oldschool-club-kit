import { requireAuth, getSession, json } from "../_lib/auth.js";

// GET /api/events        -> lista pública (solo publicados)
// GET /api/events?all=1  -> todos (requiere sesión); usado por el panel
// POST /api/events       -> crear (requiere sesión)

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  let onlyPublished = true;
  if (url.searchParams.get("all") === "1" && (await getSession(request, env))) {
    onlyPublished = false;
  }
  const where = onlyPublished ? "WHERE published = 1" : "";
  const { results } = await env.DB.prepare(
    `SELECT id, title, event_date, place, format, description, cover_image, lang, published, closed, sort_order, created_at,
       (SELECT COUNT(*) FROM signups WHERE signups.event_id = events.id) AS signup_count,
       (SELECT COUNT(*) FROM signups WHERE signups.event_id = events.id AND status = 'pending') AS pending_count
     FROM events ${where} ORDER BY sort_order ASC, created_at DESC`
  ).all();
  return json({ events: results });
}

export async function onRequestPost({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "JSON inválido" }, { status: 400 });
  }

  const title = (body.title || "").trim();
  if (!title) return json({ error: "El título es obligatorio" }, { status: 400 });

  const res = await env.DB.prepare(
    `INSERT INTO events (title, event_date, place, format, description, cover_image, lang, published, closed, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      title,
      (body.event_date || "").trim() || null,
      (body.place || "").trim() || null,
      (body.format || "").trim() || null,
      (body.description || "").trim() || null,
      (body.cover_image || "").trim() || null,
      body.lang || "es",
      body.published === false || body.published === 0 ? 0 : 1,
      body.closed === true || body.closed === 1 ? 1 : 0,
      Number(body.sort_order) || 0
    )
    .run();

  return json({ ok: true, id: res.meta.last_row_id }, { status: 201 });
}
