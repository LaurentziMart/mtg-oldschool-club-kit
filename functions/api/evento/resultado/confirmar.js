import { json } from "../../../_lib/auth.js";
import { nuevoId, ahora, leerJson, texto, ajustes, auditar, registrar } from "../../../_lib/evento/db.js";
import { exigirParticipante, comprobarCsrfSiCookie } from "../../../_lib/evento/sesion.js";
import { sentenciaEncolar, personajesDe } from "../../../_lib/evento/outbox-db.js";
import { mensajeResultado, claveResultado } from "../../../_lib/evento/outbox.js";
import { comprobarFinDelTorneo } from "../../../_lib/evento/cuadro-db.js";
import { olvidarClasificacion } from "../../../_lib/evento/torneo-db.js";

// POST /api/evento/resultado/confirmar  { propuesta_id, confirmar: true|false }
//
// Solo el rival puede confirmar o rechazar: quien comunico el resultado no
// puede validarse a si mismo.
//
// Al confirmar, el resultado pasa a oficial y se crea UN unico evento de
// salida para WhatsApp, con clave de idempotencia estable. Al rechazar, la
// mesa queda en disputa y la resuelve el organizador.

export async function onRequestPost({ request, env }) {
  let participante;
  try {
    participante = await exigirParticipante(request, env);
  } catch (resp) {
    return resp;
  }

  // Con el token del QR no hay cookie que un sitio ajeno pueda aprovechar.
  const csrf = comprobarCsrfSiCookie(request, participante);
  if (!csrf.valido) return json({ error: csrf.error, codigo: "csrf" }, { status: 403 });

  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });

  const propuestaId = texto(cuerpo.propuesta_id, 60);
  if (!propuestaId) return json({ error: "Falta la propuesta a confirmar" }, { status: 400 });
  const confirmar = cuerpo.confirmar !== false;

  const propuesta = await env.DB.prepare(
    `SELECT p.*, e.jugador_a_id, e.jugador_b_id, e.mesa, e.es_bye,
            r.numero AS ronda_numero, r.fase, t.evento_id, t.id AS torneo_id,
            pa.nombre AS nombre_a, pb.nombre AS nombre_b
       FROM evt_resultados_propuestos p
       JOIN evt_emparejamientos e ON e.id = p.emparejamiento_id
       JOIN evt_rondas r ON r.id = e.ronda_id
       JOIN evt_torneos t ON t.id = r.torneo_id
       JOIN evt_participantes pa ON pa.id = e.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = e.jugador_b_id
      WHERE p.id = ?`
  )
    .bind(propuestaId)
    .first();

  if (!propuesta) return json({ error: "Propuesta no encontrada" }, { status: 404 });

  // Autorizacion comprobada en servidor: solo los dos jugadores de esa mesa.
  const esMiMesa = propuesta.jugador_a_id === participante.id || propuesta.jugador_b_id === participante.id;
  if (!esMiMesa) {
    registrar("warn", "confirmacion_mesa_ajena", { participante: participante.id, propuesta: propuestaId });
    return json({ error: "Esa mesa no es tuya" }, { status: 403 });
  }
  if (propuesta.propuesto_por === participante.id) {
    return json({ error: "Tiene que confirmarlo tu rival, no tu" }, { status: 403 });
  }
  if (propuesta.estado !== "pendiente") {
    return json(
      { error: `Esta propuesta ya esta en estado "${propuesta.estado}"`, codigo: "ya_resuelta" },
      { status: 409 }
    );
  }

  const momento = ahora();

  if (!confirmar) {
    // Rechazo: la mesa entra en disputa y se avisa al organizador.
    const versionDisputa = await siguienteVersion(env, propuesta.emparejamiento_id);
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE evt_resultados_propuestos SET estado = 'rechazado', resuelto_en = ? WHERE id = ? AND estado = 'pendiente'`
      ).bind(momento, propuestaId),
      env.DB.prepare(
        `INSERT INTO evt_resultados
           (id, emparejamiento_id, version, juegos_a, juegos_b, juegos_empatados, origen, estado, vigente, motivo)
         VALUES (?, ?, ?, ?, ?, ?, 'jugadores', 'en_disputa', 1, ?)`
      ).bind(
        nuevoId(),
        propuesta.emparejamiento_id,
        versionDisputa,
        propuesta.juegos_a,
        propuesta.juegos_b,
        propuesta.juegos_empatados,
        "Rechazado por el rival"
      ),
    ]);

    await auditar(env, {
      eventoId: propuesta.evento_id,
      actor: `participante:${participante.id}`,
      accion: "resultado_rechazado",
      entidad: "emparejamiento",
      entidadId: propuesta.emparejamiento_id,
      detalle: { ronda: propuesta.ronda_numero, mesa: propuesta.mesa },
    });
    registrar("warn", "resultado_en_disputa", { ronda: propuesta.ronda_numero, mesa: propuesta.mesa });

    return json({
      ok: true,
      estado: "en_disputa",
      texto: "Has rechazado el resultado. El organizador lo resolvera en vuestra mesa.",
    });
  }

  // Confirmacion: pasa a oficial.
  const resultadoId = nuevoId();
  const version = await siguienteVersion(env, propuesta.emparejamiento_id);

  const sentencias = [
    env.DB.prepare(
      `UPDATE evt_resultados_propuestos SET estado = 'confirmado', resuelto_en = ? WHERE id = ? AND estado = 'pendiente'`
    ).bind(momento, propuestaId),
    // El indice unico sobre (emparejamiento_id) WHERE vigente = 1 garantiza a
    // nivel de base de datos que no puedan coexistir dos resultados oficiales
    // contradictorios, aunque dos peticiones lleguen a la vez.
    env.DB.prepare(
      `INSERT INTO evt_resultados
         (id, emparejamiento_id, version, juegos_a, juegos_b, juegos_empatados, origen, estado, vigente, confirmado_por)
       VALUES (?, ?, ?, ?, ?, ?, 'jugadores', 'confirmado', 1, ?)`
    ).bind(
      resultadoId,
      propuesta.emparejamiento_id,
      version,
      propuesta.juegos_a,
      propuesta.juegos_b,
      propuesta.juegos_empatados,
      participante.id
    ),
  ];

  // Evento de salida a WhatsApp: uno solo, con clave estable. Va en el mismo
  // batch que el resultado (patron outbox), pero con ON CONFLICT DO NOTHING:
  // nunca puede hacer fallar la confirmacion del resultado.
  const config = await ajustes(env, propuesta.evento_id);
  const personajes = await personajesDe(env, [propuesta.jugador_a_id, propuesta.jugador_b_id]);
  const salida = sentenciaEncolar(env, config, {
    eventoId: propuesta.evento_id,
    clave: claveResultado(resultadoId, version),
    texto: mensajeResultado(config, {
      ronda: propuesta.ronda_numero,
      fase: propuesta.fase,
      mesa: propuesta.mesa,
      nombreA: propuesta.nombre_a,
      nombreB: propuesta.nombre_b,
      juegosA: propuesta.juegos_a,
      juegosB: propuesta.juegos_b,
      personajeA: personajes[propuesta.jugador_a_id],
      personajeB: personajes[propuesta.jugador_b_id],
    }),
    referencia: resultadoId,
  });
  if (salida) sentencias.push(salida);

  try {
    await env.DB.batch(sentencias);
  } catch (e) {
    registrar("warn", "confirmacion_simultanea", { emparejamiento: propuesta.emparejamiento_id });
    return json(
      { error: "Ese resultado acaba de confirmarse. Recarga la pantalla.", codigo: "ya_confirmado" },
      { status: 409 }
    );
  }
  await olvidarClasificacion(propuesta.torneo_id);

  await auditar(env, {
    eventoId: propuesta.evento_id,
    actor: `participante:${participante.id}`,
    accion: "resultado_confirmado",
    entidad: "emparejamiento",
    entidadId: propuesta.emparejamiento_id,
    detalle: {
      ronda: propuesta.ronda_numero,
      mesa: propuesta.mesa,
      juegosA: propuesta.juegos_a,
      juegosB: propuesta.juegos_b,
      resultado_id: resultadoId,
    },
  });
  registrar("info", "resultado_confirmado", {
    ronda: propuesta.ronda_numero,
    mesa: propuesta.mesa,
    resultado: resultadoId,
  });

  // Si era el ultimo resultado del torneo (la final, o la ultima mesa del suizo
  // sin corte), el evento termina y sale la clasificacion final al grupo.
  await comprobarFinDelTorneo(env, propuesta.evento_id, `participante:${participante.id}`);

  const soyA = propuesta.jugador_a_id === participante.id;
  return json({
    ok: true,
    estado: "confirmado",
    resultado_id: resultadoId,
    mis_juegos: soyA ? propuesta.juegos_a : propuesta.juegos_b,
    juegos_rival: soyA ? propuesta.juegos_b : propuesta.juegos_a,
    texto: "Resultado confirmado.",
  });
}

async function siguienteVersion(env, emparejamientoId) {
  const fila = await env.DB.prepare(
    `SELECT MAX(version) AS v FROM evt_resultados WHERE emparejamiento_id = ?`
  )
    .bind(emparejamientoId)
    .first();
  return (fila && fila.v ? fila.v : 0) + 1;
}
