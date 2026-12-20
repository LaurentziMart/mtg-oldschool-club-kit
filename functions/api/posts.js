import { requireAuth, getSession, json } from "../_lib/auth.js";

// GET /api/posts  -> lista pública de entradas publicadas
//   ?all=1 (con sesión) devuelve también borradores
// POST /api/posts -> crea una entrada (requiere sesión)

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const wantAll = url.searchParams.get("all") === "1";

  let onlyPublished = true;
  if (wantAll && (await getSession(request, env))) {
    onlyPublished = false;
  }

  const where = onlyPublished ? "WHERE published = 1" : "";
  const { results } = await env.DB.prepare(
    `SELECT id, title, slug, excerpt, body, cover_image, gallery_id, lang, published, created_at, updated_at
     FROM posts ${where} ORDER BY created_at DESC`
  ).all();

  return json({ posts: results });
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
  const text = (body.body || "").trim();
  if (!title || !text) {
    return json({ error: "Título y contenido son obligatorios" }, { status: 400 });
  }

  const slug = (body.slug || title)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

  const res = await env.DB.prepare(
    `INSERT INTO posts (title, slug, excerpt, body, cover_image, gallery_id, lang, published)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      title,
      slug,
      (body.excerpt || "").trim() || null,
      text,
      (body.cover_image || "").trim() || null,
      body.gallery_id ? Number(body.gallery_id) : null,
      body.lang || "es",
      body.published === false || body.published === 0 ? 0 : 1
    )
    .run();

  return json({ ok: true, id: res.meta.last_row_id }, { status: 201 });
}
