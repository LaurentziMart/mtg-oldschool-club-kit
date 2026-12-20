import { requireAuth, json } from "../_lib/auth.js";

// POST /api/upload  (multipart/form-data, campo "file")
// Sube una imagen y devuelve { url }.
//   - Si hay R2 (binding MEDIA): la guarda en R2 -> /media/<key>
//   - Si no: la guarda en la base de datos D1 -> /media-db/<id>
// El navegador ya comprime la imagen antes de enviarla.

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB (límite de fila de D1)
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

export async function onRequestPost({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ error: "Se esperaba multipart/form-data" }, { status: 400 });
  }

  const file = form.get("file");
  if (!file || typeof file === "string") {
    return json({ error: "Falta el archivo" }, { status: 400 });
  }
  if (!ALLOWED.has(file.type)) {
    return json({ error: "Formato no permitido (usa JPG, PNG, WEBP, GIF o AVIF)" }, { status: 415 });
  }
  if (file.size > MAX_BYTES) {
    return json({ error: "La imagen es demasiado grande (máx 2 MB tras comprimir)" }, { status: 413 });
  }

  // Ruta R2 (si está configurado)
  if (env.MEDIA) {
    const key = `${crypto.randomUUID()}.${EXT[file.type] || "bin"}`;
    await env.MEDIA.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
    return json({ ok: true, url: `/media/${key}` }, { status: 201 });
  }

  // Ruta D1 (guardar la imagen dentro de la base de datos)
  const id = crypto.randomUUID();
  const buf = await file.arrayBuffer();
  await env.DB.prepare(`INSERT INTO media (id, content_type, data) VALUES (?, ?, ?)`)
    .bind(id, file.type, buf)
    .run();
  return json({ ok: true, url: `/media-db/${id}` }, { status: 201 });
}
