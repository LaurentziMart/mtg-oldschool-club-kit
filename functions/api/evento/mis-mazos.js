import { json } from "../../_lib/auth.js";
import { eventoPorId } from "../../_lib/evento/db.js";
import { exigirParticipante, comprobarCsrfSiCookie } from "../../_lib/evento/sesion.js";
import { fotosMazoDe, guardarFotoMazo, MAX_FOTOS_MAZO } from "../../_lib/evento/mazos.js";

// GET  /api/evento/mis-mazos                                 -> mis fotos del mazo (sin bytes)
// POST /api/evento/mis-mazos?consiento=1&pie=...  (image/jpeg) -> subir una foto del mazo
//
// Las fotos del mazo pasan a la galeria de la web del club cuando termina el
// evento, con el nombre (o alias) del jugador en el pie: subir una exige
// aceptarlo en ese momento. Solo las suyas: el participante sale de su token.

export async function onRequestGet({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }
  return json({ fotos: await fotosMazoDe(env, participante.id), maximo: MAX_FOTOS_MAZO });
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

  const url = new URL(request.url);
  if (url.searchParams.get("consiento") !== "1") {
    return json({ error: "Para subir la foto tienes que aceptar que se publique en la galería de la web" }, { status: 400 });
  }
  const tipoDeclarado = (request.headers.get("Content-Type") || "").split(";")[0].trim();
  if (tipoDeclarado !== "image/jpeg") return json({ error: "Envia la foto como image/jpeg" }, { status: 415 });

  const evento = await eventoPorId(env, participante.eventoId);
  const bytes = new Uint8Array(await request.arrayBuffer());
  const guardada = await guardarFotoMazo(env, participante, evento, bytes, url.searchParams.get("pie"));
  if (!guardada.ok) return json({ error: guardada.error }, { status: guardada.status });
  return json({ ok: true, id: guardada.id }, { status: 201 });
}
