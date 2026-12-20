import { json } from "../../../_lib/auth.js";
import { exigirParticipante } from "../../../_lib/evento/sesion.js";
import { clavePublica } from "../../../_lib/evento/notificaciones.js";

// GET /api/evento/notificaciones/clave -> { clave_publica }
//
// Clave publica VAPID con la que el navegador del jugador se suscribe. null si
// el servidor no tiene las claves configuradas: la pantalla no ofrece nada.

export async function onRequestGet({ request, env }) {
  try {
    await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  return json({ clave_publica: clavePublica(env) });
}
