import { json } from "../../../_lib/auth.js";
import { eventoPorId } from "../../../_lib/evento/db.js";
import { exigirParticipante, comprobarCsrfSiCookie } from "../../../_lib/evento/sesion.js";
import { empezarQuiz, estadoDelQuiz } from "../../../_lib/quiz/quiz-db.js";

// POST /api/evento/quiz/empezar
//
// Genera y guarda los 10 enigmas del jugador. Si ya lo habia empezado (o
// terminado), no crea otro: devuelve el que tiene.

export async function onRequestPost({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  const csrf = comprobarCsrfSiCookie(request, participante);
  if (!csrf.valido) return json({ error: csrf.error, codigo: "csrf" }, { status: 403 });

  const evento = await eventoPorId(env, participante.eventoId);
  const r = await empezarQuiz(env, participante, evento);
  if (r.error) return json({ error: r.error, codigo: r.codigo }, { status: r.status });
  return json(await estadoDelQuiz(env, participante, evento), { headers: { "Cache-Control": "no-store" } });
}
