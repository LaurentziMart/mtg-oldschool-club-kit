import { requireAuth, json } from "../../../_lib/auth.js";
import { leerJson, eventoDeTrabajo, idDePeticion } from "../../../_lib/evento/db.js";
import { configListado, cambiarListado } from "../../../_lib/evento/listado.js";

// GET  /api/evento/admin/listado -> { activo, codigo } del listado para los jugadores
// POST /api/evento/admin/listado
//   { accion: "compartir" }     -> activarlo (mismo enlace si ya existia)
//   { accion: "nuevo_enlace" }  -> cambiar el enlace: el anterior deja de valer
//   { accion: "dejar" }         -> dejar de compartirlo

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ activo: false, codigo: null });
  return json(await configListado(env, evento.id));
}

export async function onRequestPost({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });
  const evento = await eventoDeTrabajo(env, idDePeticion(request, cuerpo));
  if (!evento) return json({ error: "No hay evento" }, { status: 409 });
  const r = await cambiarListado(env, evento, cuerpo.accion);
  if (!r.ok) return json({ error: r.error }, { status: r.status });
  return json(r);
}
