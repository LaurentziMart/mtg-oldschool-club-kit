import { json } from "../../../_lib/auth.js";
import { ahora, leerJson, texto, registrar } from "../../../_lib/evento/db.js";
import { eventosDelGenerador } from "../../../_lib/retratos/generador.js";
import { barrerTrabajosCaducados, pendientesDeRetrato } from "../../../_lib/retratos/retratos-db.js";

// POST /api/evento/generador/latido
//   { comfyui: "listo"|"sin_modelos"|"caido"|"simulado", version, faltan: [...], detalle }
//
// El generador de retratos del portatil informa de su estado cada poco. La mesa
// de control lo ensena para saber si los retratos van a salir. Devuelve si hay
// que pintar y cuantos esperan.
//
// Con el codigo global el generador atiende a varios eventos a la vez, asi que
// aqui todo va en consultas globales (una por cosa, no una por evento): el plan
// gratuito de Cloudflare da 10 ms de CPU por peticion y el latido es frecuente.

const ESTADOS = { listo: "conectado", simulado: "conectado", sin_modelos: "degradado", caido: "caido" };

export async function onRequestPost({ request, env }) {
  let eventos;
  try {
    eventos = await eventosDelGenerador(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = (await leerJson(request)) || {};
  const comfyui = texto(cuerpo.comfyui, 20);
  const faltan = Array.isArray(cuerpo.faltan) ? cuerpo.faltan.slice(0, 6).map((f) => texto(f, 120)) : [];
  // Nunca datos personales: estado, version y nombres de ficheros de modelos.
  const detalle = JSON.stringify({
    comfyui: comfyui || null,
    version: texto(cuerpo.version, 20) || null,
    faltan,
    detalle: texto(cuerpo.detalle, 300) || null,
  }).replace(/[^\x20-\x7E]/g, "?");

  const ids = eventos.map((e) => e.id);
  const momento = ahora();
  if (ids.length > 0) {
    const marcadores = ids.map(() => "?").join(",");
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE evt_integraciones
            SET estado = CASE WHEN nombre = 'agente' THEN 'conectado' ELSE ? END,
                detalle = ?, visto_en = ?, actualizado_en = ?
          WHERE nombre IN ('agente','comfyui') AND evento_id IN (${marcadores})`
      ).bind(ESTADOS[comfyui] || "desconocido", detalle, momento, momento, ...ids),
      env.DB.prepare(`UPDATE evt_generador_global SET visto_en = ? WHERE id = 'global'`).bind(momento),
    ]);
    await barrerTrabajosCaducados(env, ids);
  }
  if (comfyui === "caido") registrar("warn", "generador_sin_comfyui", { eventos: ids.length });

  const { pendientes, activos } = await pendientesDeRetrato(env, ids);
  return json({
    ok: true,
    evento: eventos.length === 1 ? { id: eventos[0].id, nombre: eventos[0].nombre } : { id: null, nombre: `${eventos.length} eventos` },
    eventos: eventos.map((e) => ({ id: e.id, nombre: e.nombre, estado: e.estado })),
    config: { activos },
    pendientes,
  });
}
