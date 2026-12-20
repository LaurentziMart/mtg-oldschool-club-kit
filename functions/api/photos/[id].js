import { requireAuth, json } from "../../_lib/auth.js";

// DELETE /api/photos/:id  -> borra una foto (y su objeto en R2 si procede)
export async function onRequestDelete({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const photo = await env.DB.prepare(`SELECT url FROM photos WHERE id = ?`).bind(params.id).first();
  if (photo && photo.url) {
    const url = String(photo.url);
    // Imagen en R2 (/media/<key>)
    const r2m = url.match(/\/media\/(.+)$/);
    if (r2m && env.MEDIA) {
      try { await env.MEDIA.delete(decodeURIComponent(r2m[1])); } catch {}
    }
    // Imagen en D1 (/media-db/<id>)
    const dbm = url.match(/\/media-db\/([^/?#]+)$/);
    if (dbm) {
      try { await env.DB.prepare(`DELETE FROM media WHERE id = ?`).bind(dbm[1]).run(); } catch {}
    }
  }

  await env.DB.prepare(`DELETE FROM photos WHERE id = ?`).bind(params.id).run();
  return json({ ok: true });
}
