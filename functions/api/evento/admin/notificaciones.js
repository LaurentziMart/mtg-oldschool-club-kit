import { requireAuth, json } from "../../../_lib/auth.js";
import { leerJson, eventoDeTrabajo, idDePeticion } from "../../../_lib/evento/db.js";
import { resumenNotificacionesAdmin, enviarMensajeLibre, configurarAutomaticas } from "../../../_lib/evento/notificaciones.js";

// GET  /api/evento/admin/notificaciones -> cuantos jugadores tienen las notificaciones activadas, y quienes
// POST /api/evento/admin/notificaciones
//   { accion: "enviar", titulo, texto }  -> aviso libre a todos los suscritos del evento
//   { accion: "automaticas", activas }   -> encender o apagar los avisos automaticos del torneo

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ evento: null, suscritos: 0, jugadores: [] });
  return json(await resumenNotificacionesAdmin(env, evento));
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

  let r;
  if (cuerpo.accion === "enviar") {
    r = await enviarMensajeLibre(env, evento, { titulo: cuerpo.titulo, texto: cuerpo.texto });
  } else if (cuerpo.accion === "automaticas") {
    r = await configurarAutomaticas(env, evento, cuerpo.activas === true);
  } else {
    return json({ error: "Accion desconocida" }, { status: 400 });
  }
  if (!r.ok) return json({ error: r.error }, { status: r.status });
  return json({ ok: true, resultado: r.resultado || null, ...(await resumenNotificacionesAdmin(env, evento)) });
}
