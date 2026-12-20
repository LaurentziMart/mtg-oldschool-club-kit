import { json } from "../../_lib/auth.js";
import { leerJson } from "../../_lib/evento/db.js";
import { exigirParticipante, comprobarCsrfSiCookie } from "../../_lib/evento/sesion.js";
import { guardarSuscripcion, quitarSuscripcion } from "../../_lib/evento/notificaciones.js";

// POST   /api/evento/notificaciones  { suscripcion: PushSubscription.toJSON(), idioma } -> activar (o actualizar)
// DELETE /api/evento/notificaciones  { endpoint }                                    -> desactivar en este navegador
//
// La clave publica para suscribirse esta en /api/evento/notificaciones/clave.

async function participanteConCsrf(request, env) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return { respuesta: resp };
  }
  const csrf = comprobarCsrfSiCookie(request, participante);
  if (!csrf.valido) return { respuesta: json({ error: csrf.error, codigo: "csrf" }, { status: 403 }) };
  return { participante };
}

export async function onRequestPost({ request, env }) {
  const { participante, respuesta } = await participanteConCsrf(request, env);
  if (respuesta) return respuesta;
  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });
  const r = await guardarSuscripcion(env, participante, cuerpo, request.url);
  if (!r.ok) return json({ error: r.error }, { status: r.status });
  return json(r);
}

export async function onRequestDelete({ request, env }) {
  const { participante, respuesta } = await participanteConCsrf(request, env);
  if (respuesta) return respuesta;
  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });
  const r = await quitarSuscripcion(env, participante, cuerpo.endpoint);
  if (!r.ok) return json({ error: r.error }, { status: r.status });
  return json(r);
}
