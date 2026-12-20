import { json } from "../../../_lib/auth.js";
import { ahora, leerJson, texto, ajustes, registrar } from "../../../_lib/evento/db.js";
import { exigirAgente } from "../../../_lib/evento/agente.js";
import { programarAvisosDeTiempo, hayAvisosDeTiempoPendientes } from "../../../_lib/evento/avisos-tiempo-db.js";

// POST /api/evento/agente/latido
//   { whatsapp: "listo"|"sin_pestana"|"sin_grupo"|"error", grupo, modo, version, detalle }
//
// La extension informa cada poco de su estado. El panel lo muestra para que el
// organizador sepa, de un vistazo, si los mensajes van a salir o no.
// Devuelve la configuracion que la extension debe respetar.

const ESTADOS = {
  listo: "conectado",
  sin_pestana: "degradado",
  sin_grupo: "degradado",
  pausada: "degradado",
  error: "caido",
};

export async function onRequestPost({ request, env, waitUntil }) {
  let evento;
  try {
    evento = await exigirAgente(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = (await leerJson(request)) || {};
  const estadoExtension = texto(cuerpo.whatsapp, 20);
  const estado = ESTADOS[estadoExtension] || "desconocido";

  // Detalle legible para el panel. Nunca contiene texto de mensajes.
  const detalle = JSON.stringify({
    whatsapp: estadoExtension || null,
    grupo: texto(cuerpo.grupo, 120) || null,
    modo: texto(cuerpo.modo, 20) || null,
    version: texto(cuerpo.version, 20) || null,
    detalle: texto(cuerpo.detalle, 300) || null,
  });

  await env.DB.prepare(
    `UPDATE evt_integraciones SET estado = ?, detalle = ?, visto_en = ?, actualizado_en = ?
      WHERE evento_id = ? AND nombre = 'whatsapp'`
  )
    .bind(estado, detalle, ahora(), ahora(), evento.id)
    .run();

  if (estado === "caido") registrar("warn", "whatsapp_extension_error", { evento: evento.id });

  const config = await ajustes(env, evento.id);

  // Los avisos de tiempo de ronda se programan aqui: la extension late cada 30
  // segundos mientras esta abierta, asi que no hace falta ningun cron.
  await programarAvisosDeTiempo(env, evento, config, waitUntil);
  const urgente = await hayAvisosDeTiempoPendientes(env, evento.id);

  const pendientes = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM evt_outbox WHERE evento_id = ? AND estado IN ('pendiente','reclamado')`
  )
    .bind(evento.id)
    .first();

  // Con una ronda en marcha la extension late cada pocos segundos, para que los
  // avisos de tiempo salgan en su minuto; sin ella, cada 30 s.
  const ronda = await env.DB.prepare(
    `SELECT 1 AS si FROM evt_rondas r JOIN evt_torneos t ON t.id = r.torneo_id
      WHERE t.evento_id = ? AND r.estado = 'en_curso' AND r.iniciada_en IS NOT NULL AND r.pausada_en IS NULL
      LIMIT 1`
  )
    .bind(evento.id)
    .first();

  return json({
    ok: true,
    evento: { id: evento.id, nombre: evento.nombre },
    config: {
      activo: config.whatsapp_activo === true,
      silencioso: config.whatsapp_silencioso === true,
      // Pausa entre mensajes que manda el servidor. La extension usa la mayor
      // entre esta y la suya propia.
      pausa_segundos: Math.max(3, Number(config.whatsapp_pausa_segundos) || 5),
      max_por_hora: Math.max(1, Math.min(120, Number(config.whatsapp_max_por_hora) || 60)),
      // Hay un aviso de tiempo esperando: no puede aguardar la pausa normal,
      // anunciaria un tiempo que ya no es verdad.
      urgente,
      ronda_en_marcha: Boolean(ronda),
    },
    pendientes: pendientes ? pendientes.n : 0,
  });
}
