import { requireAuth, getSession, json } from "../_lib/auth.js";

// GET /api/galleries        -> galerías publicadas con sus fotos
// GET /api/galleries?all=1  -> todas (requiere sesión); usado por el panel
// POST /api/galleries       -> crear galería (requiere sesión)

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  let onlyPublished = true;
  if (url.searchParams.get("all") === "1" && (await getSession(request, env))) {
    onlyPublished = false;
  }
  const where = onlyPublished ? "WHERE published = 1" : "";
  const { results: galleries } = await env.DB.prepare(
    `SELECT id, title, description, sort_order, created_at
     FROM galleries ${where} ORDER BY sort_order ASC, created_at DESC`
  ).all();

  const { results: photos } = await env.DB.prepare(
    `SELECT id, gallery_id, url, caption, sort_order FROM photos ORDER BY sort_order ASC, id ASC`
  ).all();

  const byGallery = {};
  for (const p of photos) {
    (byGallery[p.gallery_id] ||= []).push(p);
  }
  for (const g of galleries) g.photos = byGallery[g.id] || [];

  return json({ galleries });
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
    `INSERT INTO galleries (title, description, published, sort_order) VALUES (?, ?, ?, ?)`
  )
    .bind(
      title,
      (body.description || "").trim() || null,
      body.published === false || body.published === 0 ? 0 : 1,
      Number(body.sort_order) || 0
    )
    .run();

  return json({ ok: true, id: res.meta.last_row_id }, { status: 201 });
}
