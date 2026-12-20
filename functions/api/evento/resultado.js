import { json } from "../../_lib/auth.js";
import { nuevoId, ahora, leerJson, texto, ajustes, auditar, registrar } from "../../_lib/evento/db.js";
import { exigirParticipante, comprobarCsrfSiCookie } from "../../_lib/evento/sesion.js";
import { notificarResultadoApuntado, enSegundoPlano } from "../../_lib/evento/notificaciones.js";
import { sentenciaEncolar, personajesDe } from "../../_lib/evento/outbox-db.js";
import { mensajeResultado, claveResultado } from "../../_lib/evento/outbox.js";
import { comprobarFinDelTorneo } from "../../_lib/evento/cuadro-db.js";
import { olvidarClasificacion } from "../../_lib/evento/torneo-db.js";

// POST /api/evento/resultado
//   { juegos_mios, juegos_rival, juegos_empatados?, clave_idempotencia? }
//
// Un jugador comunica el resultado de SU mesa y queda oficial al momento: no
// hace falta que el rival lo confirme. Se intento con confirmacion del rival y
// en un torneo de verdad no funciona: la mitad de la gente no abre el movil,
// las mesas se quedan en "pendiente" y la ronda no se puede cerrar. Al rival se
// le avisa de lo apuntado, y si esta mal lo corrige el organizador desde el
// panel, que deja el historial de versiones.
//
// /api/evento/resultado/confirmar sigue existiendo para las propuestas que
// quedaran pendientes de antes.
//
// La interfaz habla siempre en primera persona (mis juegos / juegos del
// rival); aqui se traduce a la representacion interna de jugador A y B.
//
// Resultados admitidos desde la perspectiva del jugador:
//   2-0, 2-1, 1-0 (por tiempo), 1-1 (empate), 0-0 (empate), 0-1, 1-2, 0-2

const MAX_JUEGOS = 5;

