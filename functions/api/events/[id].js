import { requireAuth, json } from "../../_lib/auth.js";

export async function onRequestGet({ params, env }) {
  const row = await env.DB.prepare(
    `SELECT id, title, event_date, place, format, description, cover_image, lang, published, closed, sort_order, created_at
     FROM events WHERE id = ?`
  )
    .bind(params.id)
    .first();
  if (!row) return json({ error: "No encontrado" }, { status: 404 });
  return json({ event: row });
}

export async function onRequestPut({ request, params, env }) {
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

  const existing = await env.DB.prepare(`SELECT id FROM events WHERE id = ?`).bind(params.id).first();
  if (!existing) return json({ error: "No encontrado" }, { status: 404 });

  await env.DB.prepare(
    `UPDATE events SET title = ?, event_date = ?, place = ?, format = ?, description = ?,
       cover_image = ?, lang = ?, published = ?, closed = ?, sort_order = ?
     WHERE id = ?`
  )
    .bind(
      (body.title || "").trim(),
      (body.event_date || "").trim() || null,
      (body.place || "").trim() || null,
      (body.format || "").trim() || null,
      (body.description || "").trim() || null,
      (body.cover_image || "").trim() || null,
      body.lang || "es",
      body.published === false || body.published === 0 ? 0 : 1,
      body.closed === true || body.closed === 1 ? 1 : 0,
      Number(body.sort_order) || 0,
      params.id
    )
    .run();

  return json({ ok: true });
}

export async function onRequestDelete({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  await env.DB.prepare(`DELETE FROM events WHERE id = ?`).bind(params.id).run();
  return json({ ok: true });
}
