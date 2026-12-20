import { requireAuth, json } from "../../../_lib/auth.js";
import { leerJson, texto, eventoDeTrabajo, idDePeticion } from "../../../_lib/evento/db.js";
import { resumenMazosAdmin, ocultarFotoMazo, publicarMazosEnGaleria } from "../../../_lib/evento/mazos.js";

// GET  /api/evento/admin/mazos -> fotos de los mazos del evento, cuentas y galeria
// POST /api/evento/admin/mazos
//   { accion: "ocultar", id }   -> no pasara a la galeria
//   { accion: "mostrar", id }   -> vuelve a estar pendiente
//   { accion: "publicar" }      -> pasa un lote de pendientes a la galeria de la web
//                                 (solo con el evento terminado; repetir mientras queden)

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ evento: null, fotos: [] });
  return json(await resumenMazosAdmin(env, evento));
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
  if (cuerpo.accion === "ocultar" || cuerpo.accion === "mostrar") {
    r = await ocultarFotoMazo(env, evento, texto(cuerpo.id, 64), cuerpo.accion === "ocultar");
  } else if (cuerpo.accion === "publicar") {
    r = await publicarMazosEnGaleria(env, evento);
  } else {
    return json({ error: "Accion desconocida" }, { status: 400 });
  }
  if (!r.ok) return json({ error: r.error }, { status: r.status });
  return json(r);
}
