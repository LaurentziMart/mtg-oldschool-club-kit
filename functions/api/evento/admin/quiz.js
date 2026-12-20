import { requireAuth, json } from "../../../_lib/auth.js";
import { leerJson, texto, guardarAjuste, eventoDeTrabajo, idDePeticion, auditar } from "../../../_lib/evento/db.js";
import { resumenParaAdmin, reabrirQuiz } from "../../../_lib/quiz/quiz-db.js";
import { generarQuiz } from "../../../_lib/quiz/enigmas.js";

// GET  /api/evento/admin/quiz[?muestra=1] -> quien lo ha hecho, con aciertos,
//                                           tiempo y personaje; y, si se pide,
//                                           10 enigmas de ejemplo con solucion
// POST /api/evento/admin/quiz  { accion: "ajustes", abierto }
//                              { accion: "reabrir", participante_id }

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ evento: null });

  const datos = await resumenParaAdmin(env, evento);
  if (new URL(request.url).searchParams.has("muestra")) {
    // Nunca se guarda: sirve para ver que tipo de enigmas salen.
    datos.muestra = generarQuiz(crypto.randomUUID());
  }
  return json({ evento: { id: evento.id, nombre: evento.nombre, estado: evento.estado }, ...datos });
}

export async function onRequestPost({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });
  const evento = await eventoDeTrabajo(env, idDePeticion(request, cuerpo));
  if (!evento) return json({ error: "No hay evento" }, { status: 409 });
  const accion = texto(cuerpo.accion, 20);

  if (accion === "ajustes") {
    if (typeof cuerpo.abierto !== "boolean") return json({ error: "Indica si el quiz está abierto" }, { status: 400 });
    await guardarAjuste(env, evento.id, "quiz_activo", cuerpo.abierto);
    await auditar(env, { eventoId: evento.id, actor: "admin", accion: "quiz_ajustes", detalle: { abierto: cuerpo.abierto } });
    return json({ ok: true, abierto: cuerpo.abierto });
  }

  if (accion === "reabrir") {
    const participanteId = texto(cuerpo.participante_id, 60);
    if (!participanteId) return json({ error: "Falta el jugador" }, { status: 400 });
    const r = await reabrirQuiz(env, evento, participanteId);
    if (r.error) return json({ error: r.error, codigo: r.codigo }, { status: r.status });
    return json({ ok: true });
  }

  return json({ error: "Accion no valida" }, { status: 400 });
}
