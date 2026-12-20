import { requireAuth, json } from "../../../_lib/auth.js";
import { nuevoId, ahora, leerJson, eventoDeTrabajo, idDePeticion, auditar, registrar } from "../../../_lib/evento/db.js";
import { torneoDe, proponerRonda, mesasPendientes, cargarParticipantes } from "../../../_lib/evento/torneo-db.js";
import { partidasDelCuadro, siguienteFaseDelCorte, comprobarFinDelTorneo } from "../../../_lib/evento/cuadro-db.js";

// GET  /api/evento/admin/rondas  -> estado de todas las rondas
// POST /api/evento/admin/rondas  -> genera la PROPUESTA de la siguiente ronda
//
// Generar no es publicar. La propuesta se guarda para que sobreviva a una
// recarga del movil, pero los jugadores no la ven hasta que el organizador la
// publica desde /api/evento/admin/rondas/:id/publicar.
//
// Terminado el suizo, la siguiente "ronda" es la primera fase del corte
// (cuartos, semifinales o final, segun las plazas) y despues las demas. Cuando
// ya no queda nada por jugar, se da el torneo por terminado.

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ rondas: [] });
  const torneo = await torneoDe(env, evento.id);
  if (!torneo) return json({ rondas: [] });

  const { results } = await env.DB.prepare(
    `SELECT r.*,
            (SELECT COUNT(*) FROM evt_emparejamientos e WHERE e.ronda_id = r.id AND e.anulado = 0) AS mesas,
            (SELECT COUNT(*) FROM evt_emparejamientos e
               JOIN evt_resultados res ON res.emparejamiento_id = e.id AND res.vigente = 1 AND res.estado = 'confirmado'
              WHERE e.ronda_id = r.id AND e.anulado = 0) AS resueltas
       FROM evt_rondas r
      WHERE r.torneo_id = ?
      ORDER BY r.numero ASC`
  )
    .bind(torneo.id)
    .all();

  return json({
    torneo: {
      id: torneo.id,
      rondas_suizas: torneo.rondas_suizas,
      minutos_ronda: torneo.minutos_ronda,
      plazas_corte: torneo.plazas_corte,
      estado: torneo.estado,
    },
    rondas: (results || []).map((r) => ({ ...r, propuesta_json: undefined })),
  });
}

export async function onRequestPost({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = (await leerJson(request)) || {};
  const evento = await eventoDeTrabajo(env, idDePeticion(request, cuerpo));
  if (!evento) return json({ error: "No hay evento" }, { status: 409 });
  if (!["inscripcion", "en_curso", "top_cut"].includes(evento.estado)) {
    return json({ error: `El evento esta en estado "${evento.estado}" y no admite generar rondas` }, { status: 409 });
  }

  const torneo = await torneoDe(env, evento.id);
  if (!torneo) return json({ error: "El evento no tiene torneo" }, { status: 409 });

  // La ronda anterior (del suizo o del corte) debe estar resuelta antes de
  // generar la siguiente.
  const ultima = await env.DB.prepare(
    `SELECT * FROM evt_rondas WHERE torneo_id = ? ORDER BY numero DESC LIMIT 1`
  )
    .bind(torneo.id)
    .first();

  let numero = 1;
  // Si se rehace una propuesta, se borra en el mismo batch que crea la nueva:
  // si la nueva no puede generarse, la anterior sigue ahi.
  const borrarPropuesta = [];
  if (ultima) {
    if (ultima.estado === "propuesta") {
      // Ya hay una propuesta sin publicar: se regenera esa misma ronda.
      numero = ultima.numero;
      if (cuerpo.regenerar !== true) {
        return json(
          {
            error: `La ronda ${ultima.numero} ya tiene una propuesta sin publicar.`,
            codigo: "propuesta_existente",
            ronda_id: ultima.id,
          },
          { status: 409 }
        );
      }
      borrarPropuesta.push(
        env.DB.prepare(`DELETE FROM evt_emparejamientos WHERE ronda_id = ?`).bind(ultima.id),
        env.DB.prepare(`DELETE FROM evt_rondas WHERE id = ?`).bind(ultima.id)
      );
    } else {
      const pendientes = await mesasPendientes(env, ultima.id);
      if (pendientes.length > 0 && cuerpo.forzar !== true) {
        return json(
          {
            error: `La ronda ${ultima.numero} tiene ${pendientes.length} mesa(s) sin resultado confirmado.`,
            codigo: "resultados_pendientes",
            mesas: pendientes,
          },
          { status: 409 }
        );
      }
      numero = ultima.numero + 1;
    }
  }

  // Una vez empezado el corte, todo lo que sigue es corte aunque despues se
  // cambie el numero de rondas del suizo.
  const corteEmpezado = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM evt_rondas WHERE torneo_id = ? AND fase != 'suizo' AND numero < ?`
  )
    .bind(torneo.id, numero)
    .first();
  if ((corteEmpezado && corteEmpezado.n > 0) || numero > torneo.rondas_suizas) {
    return generarFaseDelCorte(env, { evento, torneo, numero, borrarPropuesta });
  }

  const propuesta = await proponerRonda(env, evento, torneo, numero);
  if (propuesta.emparejamientos.length === 0) {
    return json({ error: "No hay jugadores activos suficientes para emparejar" }, { status: 409 });
  }

  const rondaId = nuevoId();
  const sentencias = [
    ...borrarPropuesta,
    env.DB.prepare(
      `INSERT INTO evt_rondas (id, torneo_id, numero, fase, estado, minutos, propuesta_json)
       VALUES (?, ?, ?, 'suizo', 'propuesta', ?, ?)`
    ).bind(
      rondaId,
      torneo.id,
      numero,
      torneo.minutos_ronda,
      JSON.stringify({ avisos: propuesta.avisos, coste: propuesta.coste, algoritmo: propuesta.algoritmo })
    ),
  ];

  // El id de cada mesa se genera aqui y se devuelve al panel: lo necesita
  // para extender tiempo o corregir un resultado en esa mesa concreta.
  for (const m of propuesta.emparejamientos) {
    m.id = nuevoId();
    sentencias.push(
      env.DB.prepare(
        `INSERT INTO evt_emparejamientos
           (id, ronda_id, mesa, jugador_a_id, jugador_b_id, es_bye, puntos_a, puntos_b, repeticiones)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(m.id, rondaId, m.mesa, m.jugadorA, m.jugadorB, m.bye ? 1 : 0, m.puntosA, m.puntosB, m.repeticiones)
    );
  }

  await env.DB.batch(sentencias);

  await auditar(env, {
    eventoId: evento.id,
    actor: "admin",
    accion: "ronda_propuesta",
    entidad: "ronda",
    entidadId: rondaId,
    detalle: { numero, mesas: propuesta.emparejamientos.length, avisos: propuesta.avisos.length },
  });
  registrar("info", "ronda_propuesta", {
    evento: evento.id,
    ronda: numero,
    mesas: propuesta.emparejamientos.length,
    algoritmo: propuesta.algoritmo,
  });

  return json(
    {
      ok: true,
      ronda_id: rondaId,
      numero,
      fase: "suizo",
      estado: "propuesta",
      emparejamientos: propuesta.emparejamientos,
      avisos: propuesta.avisos,
      // Si hay rematch inevitable, el panel debe pedir confirmacion explicita.
      requiere_confirmacion: propuesta.requiereConfirmacion,
    },
    { status: 201 }
  );
}

