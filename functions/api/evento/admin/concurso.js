import { requireAuth, json } from "../../../_lib/auth.js";
import { leerJson, texto, eventoDeTrabajo, idDePeticion } from "../../../_lib/evento/db.js";
import { resumenConcursoAdmin, configurarConcurso, votarMazo, quitarVoto } from "../../../_lib/evento/concurso.js";

// GET  /api/evento/admin/concurso -> mazos del concurso con sus fotos y votos
// POST /api/evento/admin/concurso
//   { accion: "configurar", activo, limite }        -> activarlo y fijar la fecha limite (ISO)
//   { accion: "votar", votante, participante_id }   -> voto de un organizador (cambia el anterior)
//   { accion: "quitar_voto", votante }

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ evento: null, mazos: [] });
  return json(await resumenConcursoAdmin(env, evento));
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

  let r;
  if (cuerpo.accion === "configurar") {
    r = await configurarConcurso(env, evento, { activo: cuerpo.activo === true, limite: texto(cuerpo.limite, 40) });
  } else if (cuerpo.accion === "votar") {
    r = await votarMazo(env, evento, cuerpo.votante, texto(cuerpo.participante_id, 64));
  } else if (cuerpo.accion === "quitar_voto") {
    r = await quitarVoto(env, evento, cuerpo.votante);
  } else {
    return json({ error: "Accion desconocida" }, { status: 400 });
  }
  if (!r.ok) return json({ error: r.error }, { status: r.status });
  return json({ ok: true, ...(await resumenConcursoAdmin(env, evento)) });
}
