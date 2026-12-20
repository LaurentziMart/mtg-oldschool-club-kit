import { json } from "../../_lib/auth.js";
import { leerJson, texto } from "../../_lib/evento/db.js";
import { listadoPublico, telefonoDesdeListado } from "../../_lib/evento/listado.js";

// GET  /api/evento/listado?c=<codigo>                          -> inscritos (nombre) y si falta su telefono
// POST /api/evento/listado { c, participante_id, telefono }    -> un jugador deja su telefono
//
// Publico, pero solo con el codigo del enlace que comparte la mesa de control.
// Nunca devuelve telefonos, y solo se puede poner uno a quien no lo tiene.

export async function onRequestGet({ request, env }) {
  const codigo = new URL(request.url).searchParams.get("c") || "";
  const listado = await listadoPublico(env, codigo);
  if (!listado) return json({ error: "Este listado no existe o ya no se comparte" }, { status: 404 });
  return json(listado, { headers: { "Cache-Control": "no-store" } });
}

export async function onRequestPost({ request, env }) {
  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });
  const r = await telefonoDesdeListado(env, request, {
    codigo: texto(cuerpo.c, 40),
    participanteId: cuerpo.participante_id,
    telefono: texto(cuerpo.telefono, 30),
  });
  if (!r.ok) return json({ error: r.error }, { status: r.status });
  return json({ ok: true });
}
