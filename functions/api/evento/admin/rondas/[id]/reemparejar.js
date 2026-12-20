import { requireAuth, json } from "../../../../../_lib/auth.js";
import { nuevoId, ahora, leerJson, texto, eventoPorId, auditar, registrar } from "../../../../../_lib/evento/db.js";
import { torneoDe, proponerRonda, olvidarClasificacion } from "../../../../../_lib/evento/torneo-db.js";
import { partidasDelCuadro, siguienteFaseDelCorte } from "../../../../../_lib/evento/cuadro-db.js";

// POST /api/evento/admin/rondas/:id/reemparejar  { motivo, forzar? }
//
// Vuelve a emparejar una ronda YA PUBLICADA. Es la salida cuando se corrige un
// resultado anterior y el organizador decide que los emparejamientos actuales
// ya no son justos.
//
// No es la opcion por defecto: en un torneo real, lo habitual es mantener los
// emparejamientos publicados y corregir solo la clasificacion. Si ya hay
// resultados confirmados exige confirmacion explicita, porque esos resultados
// dejaran de contar. El motivo es opcional.
//
// En una fase del corte no hay azar: los cruces se rehacen desde el cuadro
// (clasificacion del suizo o ganadores de la fase anterior). Sirve cuando se
// corrige, por ejemplo, una semifinal con la final ya publicada.
//
// Los emparejamientos anteriores NO se borran: se marcan como anulados con su
// motivo, de modo que siempre se puede reconstruir que se publico primero.

