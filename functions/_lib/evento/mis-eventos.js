// Los eventos de un mismo jugador con un solo enlace.
//
// Cada evento tiene sus propios participantes y cada participante su enlace
// (token). Quien juega el viernes y el sabado tendria dos enlaces; para no
// tener que mandar otro, desde el enlace de un evento el jugador ve tambien
// los demas en los que esta inscrito.
//
// "El mismo jugador" = el mismo email o el mismo telefono en
// evt_participantes_contacto. El telefono que alguien pone desde el listado
// publico no cuenta (cualquiera puede escribir ahi el numero de otro y se
// colaria en su pagina de los demas eventos) hasta que la organizacion lo
// corrige o lo vuelve a guardar en el panel: es la misma marca "lo puso el
// jugador" que ve la mesa de control.
//
// El movil elige el evento con la cabecera X-Participante (el id del
// participante en ese evento); sesion.js la comprueba aqui en cada peticion.

import { eventoPorId } from "./db.js";
import { torneoDe, clasificacionCacheada, guardadoUnosSegundos } from "./torneo-db.js";
import { etiquetaDeRonda } from "./outbox.js";

export const CABECERA_PARTICIPANTE = "X-Participante";

const EN_JUEGO = ["en_curso", "top_cut"];
const TERMINADO = ["finalizado", "archivado"];

// Los participantes de la misma persona (incluido el propio), con su evento.
// Los eventos archivados no salen, salvo el del propio enlace.
// Un telefono puesto desde el listado publico (y no confirmado despues).
function telefonoDelListado(c) {
  return `EXISTS (SELECT 1 FROM evt_auditoria a
                   WHERE a.entidad = 'participante' AND a.entidad_id = ${c}.participante_id
                     AND a.accion = 'telefono_desde_listado'
                     AND json_extract(a.detalle_json, '$.telefono') = ${c}.telefono)`;
}

/**
 * Condicion SQL "c1 y c2 son la misma persona", con c1 y c2 alias de
 * evt_participantes_contacto. La usan el menu y las notificaciones.
 */
export function sqlMismaPersona(c1, c2) {
  return `((${c1}.email IS NOT NULL AND trim(${c1}.email) <> '' AND lower(trim(${c2}.email)) = lower(trim(${c1}.email)))
        OR (${c1}.telefono IS NOT NULL AND ${c1}.telefono <> '' AND ${c2}.telefono = ${c1}.telefono
            AND NOT ${telefonoDelListado(c1)} AND NOT ${telefonoDelListado(c2)}))`;
}

const SQL_EVENTOS = `
  SELECT p.id AS participante_id, p.nombre AS participante_nombre, p.alias, p.estado AS participante_estado,
         e.id AS evento_id, e.nombre, e.fecha, e.estado
    FROM evt_participantes p
    JOIN evt_eventos e ON e.id = p.evento_id
   WHERE p.estado <> 'excluido'
     AND (p.id = ? OR (e.estado <> 'archivado' AND p.id IN (
           SELECT c2.participante_id
             FROM evt_participantes_contacto c1
             JOIN evt_participantes_contacto c2 ON ${sqlMismaPersona("c1", "c2")}
            WHERE c1.participante_id = ?)))
   ORDER BY e.fecha DESC, e.creado_en DESC`;

/** Eventos del jugador, del mas reciente al mas antiguo. */
export async function eventosDeLaPersona(env, participanteId) {
  const { results } = await env.DB.prepare(SQL_EVENTOS).bind(participanteId, participanteId).all();
  return results || [];
}

/**
 * El participante `objetivoId` si es la misma persona que `baseId` (o el
 * mismo), con el formato de sesion.js. null si no lo es.
 */
export async function participanteHermano(env, baseId, objetivoId) {
  if (!objetivoId || typeof objetivoId !== "string" || objetivoId.length > 64) return null;
  const fila = (await eventosDeLaPersona(env, baseId)).find((f) => f.participante_id === objetivoId);
  if (!fila) return null;
  return {
    id: fila.participante_id,
    eventoId: fila.evento_id,
    nombre: fila.participante_nombre,
    alias: fila.alias,
    estado: fila.participante_estado,
  };
}

/**
 * Lista para el menu del movil y el evento que conviene ensenar si el jugador
 * no ha elegido: el que se esta jugando ahora; si no, el de su enlace.
 */
export async function menuDeEventos(env, base) {
  const filas = await eventosDeLaPersona(env, base.id);
  const eventos = filas.map((f) => ({
    participante_id: f.participante_id,
    evento_id: f.evento_id,
    nombre: f.nombre,
    fecha: f.fecha,
    estado: f.estado,
    propio: f.participante_id === base.id,
  }));
  const enJuego = eventos.find((e) => EN_JUEGO.includes(e.estado));
  return { eventos, sugerido: (enJuego || eventos.find((e) => e.propio) || eventos[0] || {}).participante_id || base.id };
}

