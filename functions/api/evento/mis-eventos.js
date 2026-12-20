import { json } from "../../_lib/auth.js";
import { exigirParticipante } from "../../_lib/evento/sesion.js";
import { menuDeEventos } from "../../_lib/evento/mis-eventos.js";

// GET /api/evento/mis-eventos
//
// Los eventos en los que esta inscrito el jugador del enlace (mismo email),
// para el menu de arriba de su pagina. Siempre desde el participante del
// enlace, aunque el movil este mirando otro evento.

export async function onRequestGet({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  const base = participante.base ? { ...participante, id: participante.base } : participante;
  return json(await menuDeEventos(env, base), { headers: { "Cache-Control": "no-store" } });
}