export async function onRequestPost({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });

  const motivo = texto(cuerpo.motivo, 400) || null;

  const ronda = await env.DB.prepare(
    `SELECT r.*, t.evento_id FROM evt_rondas r JOIN evt_torneos t ON t.id = r.torneo_id WHERE r.id = ?`
  )
    .bind(params.id)
    .first();
  if (!ronda) return json({ error: "Ronda no encontrada" }, { status: 404 });

  // Se comprueba ANTES que el estado porque el mensaje es mas util: dice que
  // hacer ("vuelve a emparejar la ultima") en vez de limitarse a negarse.
  const posterior = await env.DB.prepare(
    `SELECT numero FROM evt_rondas WHERE torneo_id = ? AND numero > ? AND estado != 'anulada'
      ORDER BY numero ASC LIMIT 1`
  )
    .bind(ronda.torneo_id, ronda.numero)
    .first();
  if (posterior) {
    return json(
      {
        error: `Ya existe la ronda ${posterior.numero}, asi que la ${ronda.numero} es historia. Si de verdad hay que rehacerla, anula primero las rondas posteriores.`,
        codigo: "hay_ronda_posterior",
      },
      { status: 409 }
    );
  }

  if (!["propuesta", "publicada", "en_curso", "pausada", "esperando_resultados"].includes(ronda.estado)) {
    return json(
      {
        error: `Una ronda en estado "${ronda.estado}" no se puede volver a emparejar.`,
        codigo: "estado_no_valido",
      },
      { status: 409 }
    );
  }

  const { results: actuales } = await env.DB.prepare(
    `SELECT e.id, e.mesa, e.es_bye, e.jugador_a_id, e.jugador_b_id,
            (SELECT COUNT(*) FROM evt_resultados res
              WHERE res.emparejamiento_id = e.id AND res.vigente = 1 AND res.estado = 'confirmado') AS confirmados
       FROM evt_emparejamientos e WHERE e.ronda_id = ? AND e.anulado = 0`
  )
    .bind(params.id)
    .all();

  // Un bye se resuelve solo al publicar, asi que no cuenta como partida jugada.
  const conResultado = (actuales || []).filter((e) => e.confirmados > 0 && !e.es_bye);
  if (conResultado.length > 0 && cuerpo.forzar !== true) {
    return json(
      {
        error: `Esta ronda ya tiene ${conResultado.length} resultado(s) confirmado(s). Si vuelves a emparejar, dejaran de contar.`,
        codigo: "hay_resultados",
        mesas_con_resultado: conResultado.map((e) => e.mesa),
      },
      { status: 409 }
    );
  }

  const evento = await eventoPorId(env, ronda.evento_id);
  const torneo = await torneoDe(env, ronda.evento_id);

  let propuesta;
  let meta;
  if (ronda.fase !== "suizo") {
    const previas = await partidasDelCuadro(env, ronda.torneo_id, { antesDe: ronda.numero });
    const paso = await siguienteFaseDelCorte(env, evento, torneo, previas);
    if (paso.error) return json({ error: paso.error, codigo: paso.codigo, mesas: paso.mesas || [] }, { status: 409 });
    if (!paso.partidas || paso.fase !== ronda.fase) {
      return json({ error: "Con los resultados actuales el cuadro ya no lleva a esta fase. Revisa las rondas anteriores.", codigo: "cuadro_incoherente" }, { status: 409 });
    }
    const clave = (a, b) => [a, b].sort().join("|");
    const iguales = paso.partidas.length === (actuales || []).length
      && paso.partidas.every((p) => (actuales || []).some((e) => e.mesa === p.mesa && clave(e.jugador_a_id, e.jugador_b_id) === clave(p.jugadorA, p.jugadorB)));
    if (iguales) {
      return json({ error: "Los cruces ya coinciden con el cuadro: no hay nada que rehacer.", codigo: "cuadro_al_dia" }, { status: 409 });
    }
    propuesta = {
      avisos: paso.avisos,
      emparejamientos: paso.partidas.map((p) => ({
        mesa: p.mesa,
        jugadorA: p.jugadorA,
        jugadorB: p.jugadorB,
        bye: false,
        puntosA: paso.puntos[p.jugadorA] ?? 0,
        puntosB: paso.puntos[p.jugadorB] ?? 0,
        repeticiones: 0,
      })),
    };
    meta = { avisos: paso.avisos, corte: { plazas: paso.plazas, fase: paso.fase, semillas: paso.semillas }, reemparejada: true, motivo };
  } else {
    // Semilla distinta en cada re-emparejamiento: si no, el motor devolveria
    // exactamente los mismos cruces y la operacion no serviria de nada.
    //
    // El sufijo se deriva de cuantas mesas anuladas acumula ya la ronda, que es
    // un dato que vive en la propia base. Asi el resultado sigue siendo
    // reproducible a posteriori para auditarlo, sin anadir ninguna columna.
    const anuladas = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM evt_emparejamientos WHERE ronda_id = ? AND anulado = 1`
    )
      .bind(params.id)
      .first();
    const eventoConSemilla = { ...evento, semilla: `${evento.semilla}:re${anuladas?.n || 0}` };

    propuesta = await proponerRonda(env, eventoConSemilla, torneo, ronda.numero);
    meta = {
      avisos: propuesta.avisos,
      coste: propuesta.coste,
      algoritmo: propuesta.algoritmo,
      reemparejada: true,
      motivo,
    };
  }
  if (propuesta.emparejamientos.length === 0) {
    return json({ error: "No hay jugadores activos suficientes para emparejar" }, { status: 409 });
  }

  const momento = ahora();
  const sentencias = [
    // Los emparejamientos viejos se conservan, marcados como anulados.
    env.DB.prepare(
      `UPDATE evt_emparejamientos SET anulado = 1, motivo_anulacion = ? WHERE ronda_id = ? AND anulado = 0`
    ).bind(motivo, params.id),
    // Sus resultados dejan de ser vigentes: la mesa ya no existe.
    env.DB.prepare(
      `UPDATE evt_resultados SET vigente = 0
        WHERE emparejamiento_id IN (SELECT id FROM evt_emparejamientos WHERE ronda_id = ?)`
    ).bind(params.id),
    env.DB.prepare(
      `UPDATE evt_resultados_propuestos SET estado = 'sustituido', resuelto_en = ?
        WHERE emparejamiento_id IN (SELECT id FROM evt_emparejamientos WHERE ronda_id = ?)
          AND estado = 'pendiente'`
    ).bind(momento, params.id),
    // La ronda vuelve a estado publicada con el reloj a cero.
    env.DB.prepare(
      `UPDATE evt_rondas
          SET estado = 'publicada', iniciada_en = NULL, fin_previsto_en = NULL,
              pausada_en = NULL, pausa_acumulada_seg = 0, cerrada_en = NULL, propuesta_json = ?
        WHERE id = ?`
    ).bind(JSON.stringify(meta), params.id),
  ];

  for (const m of propuesta.emparejamientos) {
    m.id = nuevoId();
    sentencias.push(
      env.DB.prepare(
        `INSERT INTO evt_emparejamientos
           (id, ronda_id, mesa, jugador_a_id, jugador_b_id, es_bye, puntos_a, puntos_b, repeticiones)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(m.id, params.id, m.mesa, m.jugadorA, m.jugadorB, m.bye ? 1 : 0, m.puntosA, m.puntosB, m.repeticiones)
    );
    // El bye vuelve a resolverse de inmediato.
    if (m.bye) {
      sentencias.push(
        env.DB.prepare(
          `INSERT INTO evt_resultados
             (id, emparejamiento_id, version, juegos_a, juegos_b, juegos_empatados, origen, estado, vigente)
           VALUES (?, ?, 1, 2, 0, 0, 'bye', 'confirmado', 1)`
        ).bind(nuevoId(), m.id)
      );
    }
  }

  await env.DB.batch(sentencias);
  await olvidarClasificacion(ronda.torneo_id);

  await auditar(env, {
    eventoId: ronda.evento_id,
    actor: "admin",
    accion: "ronda_reemparejada",
    entidad: "ronda",
    entidadId: params.id,
    detalle: {
      numero: ronda.numero,
      motivo,
      mesas_anuladas: (actuales || []).length,
      resultados_descartados: conResultado.length,
      mesas_nuevas: propuesta.emparejamientos.length,
    },
  });
  registrar("warn", "ronda_reemparejada", {
    ronda: ronda.numero,
    descartados: conResultado.length,
    nuevas: propuesta.emparejamientos.length,
  });

  return json({
    ok: true,
    ronda_id: params.id,
    numero: ronda.numero,
    estado: "publicada",
    emparejamientos: propuesta.emparejamientos,
    avisos: propuesta.avisos,
    resultados_descartados: conResultado.length,
    texto: "Ronda vuelta a emparejar. El reloj se reinicio y hay que volver a iniciarlo.",
  });
}
