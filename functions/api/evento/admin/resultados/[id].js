import { requireAuth, json } from "../../../../_lib/auth.js";
import { nuevoId, ahora, leerJson, texto, ajustes, auditar, registrar } from "../../../../_lib/evento/db.js";
import { rondasAfectadasPor, olvidarClasificacion } from "../../../../_lib/evento/torneo-db.js";
import { sentenciaEncolar, personajesDe } from "../../../../_lib/evento/outbox-db.js";
import { mensajeResultado, claveResultado } from "../../../../_lib/evento/outbox.js";
import { comprobarFinDelTorneo } from "../../../../_lib/evento/cuadro-db.js";

// POST /api/evento/admin/resultados/:emparejamiento_id
//   { juegos_a, juegos_b, juegos_empatados?, motivo, anular? }
//
// El organizador resuelve una disputa, corrige un resultado erroneo o anula
// una mesa. El motivo es opcional: si se indica, queda guardado con la version.
//
// Nunca se borra el historico: cada intervencion crea una VERSION nueva y
// desactiva la anterior, de modo que siempre se puede reconstruir que se
// registro, cuando y por que.

const MAX_JUEGOS = 5;
const NL_MENSAJE = String.fromCharCode(10);

export async function onRequestPost({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });

  const motivo = texto(cuerpo.motivo, 400) || null;

  const emparejamiento = await env.DB.prepare(
    `SELECT e.*, r.numero AS ronda_numero, r.fase, r.id AS ronda_id, t.evento_id, t.id AS torneo_id,
            pa.nombre AS nombre_a, pb.nombre AS nombre_b
       FROM evt_emparejamientos e
       JOIN evt_rondas r ON r.id = e.ronda_id
       JOIN evt_torneos t ON t.id = r.torneo_id
       JOIN evt_participantes pa ON pa.id = e.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = e.jugador_b_id
      WHERE e.id = ?`
  )
    .bind(params.id)
    .first();

  if (!emparejamiento) return json({ error: "Mesa no encontrada" }, { status: 404 });

  const anterior = await env.DB.prepare(
    `SELECT id, version, estado, juegos_a, juegos_b FROM evt_resultados
      WHERE emparejamiento_id = ? AND vigente = 1`
  )
    .bind(params.id)
    .first();

  const version = (await maxVersion(env, params.id)) + 1;
  const momento = ahora();
  const sentencias = [];

  // La version anterior deja de ser vigente, pero se conserva la fila.
  if (anterior) {
    sentencias.push(
      env.DB.prepare(`UPDATE evt_resultados SET vigente = 0 WHERE id = ?`).bind(anterior.id)
    );
  }

  // Cualquier propuesta viva deja de estar pendiente: manda el organizador.
  sentencias.push(
    env.DB.prepare(
      `UPDATE evt_resultados_propuestos SET estado = 'sustituido', resuelto_en = ?
        WHERE emparejamiento_id = ? AND estado = 'pendiente'`
    ).bind(momento, params.id)
  );

  if (cuerpo.anular === true) {
    sentencias.push(
      env.DB.prepare(
        `INSERT INTO evt_resultados
           (id, emparejamiento_id, version, juegos_a, juegos_b, juegos_empatados, origen, estado, vigente, motivo)
         VALUES (?, ?, ?, 0, 0, 0, 'organizador', 'anulado', 1, ?)`
      ).bind(nuevoId(), params.id, version, motivo)
    );
    await env.DB.batch(sentencias);
    await olvidarClasificacion(emparejamiento.torneo_id);

    await auditar(env, {
      eventoId: emparejamiento.evento_id,
      actor: "admin",
      accion: "resultado_anulado",
      entidad: "emparejamiento",
      entidadId: params.id,
      detalle: { ronda: emparejamiento.ronda_numero, mesa: emparejamiento.mesa, motivo, version },
    });
    registrar("warn", "resultado_anulado", { ronda: emparejamiento.ronda_numero, mesa: emparejamiento.mesa });

    // Anular la ultima mesa pendiente del suizo (sin corte) tambien lo termina.
    const finAnulando = await comprobarFinDelTorneo(env, emparejamiento.evento_id, "admin");
    return json({ ok: true, estado: "anulado", version, torneo_finalizado: finAnulando.finalizado === true });
  }

  const juegosA = entero(cuerpo.juegos_a);
  const juegosB = entero(cuerpo.juegos_b);
  const empatados = entero(cuerpo.juegos_empatados || 0);

  if (juegosA === null || juegosB === null || empatados === null) {
    return json({ error: "Indica los juegos de cada jugador" }, { status: 400 });
  }
  if (juegosA < 0 || juegosB < 0 || empatados < 0 || juegosA + juegosB + empatados > MAX_JUEGOS) {
    return json({ error: "Numero de juegos fuera de rango" }, { status: 400 });
  }

  // En eliminatorias tiene que haber un ganador.
  if (emparejamiento.fase !== "suizo" && juegosA === juegosB) {
    return json(
      {
        error:
          "En eliminatorias no puede haber empate. Registra un ganador segun el procedimiento anunciado para el evento.",
        codigo: "empate_no_permitido",
      },
      { status: 400 }
    );
  }

  const resultadoId = nuevoId();
  sentencias.push(
    env.DB.prepare(
      `INSERT INTO evt_resultados
         (id, emparejamiento_id, version, juegos_a, juegos_b, juegos_empatados, origen, estado, vigente, motivo, confirmado_por)
       VALUES (?, ?, ?, ?, ?, ?, 'organizador', 'confirmado', 1, ?, 'admin')`
    ).bind(resultadoId, params.id, version, juegosA, juegosB, empatados, motivo)
  );

  const config = await ajustes(env, emparejamiento.evento_id);
  if (!emparejamiento.es_bye) {
    const personajes = await personajesDe(env, [emparejamiento.jugador_a_id, emparejamiento.jugador_b_id]);
    const base = mensajeResultado(config, {
      ronda: emparejamiento.ronda_numero,
      fase: emparejamiento.fase,
      mesa: emparejamiento.mesa,
      nombreA: emparejamiento.nombre_a,
      nombreB: emparejamiento.nombre_b,
      juegosA,
      juegosB,
      personajeA: personajes[emparejamiento.jugador_a_id],
      personajeB: personajes[emparejamiento.jugador_b_id],
    });
    // La version entra en la clave: una correccion es un mensaje nuevo, pero
    // reintentarla nunca duplica el envio.
    const salida = sentenciaEncolar(env, config, {
      eventoId: emparejamiento.evento_id,
      clave: claveResultado(resultadoId, version),
      // Solo es "corregido" si antes llego a publicarse uno confirmado; al resolver
      // una disputa, en el grupo no habia salido nada todavia.
      texto: anterior && anterior.estado === "confirmado" ? base + NL_MENSAJE + "(resultado corregido por el organizador)" : base,
      referencia: resultadoId,
    });
    if (salida) sentencias.push(salida);
  }

  await env.DB.batch(sentencias);
  await olvidarClasificacion(emparejamiento.torneo_id);

  await auditar(env, {
    eventoId: emparejamiento.evento_id,
    actor: "admin",
    accion: anterior && anterior.estado === "en_disputa" ? "disputa_resuelta" : "resultado_corregido",
    entidad: "emparejamiento",
    entidadId: params.id,
    detalle: {
      ronda: emparejamiento.ronda_numero,
      mesa: emparejamiento.mesa,
      motivo,
      version,
      anterior: anterior ? { juegos_a: anterior.juegos_a, juegos_b: anterior.juegos_b, estado: anterior.estado } : null,
      nuevo: { juegos_a: juegosA, juegos_b: juegosB },
    },
  });
  registrar("info", "resultado_resuelto_por_admin", {
    ronda: emparejamiento.ronda_numero,
    mesa: emparejamiento.mesa,
    version,
  });

  // Si ya existen rondas posteriores, sus emparejamientos se calcularon con la
  // clasificacion ANTERIOR a esta correccion. No se toca nada de forma
  // automatica, pero el organizador tiene que enterarse para decidir.
  const afectadas = await rondasAfectadasPor(env, emparejamiento.torneo_id, emparejamiento.ronda_numero);

  // Si con este resultado ya no queda nada por jugar, el torneo termina.
  const fin = await comprobarFinDelTorneo(env, emparejamiento.evento_id, "admin");

  return json({
    ok: true,
    estado: "confirmado",
    version,
    resultado_id: resultadoId,
    juegos_a: juegosA,
    juegos_b: juegosB,
    torneo_finalizado: fin.finalizado === true,
    rondas_afectadas: afectadas,
    aviso:
      afectadas.length > 0
        ? `La clasificacion cambia. Las rondas ${afectadas
            .map((r) => r.numero)
            .join(", ")} ya estaban emparejadas con los datos anteriores. Lo normal es mantenerlas, pero puedes volver a emparejar la ultima si lo ves injusto.`
        : null,
  });
}

async function maxVersion(env, emparejamientoId) {
  const fila = await env.DB.prepare(
    `SELECT MAX(version) AS v FROM evt_resultados WHERE emparejamiento_id = ?`
  )
    .bind(emparejamientoId)
    .first();
  return fila && fila.v ? fila.v : 0;
}

function entero(valor) {
  const n = Number(valor);
  return Number.isInteger(n) ? n : null;
}
