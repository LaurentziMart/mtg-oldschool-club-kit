import { json } from "../../../../../_lib/auth.js";
import { exigirGenerador } from "../../../../../_lib/retratos/generador.js";
import { fotoDelTrabajo } from "../../../../../_lib/retratos/retratos-db.js";

// GET /api/evento/generador/trabajos/:id/foto -> la foto del jugador (image/jpeg)
//
// Solo mientras el trabajo este reclamado: el codigo del generador no da acceso
// a las fotos en general.

export async function onRequestGet({ request, params, env }) {
  let evento;
  try {
    evento = await exigirGenerador(request, env, params.id);
  } catch (resp) {
    return resp;
  }
  const r = await fotoDelTrabajo(env, evento, params.id);
  if (r.error) return json({ error: r.error }, { status: r.status });
  return new Response(r.bytes, {
    headers: {
      "Content-Type": r.tipo || "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