// Propuesta de la siguiente fase del corte. Si ya no queda nada por jugar, se
// intenta cerrar el torneo (por si el cierre automatico no llego a hacerse).
async function generarFaseDelCorte(env, { evento, torneo, numero, borrarPropuesta }) {
  const previas = await partidasDelCuadro(env, torneo.id, { antesDe: numero });
  const paso = await siguienteFaseDelCorte(env, evento, torneo, previas);

  if (paso.error) {
    return json({ error: paso.error, codigo: paso.codigo, mesas: paso.mesas || [] }, { status: 409 });
  }

  if (paso.completo || paso.sinCorte) {
    const fin = await comprobarFinDelTorneo(env, evento.id, "admin");
    if (fin.finalizado) {
      return json({ ok: true, finalizado: true, whatsapp: fin.whatsapp, texto: "Torneo terminado. La clasificación final ya está publicada." });
    }
    return json(
      {
        error: paso.sinCorte
          ? `El suizo tiene ${torneo.rondas_suizas} rondas y ya se jugaron todas. Cierra la última ronda para terminar el torneo.`
          : "La final ya tiene ganador. Cierra la ronda para terminar el torneo.",
        codigo: "torneo_completo",
      },
      { status: 409 }
    );
  }

  const participantes = await cargarParticipantes(env, evento.id);
  const porId = new Map(participantes.map((p) => [p.id, p]));
  const nombre = (id) => {
    const p = porId.get(id);
    return p ? (p.alias ? `${p.nombre} (${p.alias})` : p.nombre) : "?";
  };

  const rondaId = nuevoId();
  const sentencias = [
    ...borrarPropuesta,
    env.DB.prepare(
      `INSERT INTO evt_rondas (id, torneo_id, numero, fase, estado, minutos, propuesta_json)
       VALUES (?, ?, ?, ?, 'propuesta', ?, ?)`
    ).bind(
      rondaId,
      torneo.id,
      numero,
      paso.fase,
      torneo.minutos_ronda,
      JSON.stringify({ avisos: paso.avisos, corte: { plazas: paso.plazas, fase: paso.fase, semillas: paso.semillas } })
    ),
  ];

  const emparejamientos = paso.partidas.map((p) => ({
    id: nuevoId(),
    mesa: p.mesa,
    jugadorA: p.jugadorA,
    jugadorB: p.jugadorB,
    nombreA: nombre(p.jugadorA),
    nombreB: nombre(p.jugadorB),
    semillaA: p.semillaA,
    semillaB: p.semillaB,
    puntosA: paso.puntos[p.jugadorA] ?? 0,
    puntosB: paso.puntos[p.jugadorB] ?? 0,
    bye: false,
    repeticiones: 0,
  }));
  for (const m of emparejamientos) {
    sentencias.push(
      env.DB.prepare(
        `INSERT INTO evt_emparejamientos
           (id, ronda_id, mesa, jugador_a_id, jugador_b_id, es_bye, puntos_a, puntos_b, repeticiones)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, 0)`
      ).bind(m.id, rondaId, m.mesa, m.jugadorA, m.jugadorB, m.puntosA, m.puntosB)
    );
  }

  await env.DB.batch(sentencias);

  await auditar(env, {
    eventoId: evento.id,
    actor: "admin",
    accion: "ronda_propuesta",
    entidad: "ronda",
    entidadId: rondaId,
    detalle: { numero, fase: paso.fase, plazas: paso.plazas, mesas: emparejamientos.length, avisos: paso.avisos.length },
  });
  registrar("info", "ronda_propuesta", { evento: evento.id, ronda: numero, fase: paso.fase, mesas: emparejamientos.length });

  return json(
    {
      ok: true,
      ronda_id: rondaId,
      numero,
      fase: paso.fase,
      plazas: paso.plazas,
      estado: "propuesta",
      emparejamientos,
      avisos: paso.avisos,
      requiere_confirmacion: false,
    },
    { status: 201 }
  );
}
