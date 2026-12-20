import { json } from "../../_lib/auth.js";
import { exigirParticipante } from "../../_lib/evento/sesion.js";
import { historialDelEvento } from "../../_lib/evento/mis-eventos.js";

// GET /api/evento/historial
//
// Rondas con todas sus mesas y resultados, las partidas del jugador y la
// clasificacion del suizo. El movil lo pide al abrir un evento y cuando cambia
// la version de mi-estado, no en cada sondeo.

export async function onRequestGet({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  return json(await historialDelEvento(env, participante), { headers: { "Cache-Control": "no-store" } });
}
