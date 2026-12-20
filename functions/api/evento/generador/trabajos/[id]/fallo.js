import { json } from "../../../../../_lib/auth.js";
import { leerJson, texto } from "../../../../../_lib/evento/db.js";
import { exigirGenerador } from "../../../../../_lib/retratos/generador.js";
import { fallarRetrato } from "../../../../../_lib/retratos/retratos-db.js";

// POST /api/evento/generador/trabajos/:id/fallo  { error, reintentable }
//
// Reintentable (ComfyUI caido, sin memoria...): vuelve a la cola con espera.
// No reintentable (falta un modelo, la foto no sirve): queda fallido y la mesa
// de control lo ve con su motivo.

export async function onRequestPost({ request, params, env }) {
  let evento;
  try {
    evento = await exigirGenerador(request, env, params.id);
  } catch (resp) {
    return resp;
  }
  const cuerpo = (await leerJson(request)) || {};
  const r = await fallarRetrato(env, evento, params.id, {
    // Texto legible (letras con tilde incluidas), sin caracteres de control.
    error: texto(cuerpo.error, 500).replace(/[^\x20-\x7E\p{L}]/gu, "?"),
    reintentable: cuerpo.reintentable !== false,
  });
  if (!r.ok) return json({ error: r.error }, { status: r.status || 400 });
  return json(r);
}
