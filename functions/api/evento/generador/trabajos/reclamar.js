import { json } from "../../../../_lib/auth.js";
import { leerJson, texto } from "../../../../_lib/evento/db.js";
import { eventosDelGenerador } from "../../../../_lib/retratos/generador.js";
import { reclamarRetrato } from "../../../../_lib/retratos/retratos-db.js";

// POST /api/evento/generador/trabajos/reclamar  { agente_id }
//   -> { trabajo: { id, evento, retrato: { prompt, semilla, arte_url, foto_url, ... } } }
//   -> { trabajo: null }  si no hay nada que pintar
//
// Uno cada vez, de cualquiera de los eventos del generador, por prioridad y
// orden de llegada. Mientras lo tiene, el generador renueva el plazo con
// /trabajos/:id/latido; si se apaga a mitad, el trabajo vuelve a la cola.

export async function onRequestPost({ request, env }) {
  let eventos;
  try {
    eventos = await eventosDelGenerador(request, env);
  } catch (resp) {
    return resp;
  }
  const cuerpo = (await leerJson(request)) || {};
  const agenteId = texto(cuerpo.agente_id, 80).replace(/[^A-Za-z0-9_.:-]/g, "") || "generador";
  const trabajo = await reclamarRetrato(env, eventos, agenteId);
  return json({ trabajo }, { headers: { "Cache-Control": "no-store" } });
}
