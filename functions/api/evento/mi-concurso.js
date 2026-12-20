import { json } from "../../_lib/auth.js";
import { leerJson } from "../../_lib/evento/db.js";
import { exigirParticipante, comprobarCsrfSiCookie } from "../../_lib/evento/sesion.js";
import { concursoParaJugador, apuntarAlConcurso, retirarDelConcurso, guardarFotoConcurso } from "../../_lib/evento/concurso.js";

// GET  /api/evento/mi-concurso                         -> mi participacion en el concurso de mazo original
// POST /api/evento/mi-concurso  { accion: "apuntarme", nombre_mazo } -> apuntarse o renombrar el mazo
// POST /api/evento/mi-concurso  { accion: "retirarme" }              -> salir (borra sus fotos)
// POST /api/evento/mi-concurso  (image/jpeg)                         -> subir una foto del mazo
//
// Las fotos del concurso solo las ve la organizacion. Todo se cierra en la
// fecha limite que fija la mesa de control.

export async function onRequestGet({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  return json({ concurso: await concursoParaJugador(env, participante) });
}

export async function onRequestPost({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  const csrf = comprobarCsrfSiCookie(request, participante);
  if (!csrf.valido) return json({ error: csrf.error, codigo: "csrf" }, { status: 403 });

  const tipo = (request.headers.get("Content-Type") || "").split(";")[0].trim();
  let r;
  if (tipo === "image/jpeg") {
    r = await guardarFotoConcurso(env, participante, new Uint8Array(await request.arrayBuffer()));
  } else {
    const cuerpo = await leerJson(request);
    if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });
    if (cuerpo.accion === "apuntarme") r = await apuntarAlConcurso(env, participante, cuerpo.nombre_mazo);
    else if (cuerpo.accion === "retirarme") r = await retirarDelConcurso(env, participante);
    else return json({ error: "Accion desconocida" }, { status: 400 });
  }
  if (!r.ok) return json({ error: r.error }, { status: r.status });
  return json({ ...r, concurso: await concursoParaJugador(env, participante) });
}
