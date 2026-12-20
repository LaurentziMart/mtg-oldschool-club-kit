import { json } from "../../_lib/auth.js";
import { eventoPorId } from "../../_lib/evento/db.js";
import { exigirParticipante } from "../../_lib/evento/sesion.js";

// GET /api/evento/yo -> resumen personal del jugador
//
// Es la fuente de la pantalla de inicio. Devuelve el estado completo en cada
// llamada, sin depender de haber recibido eventos intermedios: si el movil
// pierde cobertura y vuelve, una sola lectura lo deja al dia.

export async function onRequestGet({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }

  const evento = await eventoPorId(env, participante.eventoId);

  const intento = await env.DB.prepare(
    `SELECT id, estado, aciertos, total, terminado_en FROM evt_intentos
      WHERE participante_id = ? AND estado IN ('en_curso','terminado')
      ORDER BY iniciado_en DESC LIMIT 1`
  )
    .bind(participante.id)
    .first();

  const personaje = await env.DB.prepare(
    `SELECT pj.nombre, pj.carta_nombre, pj.artista, n.nombre AS nivel, pp.aciertos
       FROM evt_participante_personaje pp
       JOIN evt_personajes pj ON pj.id = pp.personaje_id
       JOIN evt_niveles n ON n.id = pj.nivel_id
      WHERE pp.participante_id = ?`
  )
    .bind(participante.id)
    .first();

  return json({
    participante: {
      id: participante.id,
      nombre: participante.nombre,
      alias: participante.alias,
      estado: participante.estado,
    },
    evento: evento
      ? { id: evento.id, nombre: evento.nombre, estado: evento.estado, zona_horaria: evento.zona_horaria }
      : null,
    quiz: {
      // El quiz se hace una sola vez: si ya esta terminado, no se puede repetir.
      disponible: !intento,
      en_curso: Boolean(intento && intento.estado === "en_curso"),
      terminado: Boolean(intento && intento.estado === "terminado"),
      aciertos: intento && intento.estado === "terminado" ? intento.aciertos : null,
      total: intento ? intento.total : 10,
    },
    personaje: personaje || null,
    // Hora del servidor: el movil la usa para calcular su desfase y pintar el
    // contador de ronda localmente, pero la autoridad siempre es el servidor.
    servidor_ahora: new Date().toISOString(),
  });
}
