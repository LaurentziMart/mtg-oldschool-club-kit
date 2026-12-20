import { json } from "../../../_lib/auth.js";
import { eventoPorId, leerJson, texto } from "../../../_lib/evento/db.js";
import { exigirParticipante, comprobarCsrfSiCookie } from "../../../_lib/evento/sesion.js";
import { responderQuiz, estadoDelQuiz } from "../../../_lib/quiz/quiz-db.js";

// POST /api/evento/quiz/responder  { enigma_id, opcion_id }
//
// Guarda la respuesta y devuelve el siguiente enigma, sin decir si se ha
// acertado. Tras el ultimo, devuelve el resultado completo.

export async function onRequestPost({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  const csrf = comprobarCsrfSiCookie(request, participante);
  if (!csrf.valido) return json({ error: csrf.error, codigo: "csrf" }, { status: 403 });

  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });
  const enigmaId = texto(cuerpo.enigma_id, 60);
  const opcionId = texto(cuerpo.opcion_id, 60);
  if (!enigmaId || !opcionId) return json({ error: "Falta la respuesta" }, { status: 400 });

  const evento = await eventoPorId(env, participante.eventoId);
  const r = await responderQuiz(env, participante, evento, { enigmaId, opcionId });
  if (r.error) return json({ error: r.error, codigo: r.codigo }, { status: r.status });
  return json(await estadoDelQuiz(env, participante, evento), { headers: { "Cache-Control": "no-store" } });
}
