import { json } from "../../_lib/auth.js";
import { eventoPorId, eventoActivo } from "../../_lib/evento/db.js";
import { participanteDeSesion } from "../../_lib/evento/sesion.js";
import { getSession } from "../../_lib/auth.js";
import { torneoDe, clasificacionCacheada } from "../../_lib/evento/torneo-db.js";

// GET /api/evento/clasificacion
//
// El organizador decide si la clasificacion provisional es visible para los
// jugadores. Si no lo es, cada jugador ve unicamente su propia fila, que
// siempre puede consultar.
//
// Los porcentajes se calculan con precision completa y solo se redondean al
// presentarlos, para que un desempate no dependa del redondeo.

export async function onRequestGet({ request, env }) {
  const participante = await participanteDeSesion(request, env);
  const esAdmin = Boolean(await getSession(request, env));

  if (!participante && !esAdmin) {
    return json({ error: "Necesitas iniciar sesion", codigo: "sesion_invalida" }, { status: 401 });
  }

  const evento = participante ? await eventoPorId(env, participante.eventoId) : await eventoActivo(env);
  if (!evento) return json({ clasificacion: [], mensaje: "No hay evento activo." });

  const torneo = await torneoDe(env, evento.id);
  if (!torneo) return json({ clasificacion: [], mensaje: "El torneo no esta configurado." });

  // Guardada unos segundos y borrada con cada resultado (torneo-db.js).
  const filas = await clasificacionCacheada(env, evento, torneo);
  const visible = torneo.clasificacion_visible === 1 || esAdmin;

  const publicas = filas.map((f) => ({
    posicion: f.posicion,
    id: f.id,
    nombre: f.nombre,
    alias: f.alias,
    retirado: f.retirado,
    puntos: f.puntos,
    partidas: f.partidasJugadas,
    victorias: f.victorias,
    empates: f.empates,
    derrotas: f.derrotas,
    byes: f.byes,
    omwp: redondear(f.omwp),
    gwp: redondear(f.gwp),
    ogwp: redondear(f.ogwp),
    empate_tecnico: f.empateTecnico,
  }));

  const rondasCerradas = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM evt_rondas WHERE torneo_id = ? AND estado = 'cerrada'`
  )
    .bind(torneo.id)
    .first();

  if (!visible) {
    const mia = publicas.find((f) => f.id === participante.id) || null;
    return json({
      visible: false,
      mensaje: "El organizador ha ocultado la clasificacion provisional.",
      mi_posicion: mia,
      rondas_cerradas: rondasCerradas?.n || 0,
    });
  }

  return json({
    visible: true,
    clasificacion: publicas,
    mi_posicion: participante ? publicas.find((f) => f.id === participante.id) || null : null,
    rondas_cerradas: rondasCerradas?.n || 0,
    rondas_suizas: torneo.rondas_suizas,
  });
}

// Cuatro decimales: suficiente para mostrar y para justificar un desempate.
function redondear(valor) {
  return Math.round(valor * 10000) / 10000;
}
