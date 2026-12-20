import { json } from "../../_lib/auth.js";
import { eventoPorId } from "../../_lib/evento/db.js";
import { exigirParticipante } from "../../_lib/evento/sesion.js";
import { torneoDe } from "../../_lib/evento/torneo-db.js";
import { vistaDeRonda } from "../../_lib/evento/vista-jugador.js";

// GET /api/evento/ronda -> mesa, rival, reloj y estado del resultado
//
// El movil usa /api/evento/mi-estado, que incluye esto y mas en una sola
// peticion. Este endpoint se mantiene para quien solo necesite la ronda.

export async function onRequestGet({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }

  const evento = await eventoPorId(env, participante.eventoId);
  const torneo = evento ? await torneoDe(env, evento.id) : null;
  const vista = await vistaDeRonda(env, participante, evento, torneo);

  return json({ ...vista, servidor_ahora: new Date().toISOString() });
}
