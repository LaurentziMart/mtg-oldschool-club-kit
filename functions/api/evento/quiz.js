import { json } from "../../_lib/auth.js";
import { eventoPorId } from "../../_lib/evento/db.js";
import { exigirParticipante } from "../../_lib/evento/sesion.js";
import { estadoDelQuiz } from "../../_lib/quiz/quiz-db.js";

// GET /api/evento/quiz -> estado del quiz del jugador
//
//   disponible | cerrado            -> todavia no lo ha empezado
//   en_curso   (+ enigma siguiente) -> sin decir cual es la correcta
//   terminado  (+ resumen)          -> aciertos, tiempo, nivel y personaje

export async function onRequestGet({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  const evento = await eventoPorId(env, participante.eventoId);
  return json(await estadoDelQuiz(env, participante, evento), { headers: { "Cache-Control": "no-store" } });
}