// Todas las rondas publicadas del torneo con sus mesas y resultados vigentes.
async function filasDelHistorial(env, torneoId) {
  const { results } = await env.DB.prepare(
    `SELECT r.id AS ronda_id, r.numero, r.fase, r.estado AS ronda_estado,
            e.id, e.mesa, e.es_bye, e.jugador_a_id, e.jugador_b_id,
            pa.nombre AS nombre_a, pa.alias AS alias_a, pb.nombre AS nombre_b, pb.alias AS alias_b,
            res.juegos_a, res.juegos_b, res.juegos_empatados, res.estado AS resultado_estado
       FROM evt_rondas r
       JOIN evt_emparejamientos e ON e.ronda_id = r.id AND e.anulado = 0
       JOIN evt_participantes pa ON pa.id = e.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = e.jugador_b_id
       LEFT JOIN evt_resultados res ON res.emparejamiento_id = e.id AND res.vigente = 1
      WHERE r.torneo_id = ? AND r.estado NOT IN ('propuesta','anulada')
      ORDER BY r.numero ASC, e.es_bye ASC, e.mesa ASC`
  )
    .bind(torneoId)
    .all();
  return results || [];
}

/**
 * Rondas, mesas y resultados del evento del participante, y la clasificacion
 * del suizo. Mientras se juega y el organizador oculta la clasificacion, de
 * las demas mesas solo se ven los emparejamientos: con sus resultados se
 * podria reconstruir la tabla.
 */
export async function historialDelEvento(env, participante) {
  const evento = await eventoPorId(env, participante.eventoId);
  const torneo = evento ? await torneoDe(env, evento.id) : null;
  const base = {
    evento: evento ? { id: evento.id, nombre: evento.nombre, estado: evento.estado, fecha: evento.fecha } : null,
    rondas: [],
    mis_partidas: [],
    clasificacion: null,
  };
  if (!evento || !torneo) return base;

  const terminado = TERMINADO.includes(evento.estado);
  const resultadosVisibles = terminado || torneo.clasificacion_visible === 1;

  // Las mismas filas para todos los jugadores: se guardan unos segundos (torneo-db.js).
  const results = await guardadoUnosSegundos("historial", torneo.id, () => filasDelHistorial(env, torneo.id));

  const rondas = new Map();
  for (const f of results) {
    if (!rondas.has(f.ronda_id)) {
      rondas.set(f.ronda_id, {
        numero: f.numero,
        fase: f.fase,
        titulo: etiquetaDeRonda(f.numero, f.fase),
        estado: f.ronda_estado,
        mesas: [],
      });
    }
    const ronda = rondas.get(f.ronda_id);
    const soyA = f.jugador_a_id === participante.id;
    const soyB = f.jugador_b_id === participante.id;
    const resultado =
      f.resultado_estado && (resultadosVisibles || soyA || soyB)
        ? { juegos_a: f.juegos_a, juegos_b: f.juegos_b, empatados: f.juegos_empatados || 0, estado: f.resultado_estado }
        : null;
    ronda.mesas.push({
      mesa: f.mesa,
      bye: Boolean(f.es_bye),
      a: f.alias_a || f.nombre_a,
      b: f.jugador_b_id ? f.alias_b || f.nombre_b : null,
      soy_yo: soyA || soyB,
      resultado,
    });

    if (soyA || soyB) {
      const confirmado = resultado && resultado.estado === "confirmado";
      const mios = confirmado ? (soyA ? f.juegos_a : f.juegos_b) : null;
      const suyos = confirmado ? (soyA ? f.juegos_b : f.juegos_a) : null;
      base.mis_partidas.push({
        ronda: f.numero,
        fase: f.fase,
        titulo: etiquetaDeRonda(f.numero, f.fase),
        mesa: f.mesa,
        bye: Boolean(f.es_bye),
        rival: f.es_bye ? null : soyA ? f.alias_b || f.nombre_b : f.alias_a || f.nombre_a,
        mis_juegos: mios,
        juegos_rival: suyos,
        empatados: confirmado ? f.juegos_empatados || 0 : null,
        // victoria | derrota | empate | bye | pendiente | en_disputa | anulado
        desenlace: f.es_bye
          ? "bye"
          : !resultado
            ? "pendiente"
            : resultado.estado !== "confirmado"
              ? resultado.estado
              : mios > suyos
                ? "victoria"
                : mios < suyos
                  ? "derrota"
                  : "empate",
      });
    }
  }
  base.rondas = [...rondas.values()];

  if (resultadosVisibles) {
    const filas = await clasificacionCacheada(env, evento, torneo);
    base.clasificacion = filas.map((f) => ({
      posicion: f.posicion,
      nombre: f.alias || f.nombre,
      puntos: f.puntos,
      victorias: f.victorias,
      empates: f.empates,
      derrotas: f.derrotas,
      byes: f.byes,
      omwp: Math.round(f.omwp * 1000) / 10,
      retirado: f.retirado,
      soy_yo: f.id === participante.id,
    }));
  }
  base.terminado = terminado;
  return base;
}
