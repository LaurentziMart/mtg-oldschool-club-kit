import { requireAuth, json } from "../../_lib/auth.js";

export async function onRequestGet({ params, env }) {
  const gallery = await env.DB.prepare(
    `SELECT id, title, description, sort_order, created_at FROM galleries WHERE id = ?`
  )
    .bind(params.id)
    .first();
  if (!gallery) return json({ error: "No encontrada" }, { status: 404 });

  const { results: photos } = await env.DB.prepare(
    `SELECT id, gallery_id, url, caption, sort_order FROM photos WHERE gallery_id = ? ORDER BY sort_order ASC, id ASC`
  )
    .bind(params.id)
    .all();
  gallery.photos = photos;
  return json({ gallery });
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

  const existing = await env.DB.prepare(`SELECT id FROM galleries WHERE id = ?`).bind(params.id).first();
  if (!existing) return json({ error: "No encontrada" }, { status: 404 });

  await env.DB.prepare(
    `UPDATE galleries SET title = ?, description = ?, published = ?, sort_order = ? WHERE id = ?`
  )
    .bind(
      (body.title || "").trim(),
      (body.description || "").trim() || null,
      body.published === false || body.published === 0 ? 0 : 1,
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
  // Borrado explícito de fotos + galería (no dependemos de ON DELETE CASCADE en D1).
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM photos WHERE gallery_id = ?`).bind(params.id),
    env.DB.prepare(`DELETE FROM galleries WHERE id = ?`).bind(params.id),
  ]);
  return json({ ok: true });
}
