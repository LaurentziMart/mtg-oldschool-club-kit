import { json } from "../../_lib/auth.js";
import { registrar } from "../../_lib/evento/db.js";
import { participanteDeSesion, revocarSesion, cookiesDeCierre } from "../../_lib/evento/sesion.js";

// POST /api/evento/salir -> cierra la sesion del jugador
//
// Revoca la sesion en base de datos ademas de borrar la cookie: si alguien
// se hubiera quedado con la cookie, deja de servirle igualmente.

export async function onRequestPost({ request, env }) {
  const participante = await participanteDeSesion(request, env);
  if (participante) {
    await revocarSesion(env, participante.sesionId);
    registrar("info", "sesion_cerrada", { participante: participante.id });
  }

  const cabeceras = new Headers({ "Content-Type": "application/json; charset=utf-8" });
  for (const cookie of cookiesDeCierre()) cabeceras.append("Set-Cookie", cookie);

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: cabeceras });
}
