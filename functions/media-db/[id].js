// GET /media-db/<id>  -> sirve una imagen guardada en la base de datos D1.
export async function onRequestGet({ params, env }) {
  const row = await env.DB.prepare(`SELECT content_type, data FROM media WHERE id = ?`)
    .bind(params.id)
    .first();
  if (!row) return new Response("No encontrado", { status: 404 });

  // D1 puede devolver el BLOB como ArrayBuffer o como array de números:
  // hay que normalizarlo a bytes reales o la imagen se sirve corrupta.
  const data =
    row.data instanceof ArrayBuffer || ArrayBuffer.isView(row.data)
      ? row.data
      : new Uint8Array(row.data);

  return new Response(data, {
    headers: {
      "Content-Type": row.content_type || "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
