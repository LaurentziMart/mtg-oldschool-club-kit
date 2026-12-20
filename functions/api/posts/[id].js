import { requireAuth, json } from "../../_lib/auth.js";

// GET    /api/posts/:id  -> una entrada
// PUT    /api/posts/:id  -> editar (requiere sesión)
// DELETE /api/posts/:id  -> borrar (requiere sesión)

export async function onRequestGet({ params, env }) {
  const row = await env.DB.prepare(
    `SELECT id, title, slug, excerpt, body, cover_image, gallery_id, lang, published, created_at, updated_at
     FROM posts WHERE id = ?`
  )
    .bind(params.id)
    .first();
  if (!row) return json({ error: "No encontrado" }, { status: 404 });
  return json({ post: row });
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

  const existing = await env.DB.prepare(`SELECT id FROM posts WHERE id = ?`).bind(params.id).first();
  if (!existing) return json({ error: "No encontrado" }, { status: 404 });

  await env.DB.prepare(
    `UPDATE posts SET title = ?, excerpt = ?, body = ?, cover_image = ?, gallery_id = ?, lang = ?,
       published = ?, updated_at = datetime('now')
     WHERE id = ?`
  )
    .bind(
      (body.title || "").trim(),
      (body.excerpt || "").trim() || null,
      (body.body || "").trim(),
      (body.cover_image || "").trim() || null,
      body.gallery_id ? Number(body.gallery_id) : null,
      body.lang || "es",
      body.published === false || body.published === 0 ? 0 : 1,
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
  await env.DB.prepare(`DELETE FROM posts WHERE id = ?`).bind(params.id).run();
  return json({ ok: true });
}
