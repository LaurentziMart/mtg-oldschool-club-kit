import { json } from "../../_lib/auth.js";
import { exigirParticipante } from "../../_lib/evento/sesion.js";
import { estadoDelJugador } from "../../_lib/evento/vista-jugador.js";

// GET /api/evento/mi-estado
//
// La unica peticion que hace el movil del jugador en cada sondeo. Devuelve
// todo lo que necesita su pantalla: mesa, rival, reloj, resultado pendiente y
// puntos, junto con una version que cambia cuando hay algo nuevo que avisar.
//
// Autenticacion con el token del QR personal (Authorization: Bearer ...).

export async function onRequestGet({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }

  const estado = await estadoDelJugador(env, participante);
  return json(estado, { headers: { "Cache-Control": "no-store" } });
}
