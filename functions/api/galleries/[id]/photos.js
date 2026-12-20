import { requireAuth, json } from "../../../_lib/auth.js";

// POST /api/galleries/:id/photos  -> añade una foto (url + caption) a la galería
export async function onRequestPost({ request, params, env }) {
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

  const url = (body.url || "").trim();
  if (!url) return json({ error: "La URL de la imagen es obligatoria" }, { status: 400 });

  const gallery = await env.DB.prepare(`SELECT id FROM galleries WHERE id = ?`).bind(params.id).first();
  if (!gallery) return json({ error: "Galería no encontrada" }, { status: 404 });

  const res = await env.DB.prepare(
    `INSERT INTO photos (gallery_id, url, caption, sort_order) VALUES (?, ?, ?, ?)`
  )
    .bind(params.id, url, (body.caption || "").trim() || null, Number(body.sort_order) || 0)
    .run();

  return json({ ok: true, id: res.meta.last_row_id }, { status: 201 });
}
