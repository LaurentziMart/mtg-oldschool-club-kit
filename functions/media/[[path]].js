// GET /media/<key>  -> sirve una imagen guardada en R2 (público, cacheado).
export async function onRequestGet({ params, env }) {
  if (!env.MEDIA) return new Response("R2 no configurado", { status: 501 });

  const key = Array.isArray(params.path) ? params.path.join("/") : params.path;
  const object = await env.MEDIA.get(key);
  if (!object) return new Response("No encontrado", { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  return new Response(object.body, { headers });
}