export async function onRequestPost({ request, env, waitUntil }) {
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

  const mios = entero(cuerpo.juegos_mios);
  const rival = entero(cuerpo.juegos_rival);
  const empatados = entero(cuerpo.juegos_empatados || 0);

  if (mios === null || rival === null || empatados === null) {
    return json({ error: "Indica cuantos juegos gano cada uno" }, { status: 400 });
  }
  if (mios < 0 || rival < 0 || empatados < 0 || mios > MAX_JUEGOS || rival > MAX_JUEGOS || empatados > MAX_JUEGOS) {
    return json({ error: "Numero de juegos fuera de rango" }, { status: 400 });
  }
  if (mios + rival + empatados > MAX_JUEGOS) {
    return json({ error: "Demasiados juegos para una partida al mejor de tres" }, { status: 400 });
  }

  // La mesa del jugador en la ronda que esta en juego.
  const emparejamiento = await env.DB.prepare(
    `SELECT e.*, r.numero AS ronda_numero, r.estado AS ronda_estado, r.fase,
            t.evento_id, t.id AS torneo_id,
            pa.nombre AS nombre_a, pb.nombre AS nombre_b
       FROM evt_emparejamientos e
       JOIN evt_rondas r ON r.id = e.ronda_id
       JOIN evt_torneos t ON t.id = r.torneo_id
       JOIN evt_participantes pa ON pa.id = e.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = e.jugador_b_id
      WHERE e.anulado = 0 AND (e.jugador_a_id = ? OR e.jugador_b_id = ?)
        AND r.estado IN ('publicada','en_curso','pausada','esperando_resultados')
      ORDER BY r.numero DESC LIMIT 1`
  )
    .bind(participante.id, participante.id)
    .first();

  if (!emparejamiento) {
    return json({ error: "No tienes ninguna mesa abierta en este momento" }, { status: 409 });
  }
  if (emparejamiento.es_bye) {
    return json({ error: "Tienes bye esta ronda: no hay resultado que comunicar" }, { status: 409 });
  }

  // En eliminatorias no puede haber empate.
  if (emparejamiento.fase !== "suizo" && mios === rival) {
    return json(
      {
        error:
          "En eliminatorias no puede haber empate. Aplicad el procedimiento de turnos adicionales y avisad al organizador si hace falta.",
        codigo: "empate_no_permitido",
      },
      { status: 400 }
    );
  }

  const soyA = emparejamiento.jugador_a_id === participante.id;
  const juegosA = soyA ? mios : rival;
  const juegosB = soyA ? rival : mios;

  // Si ya hay resultado oficial, no se puede comunicar otro por libre.
  const oficial = await env.DB.prepare(
    `SELECT estado FROM evt_resultados WHERE emparejamiento_id = ? AND vigente = 1`
  )
    .bind(emparejamiento.id)
    .first();
  if (oficial && oficial.estado === "confirmado") {
    return json(
      { error: "Esta mesa ya tiene resultado confirmado. Si es un error, avisa al organizador.", codigo: "ya_confirmado" },
      { status: 409 }
    );
  }
  if (oficial && oficial.estado === "en_disputa") {
    return json(
      { error: "Esta mesa esta en disputa. Tiene que resolverla el organizador.", codigo: "en_disputa" },
      { status: 409 }
    );
  }

  // Idempotencia: repetir el envio por mala cobertura no duplica nada.
  const clave = texto(cuerpo.clave_idempotencia, 120) || null;
  if (clave) {
    const previa = await env.DB.prepare(
      `SELECT id, estado FROM evt_resultados_propuestos WHERE clave_idempotencia = ?`
    )
      .bind(clave)
      .first();
    if (previa) {
      return json({ ok: true, propuesta_id: previa.id, estado: previa.estado, repetida: true });
    }
  }

  const pendiente = await env.DB.prepare(
    `SELECT id, propuesto_por, juegos_a, juegos_b FROM evt_resultados_propuestos
      WHERE emparejamiento_id = ? AND estado = 'pendiente'`
  )
    .bind(emparejamiento.id)
    .first();

  if (pendiente) {
    if (pendiente.propuesto_por === participante.id) {
      // Reenvio del mismo jugador: si coincide, es idempotente.
      if (pendiente.juegos_a === juegosA && pendiente.juegos_b === juegosB) {
        return json({ ok: true, propuesta_id: pendiente.id, estado: "pendiente", repetida: true });
      }
      return json(
        {
          error: "Ya comunicaste un resultado distinto y tu rival aun no lo ha respondido. Pidele que lo rechace para corregirlo.",
          codigo: "propuesta_propia_pendiente",
          propuesta_id: pendiente.id,
        },
        { status: 409 }
      );
    }
    return json(
      {
        error: "Tu rival ya ha comunicado el resultado. Confirmalo o rechazalo en vez de enviar otro.",
        codigo: "confirmacion_pendiente",
        propuesta_id: pendiente.id,
      },
      { status: 409 }
    );
  }

  const id = nuevoId();
  const resultadoId = nuevoId();
  const momento = ahora();
  const version = await siguienteVersion(env, emparejamiento.id);

  // Lo que antes hacia /resultado/confirmar al confirmar: queda hecho aqui, en
  // un solo batch, para que no exista el estado intermedio de "pendiente".
  const sentencias = [
    env.DB.prepare(
      `INSERT INTO evt_resultados_propuestos
         (id, emparejamiento_id, propuesto_por, juegos_a, juegos_b, juegos_empatados, estado, clave_idempotencia, resuelto_en)
       VALUES (?, ?, ?, ?, ?, ?, 'confirmado', ?, ?)`
    ).bind(id, emparejamiento.id, participante.id, juegosA, juegosB, empatados, clave, momento),
    env.DB.prepare(
      `UPDATE evt_resultados SET vigente = 0 WHERE emparejamiento_id = ? AND vigente = 1`
    ).bind(emparejamiento.id),
    // El indice unico sobre (emparejamiento_id) WHERE vigente = 1 impide dos
    // resultados oficiales a la vez aunque lleguen dos peticiones juntas.
    env.DB.prepare(
      `INSERT INTO evt_resultados
         (id, emparejamiento_id, version, juegos_a, juegos_b, juegos_empatados, origen, estado, vigente, confirmado_por)
       VALUES (?, ?, ?, ?, ?, ?, 'jugadores', 'confirmado', 1, ?)`
    ).bind(resultadoId, emparejamiento.id, version, juegosA, juegosB, empatados, participante.id),
  ];

  // Aviso al grupo de WhatsApp, con clave estable: igual que en la confirmacion.
  // Nunca puede hacer fallar el resultado (patron outbox).
  const config = await ajustes(env, emparejamiento.evento_id);
  const personajes = await personajesDe(env, [emparejamiento.jugador_a_id, emparejamiento.jugador_b_id]);
  const salida = sentenciaEncolar(env, config, {
    eventoId: emparejamiento.evento_id,
    clave: claveResultado(resultadoId, version),
    texto: mensajeResultado(config, {
      ronda: emparejamiento.ronda_numero,
      fase: emparejamiento.fase,
      mesa: emparejamiento.mesa,
      nombreA: emparejamiento.nombre_a,
      nombreB: emparejamiento.nombre_b,
      juegosA,
      juegosB,
      personajeA: personajes[emparejamiento.jugador_a_id],
      personajeB: personajes[emparejamiento.jugador_b_id],
    }),
    referencia: resultadoId,
  });
  if (salida) sentencias.push(salida);

  try {
    await env.DB.batch(sentencias);
  } catch (e) {
    // El indice unico impide dos propuestas pendientes simultaneas: si dos
    // jugadores envian a la vez, gana una y la otra recibe este mensaje.
    registrar("warn", "propuesta_simultanea", { emparejamiento: emparejamiento.id });
    const existente = await env.DB.prepare(
      `SELECT id FROM evt_resultados_propuestos WHERE emparejamiento_id = ? AND estado = 'pendiente'`
    )
      .bind(emparejamiento.id)
      .first();
    return json(
      {
        error: "Tu rival ha comunicado el resultado en el mismo momento. Revisalo y confirmalo.",
        codigo: "confirmacion_pendiente",
        propuesta_id: existente ? existente.id : null,
      },
      { status: 409 }
    );
  }

  await olvidarClasificacion(emparejamiento.torneo_id);

  await auditar(env, {
    eventoId: emparejamiento.evento_id,
    actor: `participante:${participante.id}`,
    accion: "resultado_apuntado",
    entidad: "emparejamiento",
    entidadId: emparejamiento.id,
    detalle: { ronda: emparejamiento.ronda_numero, mesa: emparejamiento.mesa, juegosA, juegosB },
  });
  registrar("info", "resultado_apuntado", {
    ronda: emparejamiento.ronda_numero,
    mesa: emparejamiento.mesa,
    participante: participante.id,
    resultado: resultadoId,
  });

  // Si era la ultima mesa del torneo, se cierra y sale la clasificacion final.
  await comprobarFinDelTorneo(env, emparejamiento.evento_id, `participante:${participante.id}`);

  // Aviso al movil del rival: para que lo sepa, no para que confirme. En
  // segundo plano y sin lanzar nunca: el resultado ya esta guardado.
  await enSegundoPlano(
    waitUntil,
    notificarResultadoApuntado(env, {
      eventoId: emparejamiento.evento_id,
      ronda: emparejamiento.ronda_numero,
      fase: emparejamiento.fase,
      rivalId: soyA ? emparejamiento.jugador_b_id : emparejamiento.jugador_a_id,
      proponente: participante.alias || participante.nombre,
      mios: rival,
      suyos: mios,
      empatados,
    })
  );

  return json(
    {
      ok: true,
      propuesta_id: id,
      resultado_id: resultadoId,
      estado: "confirmado",
      texto: "Resultado apuntado.",
    },
    { status: 201 }
  );
}

function entero(valor) {
  const n = Number(valor);
  if (!Number.isInteger(n)) return null;
  return n;
}

async function siguienteVersion(env, emparejamientoId) {
  const fila = await env.DB.prepare(
    `SELECT MAX(version) AS v FROM evt_resultados WHERE emparejamiento_id = ?`
  )
    .bind(emparejamientoId)
    .first();
  return (fila && fila.v ? fila.v : 0) + 1;
}
