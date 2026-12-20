import { json } from "../../../_lib/auth.js";
import { estadoVapid } from "../../../_lib/evento/push.js";

// GET /api/evento/notificaciones/estado -> { configurado, motivo }
//
// Diagnostico publico de las claves VAPID: solo dice si estan y si valen, nunca
// su valor. Sirve para comprobar el despliegue sin entrar en la mesa de control.

export async function onRequestGet({ env }) {
  return json(estadoVapid(env), { headers: { "Cache-Control": "no-store" } });
}
