import { json } from "../../../../../_lib/auth.js";
import { exigirGenerador } from "../../../../../_lib/retratos/generador.js";
import { renovarTrabajo } from "../../../../../_lib/retratos/retratos-db.js";

// POST /api/evento/generador/trabajos/:id/latido -> renueva el plazo
//
// { ok: false, estado: "cancelado" } si el trabajo ya no hace falta (por
// ejemplo, el jugador borro su foto): el generador debe dejarlo.

export async function onRequestPost({ request, params, env }) {
  let evento;
  try {
    evento = await exigirGenerador(request, env, params.id);
  } catch (resp) {
    return resp;
  }
  return json(await renovarTrabajo(env, evento, params.id));
}
