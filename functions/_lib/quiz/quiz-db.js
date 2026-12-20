// El quiz sobre D1: empezar, responder, terminar y asignar personaje.
//
// Lo que garantiza (del encargo y de lo pedido por el organizador):
//  - Un intento por participante. Reabrirlo es cosa del organizador y queda
//    auditado.
//  - Al empezar se generan y GUARDAN los 10 enigmas con sus opciones ya
//    ordenadas: recargar la pagina no cambia ni una coma.
//  - Cada respuesta se guarda al momento, en orden y sin vuelta atras.
//  - Mientras el quiz esta en curso, al movil nunca se le dice cual es la
//    correcta ni si ha acertado: se corrige todo en servidor y se ensena al
//    final.
//  - Se cronometra con milisegundos: de empezar a la ultima respuesta.
//  - Al terminar se asigna el personaje una sola vez.

import { nuevoId, auditar, registrar, ajustes } from "../evento/db.js";
import { hash32 } from "../torneo/rng.js";
import { generarQuiz, TOTAL, NOMBRE_DE_NIVEL } from "./enigmas.js";
import { personajesPorDefecto, PERSONAJES_RETIRADOS } from "./personajes.js";
import { cronicaDelQuiz, tiempoLegible } from "./cronica.js";
import { sentenciaEncolar } from "../evento/outbox-db.js";
import { mensajeResultadoQuiz, claveResultadoQuiz } from "../evento/outbox.js";
import { solicitarRetrato, vistaRetratoDelJugador } from "../retratos/retratos-db.js";

export const CATEGORIA = "enigma_shandalar";

// Marca de tiempo con milisegundos, compatible con las de datetime('now').
export function marcaMs(fecha = new Date()) {
  return fecha.toISOString().replace("T", " ").replace("Z", "");
}

export function msDeMarca(marca) {
  return marca ? Date.parse(String(marca).replace(" ", "T") + "Z") : NaN;
}

const isoDeMarca = (marca) => (marca ? new Date(msDeMarca(marca)).toISOString() : null);

function error(status, codigo, mensaje) {
  return { error: mensaje, codigo, status };
}

// El quiz no aparece hasta que empieza el evento (la mesa de control pulsa
// "Iniciar"): durante la inscripcion los jugadores no lo ven.
const ESTADOS_CON_QUIZ = ["en_curso", "top_cut", "finalizado"];

export async function quizAbierto(env, evento) {
  if (!evento || !ESTADOS_CON_QUIZ.includes(evento.estado)) return false;
  return quizActivado(env, evento);
}

/** El interruptor de la mesa de control (por defecto, activado). */
export async function quizActivado(env, evento) {
  if (!evento) return false;
  const fila = await env.DB.prepare(`SELECT valor FROM evt_ajustes WHERE evento_id = ? AND clave = 'quiz_activo'`)
    .bind(evento.id)
    .first();
  if (!fila) return true;
  try {
    return JSON.parse(fila.valor) !== false;
  } catch {
    return true;
  }
}

export async function intentoVivo(env, participanteId) {
  return env.DB.prepare(
    `SELECT * FROM evt_intentos WHERE participante_id = ? AND estado IN ('en_curso','terminado')
      ORDER BY iniciado_en DESC LIMIT 1`
  )
    .bind(participanteId)
    .first();
}

async function cargarEnigmas(env, intentoId) {
  const { results: filas } = await env.DB.prepare(
    `SELECT ip.id, ip.orden, ip.orden_opciones, p.enunciado, p.fuente,
            r.id AS respuesta_id, r.opcion_id AS respuesta, r.correcta AS acierto
       FROM evt_intento_preguntas ip
       JOIN evt_preguntas p ON p.id = ip.pregunta_id
       LEFT JOIN evt_respuestas r ON r.intento_pregunta_id = ip.id
      WHERE ip.intento_id = ?
      ORDER BY ip.orden ASC`
  )
    .bind(intentoId)
    .all();
  const { results: opciones } = await env.DB.prepare(
    `SELECT o.id, o.texto, o.correcta
       FROM evt_opciones o
       JOIN evt_intento_preguntas ip ON ip.pregunta_id = o.pregunta_id
      WHERE ip.intento_id = ?`
  )
    .bind(intentoId)
    .all();

  const porId = new Map((opciones || []).map((o) => [o.id, o]));
  return (filas || []).map((f) => {
    const fuente = leerJson(f.fuente, {});
    return {
      id: f.id,
      numero: f.orden,
      enunciado: f.enunciado,
      plantilla: fuente.plantilla || null,
      // Dificultad del enigma en la escala del quiz (1 Sencillo ... 5 Legendario).
      dificultad: fuente.dificultad || null,
      dificultad_nombre: NOMBRE_DE_NIVEL[fuente.dificultad] || null,
      carta: fuente.carta || null,
      cita: fuente.cita || null,
      opciones: leerJson(f.orden_opciones, []).map((id) => porId.get(id)).filter(Boolean),
      respondida: Boolean(f.respuesta_id),
      respuesta: f.respuesta,
      acierto: f.acierto === 1,
    };
  });
}

function leerJson(texto, porDefecto) {
  try {
    return JSON.parse(texto || "");
  } catch {
    return porDefecto;
  }
}

export async function nivelPara(env, eventoId, aciertos) {
  return env.DB.prepare(
    `SELECT id, nombre, orden FROM evt_niveles
      WHERE evento_id = ? AND ? BETWEEN aciertos_min AND aciertos_max
      ORDER BY orden ASC LIMIT 1`
  )
    .bind(eventoId, aciertos)
    .first();
}

async function personajeDe(env, participanteId) {
  return env.DB.prepare(
    `SELECT pj.id, pj.nombre, pj.carta_nombre, pj.artista, pj.url_original
       FROM evt_participante_personaje pp
       JOIN evt_personajes pj ON pj.id = pp.personaje_id
      WHERE pp.participante_id = ?`
  )
    .bind(participanteId)
    .first();
}

const vistaPersonaje = (p) => (p ? { nombre: p.nombre, carta: p.carta_nombre, artista: p.artista, arte: p.url_original } : null);

// ---------------------------------------------------------------------
//  Lo que ve el jugador
// ---------------------------------------------------------------------

export async function estadoDelQuiz(env, participante, evento) {
  const intento = await intentoVivo(env, participante.id);
  if (!intento) {
    return { estado: (await quizAbierto(env, evento)) ? "disponible" : "cerrado", total: TOTAL };
  }
  const enigmas = await cargarEnigmas(env, intento.id);

  if (intento.estado === "en_curso") {
    const siguiente = enigmas.find((e) => !e.respondida) || null;
    return {
      estado: "en_curso",
      total: intento.total,
      respondidas: enigmas.filter((e) => e.respondida).length,
      iniciado_en: isoDeMarca(intento.iniciado_en),
      servidor_ahora: new Date().toISOString(),
      // Ni la correcta ni si se acerto lo anterior: eso se ve al final.
      enigma: siguiente
        ? {
            id: siguiente.id,
            numero: siguiente.numero,
            enunciado: siguiente.enunciado,
            plantilla: siguiente.plantilla,
            dificultad: siguiente.dificultad,
            dificultad_nombre: siguiente.dificultad_nombre,
            carta: siguiente.carta,
            cita: siguiente.cita,
            opciones: siguiente.opciones.map((o) => ({ id: o.id, texto: o.texto })),
          }
        : null,
    };
  }

  const nivel = await nivelPara(env, participante.eventoId, intento.aciertos);
  const personaje = await personajeDe(env, participante.id);
  const duracion = msDeMarca(intento.terminado_en) - msDeMarca(intento.iniciado_en);
  return {
    estado: "terminado",
    total: intento.total,
    aciertos: intento.aciertos,
    duracion_ms: duracion,
    iniciado_en: isoDeMarca(intento.iniciado_en),
    terminado_en: isoDeMarca(intento.terminado_en),
    nivel: nivel ? nivel.nombre : null,
    personaje: vistaPersonaje(personaje),
    cronica: cronicaDe(participante, intento, nivel, personaje, duracion),
    retrato: await vistaRetratoSegura(env, evento, participante),
    resumen: enigmas.map((e) => {
      const tuya = e.opciones.find((o) => o.id === e.respuesta);
      const correcta = e.opciones.find((o) => o.correcta === 1);
      return {
        numero: e.numero,
        enunciado: e.enunciado,
        plantilla: e.plantilla,
        dificultad: e.dificultad,
        dificultad_nombre: e.dificultad_nombre,
        carta: e.carta,
        cita: e.cita,
        tu_respuesta: tuya ? tuya.texto : null,
        correcta: correcta ? correcta.texto : null,
        acierto: e.acierto,
      };
    }),
  };
}

/** Resumen corto para la pantalla principal del jugador (se consulta en cada sondeo). */
export async function resumenDelQuiz(env, participante, evento) {
  const intento = await intentoVivo(env, participante.id);
  if (!intento) return { estado: (await quizAbierto(env, evento)) ? "disponible" : "cerrado", total: TOTAL };
  if (intento.estado === "en_curso") {
    const fila = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM evt_intento_preguntas ip JOIN evt_respuestas r ON r.intento_pregunta_id = ip.id WHERE ip.intento_id = ?`
    )
      .bind(intento.id)
      .first();
    return { estado: "en_curso", total: intento.total, respondidas: fila ? fila.n : 0 };
  }
  const nivel = await nivelPara(env, participante.eventoId, intento.aciertos);
  return {
    estado: "terminado",
    total: intento.total,
    aciertos: intento.aciertos,
    duracion_ms: msDeMarca(intento.terminado_en) - msDeMarca(intento.iniciado_en),
    nivel: nivel ? nivel.nombre : null,
    personaje: vistaPersonaje(await personajeDe(env, participante.id)),
    retrato: await vistaRetratoSegura(env, evento, participante),
  };
}

function cronicaDe(participante, intento, nivel, personaje, duracionMs) {
  return cronicaDelQuiz({
    semilla: intento.id,
    jugador: participante.alias || participante.nombre,
    aciertos: intento.aciertos,
    total: intento.total,
    duracionMs,
    nivelOrden: nivel ? nivel.orden : 1,
    personaje: personaje ? personaje.nombre : null,
  });
}

// El retrato es un anadido: si su consulta falla, el quiz se sigue viendo.
async function vistaRetratoSegura(env, evento, participante) {
  try {
    return await vistaRetratoDelJugador(env, evento || { id: participante.eventoId }, participante);
  } catch (e) {
    registrar("error", "retrato_vista_fallida", { participante: participante.id, error: String(e && e.message) });
    return null;
  }
}

// ---------------------------------------------------------------------
//  Empezar, responder y terminar
// ---------------------------------------------------------------------

export async function empezarQuiz(env, participante, evento) {
  if (await intentoVivo(env, participante.id)) return { ok: true };
  if (!(await quizAbierto(env, evento))) return error(409, "quiz_cerrado", "El quiz no está abierto ahora mismo.");

  const intentoId = nuevoId();
  const semilla = `${intentoId}:${crypto.randomUUID()}`;
  const enigmas = generarQuiz(semilla);
  const sentencias = [
    env.DB.prepare(`INSERT INTO evt_intentos (id, participante_id, estado, total, iniciado_en) VALUES (?, ?, 'en_curso', ?, ?)`).bind(
      intentoId,
      participante.id,
      enigmas.length,
      marcaMs()
    ),
  ];

  enigmas.forEach((e, i) => {
    const preguntaId = nuevoId();
    const opciones = e.opciones.map((o) => ({ ...o, id: nuevoId() }));
    sentencias.push(
      env.DB.prepare(
        `INSERT INTO evt_preguntas (id, evento_id, enunciado, categoria, dificultad, estado, fuente)
         VALUES (?, ?, ?, ?, ?, 'revisada', ?)`
      ).bind(preguntaId, evento.id, e.enunciado, CATEGORIA, e.dificultad, JSON.stringify({ origen: "shandalar", plantilla: e.plantilla, dificultad: e.nivel, carta: e.carta, ...(e.cita ? { cita: e.cita } : {}) }))
    );
    opciones.forEach((o, j) => {
      sentencias.push(
        env.DB.prepare(`INSERT INTO evt_opciones (id, pregunta_id, texto, correcta, orden) VALUES (?, ?, ?, ?, ?)`).bind(
          o.id,
          preguntaId,
          o.texto,
          o.correcta ? 1 : 0,
          j + 1
        )
      );
    });
    sentencias.push(
      env.DB.prepare(`INSERT INTO evt_intento_preguntas (id, intento_id, pregunta_id, orden, orden_opciones) VALUES (?, ?, ?, ?, ?)`).bind(
        nuevoId(),
        intentoId,
        preguntaId,
        i + 1,
        JSON.stringify(opciones.map((o) => o.id))
      )
    );
  });

  try {
    await env.DB.batch(sentencias);
  } catch (e) {
    // Dos pestanas a la vez: el indice unico solo deja pasar un intento vivo.
    if (await intentoVivo(env, participante.id)) return { ok: true };
    throw e;
  }

  // La semilla solo va a la auditoria: con ella se reconstruye el quiz entero.
  await auditar(env, {
    eventoId: evento.id,
    actor: `participante:${participante.id}`,
    accion: "quiz_empezado",
    entidad: "intento",
    entidadId: intentoId,
    detalle: { semilla, plantillas: enigmas.map((e) => e.plantilla) },
  });
  registrar("info", "quiz_empezado", { participante: participante.id });
  return { ok: true };
}

export async function responderQuiz(env, participante, evento, { enigmaId, opcionId }) {
  const intento = await intentoVivo(env, participante.id);
  if (!intento) return error(409, "sin_quiz", "Todavía no has empezado el quiz.");
  if (intento.estado !== "en_curso") return { ok: true };

  const enigmas = await cargarEnigmas(env, intento.id);
  const enigma = enigmas.find((e) => e.id === enigmaId);
  if (!enigma) return error(404, "enigma_ajeno", "Ese enigma no es de tu quiz.");
  const opcion = enigma.opciones.find((o) => o.id === opcionId);
  if (!opcion) return error(400, "opcion_ajena", "Esa respuesta no es de este enigma.");

  if (enigma.respondida) {
    // El mismo envio repetido por mala cobertura no es un error.
    return enigma.respuesta === opcion.id ? { ok: true } : error(409, "ya_respondido", "Ese enigma ya está respondido.");
  }
  if (enigmas.find((e) => !e.respondida).id !== enigma.id) {
    return error(409, "fuera_de_orden", "Los enigmas se responden en orden.");
  }

  const momento = marcaMs();
  try {
    await env.DB.prepare(
      `INSERT INTO evt_respuestas (id, intento_pregunta_id, opcion_id, correcta, respondida_en) VALUES (?, ?, ?, ?, ?)`
    )
      .bind(nuevoId(), enigma.id, opcion.id, opcion.correcta === 1 ? 1 : 0, momento)
      .run();
  } catch (e) {
    const previa = await env.DB.prepare(`SELECT opcion_id FROM evt_respuestas WHERE intento_pregunta_id = ?`).bind(enigma.id).first();
    return previa && previa.opcion_id === opcion.id ? { ok: true } : error(409, "ya_respondido", "Ese enigma ya está respondido.");
  }

  if (enigmas.every((e) => e.respondida || e.id === enigma.id)) {
    await terminarQuiz(env, participante, evento, intento, momento);
  }
  return { ok: true };
}

async function terminarQuiz(env, participante, evento, intento, momento) {
  const cuenta = await env.DB.prepare(
    `SELECT COUNT(*) AS respondidas, COALESCE(SUM(r.correcta), 0) AS aciertos
       FROM evt_intento_preguntas ip JOIN evt_respuestas r ON r.intento_pregunta_id = ip.id
      WHERE ip.intento_id = ?`
  )
    .bind(intento.id)
    .first();
  if (!cuenta || cuenta.respondidas < intento.total) return;

  const cambio = await env.DB.prepare(
    `UPDATE evt_intentos SET estado = 'terminado', aciertos = ?, terminado_en = ? WHERE id = ? AND estado = 'en_curso'`
  )
    .bind(cuenta.aciertos, momento, intento.id)
    .run();
  if (!(cambio.meta && cambio.meta.changes > 0)) return;

  await corregirNombresDeNiveles(env, evento.id);
  const asignacion = await asignarPersonaje(env, participante.id, evento.id, intento.id, cuenta.aciertos);
  await auditar(env, {
    eventoId: evento.id,
    actor: `participante:${participante.id}`,
    accion: "quiz_terminado",
    entidad: "intento",
    entidadId: intento.id,
    detalle: {
      aciertos: cuenta.aciertos,
      duracion_ms: msDeMarca(momento) - msDeMarca(intento.iniciado_en),
      nivel: asignacion.nivel ? asignacion.nivel.nombre : null,
      personaje: asignacion.personaje ? asignacion.personaje.id : null,
      semilla_asignacion: asignacion.semilla,
    },
  });
  registrar("info", "quiz_terminado", { participante: participante.id, aciertos: cuenta.aciertos });

  // Despues de guardar el resultado, y sin poder estropearlo: la cronica al
  // grupo de WhatsApp y el retrato con su foto.
  const terminado = { ...intento, aciertos: cuenta.aciertos, terminado_en: momento };
  try {
    await publicarCronica(env, participante, evento, terminado, asignacion);
  } catch (e) {
    registrar("error", "cronica_no_encolada", { participante: participante.id, error: String(e && e.message) });
  }
  try {
    await solicitarRetrato(env, evento, participante.id, { actor: `participante:${participante.id}` });
  } catch (e) {
    registrar("error", "retrato_no_pedido", { participante: participante.id, error: String(e && e.message) });
  }
}

async function publicarCronica(env, participante, evento, intento, asignacion) {
  const config = await ajustes(env, evento.id);
  if (config.whatsapp_quiz === false) return;
  const duracion = msDeMarca(intento.terminado_en) - msDeMarca(intento.iniciado_en);
  const cronica = cronicaDe(participante, intento, asignacion.nivel, asignacion.personaje, duracion);
  if (!cronica) return;
  const texto = mensajeResultadoQuiz(config, {
    jugador: participante.alias || participante.nombre,
    aciertos: intento.aciertos,
    total: intento.total,
    tiempo: tiempoLegible(duracion),
    nivel: asignacion.nivel ? asignacion.nivel.nombre : null,
    personaje: asignacion.personaje ? asignacion.personaje.nombre : null,
    cronica,
  });
  const sentencia = sentenciaEncolar(env, config, {
    eventoId: evento.id,
    clave: claveResultadoQuiz(intento.id),
    texto,
    referencia: `intento:${intento.id}`,
  });
  if (sentencia) await sentencia.run();
}

// ---------------------------------------------------------------------
//  Personajes
// ---------------------------------------------------------------------

const slug = (texto) =>
  String(texto)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

// Los primeros eventos guardaron dos niveles sin tildes; se corrigen solos.
export async function corregirNombresDeNiveles(env, eventoId) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE evt_niveles SET nombre = 'Carne de cañón' WHERE evento_id = ? AND nombre = 'Carne de canon'`).bind(eventoId),
    env.DB.prepare(`UPDATE evt_niveles SET nombre = 'Élite' WHERE evento_id = ? AND nombre = 'Elite'`).bind(eventoId),
  ]);
}

/**
 * Si el evento no tiene personajes, crea los de la escala del encargo. Los ids
 * son deterministas: dos jugadores que terminan a la vez no los duplican.
 *
 * Si ya los tenia de una lista por defecto anterior, la pone al dia: anade
 * las cartas nuevas y desactiva las retiradas (PERSONAJES_RETIRADOS). Los
 * personajes que haya anadido el organizador no se tocan.
 */
export async function sembrarPersonajes(env, eventoId) {
  const hay = await env.DB.prepare(
    `SELECT COUNT(*) AS n,
            SUM(CASE WHEN pj.habilitado = 1 AND pj.nombre IN (${PERSONAJES_RETIRADOS.map(() => "?").join(", ")}) THEN 1 ELSE 0 END) AS retirados
       FROM evt_personajes pj JOIN evt_niveles n ON n.id = pj.nivel_id WHERE n.evento_id = ?`
  )
    .bind(...PERSONAJES_RETIRADOS, eventoId)
    .first();
  const yaSembrado = hay && hay.n > 0;
  if (yaSembrado && !hay.retirados) return 0;

  const { results: niveles } = await env.DB.prepare(`SELECT id, orden FROM evt_niveles WHERE evento_id = ?`).bind(eventoId).all();
  const porOrden = new Map((niveles || []).map((n) => [n.orden, n.id]));
  const sentencias = personajesPorDefecto()
    .filter((p) => porOrden.has(p.orden))
    .map((p) => {
      const nivelId = porOrden.get(p.orden);
      return env.DB.prepare(
        `INSERT INTO evt_personajes (id, nivel_id, nombre, scryfall_id, carta_nombre, artista, coleccion, anio, url_original)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`
      ).bind(`${nivelId}:${slug(p.nombre)}`, nivelId, p.nombre, p.scryfall_id, p.carta_nombre, p.artista, p.coleccion, p.anio, p.url_original);
    });
  if (yaSembrado) {
    sentencias.push(
      env.DB.prepare(
        `UPDATE evt_personajes SET habilitado = 0
          WHERE nombre IN (${PERSONAJES_RETIRADOS.map(() => "?").join(", ")})
            AND nivel_id IN (SELECT id FROM evt_niveles WHERE evento_id = ?)`
      ).bind(...PERSONAJES_RETIRADOS, eventoId)
    );
  }
  if (sentencias.length) await env.DB.batch(sentencias);
  return sentencias.length;
}

/**
 * Elige el personaje dentro del nivel con aleatoriedad criptografica, pero
 * reproducible: con la semilla guardada se puede comprobar por que salio.
 */
export async function asignarPersonaje(env, participanteId, eventoId, intentoId, aciertos) {
  const nivel = await nivelPara(env, eventoId, aciertos);
  if (!nivel) return { nivel: null, personaje: null, semilla: null };
  await sembrarPersonajes(env, eventoId);

  const { results } = await env.DB.prepare(`SELECT * FROM evt_personajes WHERE nivel_id = ? AND habilitado = 1 ORDER BY id ASC`)
    .bind(nivel.id)
    .all();
  const lista = results || [];
  if (lista.length === 0) return { nivel, personaje: null, semilla: null };

  const semilla = crypto.randomUUID();
  const elegido = lista[hash32(`${semilla}:${participanteId}`) % lista.length];
  await env.DB.prepare(
    `INSERT INTO evt_participante_personaje (participante_id, personaje_id, intento_id, aciertos, semilla_asignacion)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT (participante_id) DO NOTHING`
  )
    .bind(participanteId, elegido.id, intentoId, aciertos, semilla)
    .run();
  const final = await personajeDe(env, participanteId);
  return { nivel, personaje: final || elegido, semilla };
}

// ---------------------------------------------------------------------
//  Mesa de control
// ---------------------------------------------------------------------

export async function resumenParaAdmin(env, evento) {
  await corregirNombresDeNiveles(env, evento.id);
  await sembrarPersonajes(env, evento.id);
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.nombre, p.alias,
            i.id AS intento_id, i.estado AS intento_estado, i.aciertos, i.total, i.iniciado_en, i.terminado_en,
            (SELECT COUNT(*) FROM evt_intento_preguntas ip JOIN evt_respuestas r ON r.intento_pregunta_id = ip.id
              WHERE ip.intento_id = i.id) AS respondidas,
            pj.nombre AS personaje, pj.url_original AS personaje_arte
       FROM evt_participantes p
       LEFT JOIN evt_intentos i ON i.participante_id = p.id AND i.estado IN ('en_curso','terminado')
       LEFT JOIN evt_participante_personaje pp ON pp.participante_id = p.id
       LEFT JOIN evt_personajes pj ON pj.id = pp.personaje_id
      WHERE p.evento_id = ? AND p.estado != 'excluido'
      ORDER BY p.nombre COLLATE NOCASE ASC`
  )
    .bind(evento.id)
    .all();
  const { results: niveles } = await env.DB.prepare(
    `SELECT id, nombre, aciertos_min, aciertos_max, orden FROM evt_niveles WHERE evento_id = ? ORDER BY orden ASC`
  )
    .bind(evento.id)
    .all();
  const { results: personajes } = await env.DB.prepare(
    `SELECT pj.nivel_id, pj.nombre, pj.artista, pj.url_original, pj.habilitado
       FROM evt_personajes pj JOIN evt_niveles n ON n.id = pj.nivel_id
      WHERE n.evento_id = ? ORDER BY pj.nombre COLLATE NOCASE ASC`
  )
    .bind(evento.id)
    .all();
  const nivelDe = (aciertos) => (niveles || []).find((n) => aciertos >= n.aciertos_min && aciertos <= n.aciertos_max);

  return {
    abierto: await quizActivado(env, evento),
    // Activado pero el evento aun no ha empezado: los jugadores no lo ven.
    espera_inicio: !ESTADOS_CON_QUIZ.includes(evento.estado),
    niveles: (niveles || []).map((n) => ({
      nombre: n.nombre,
      aciertos_min: n.aciertos_min,
      aciertos_max: n.aciertos_max,
      orden: n.orden,
      personajes: (personajes || [])
        .filter((p) => p.nivel_id === n.id)
        .map((p) => ({ nombre: p.nombre, artista: p.artista, arte: p.url_original, habilitado: p.habilitado === 1 })),
    })),
    jugadores: (results || []).map((f) => ({
      id: f.id,
      nombre: f.nombre,
      alias: f.alias,
      estado: f.intento_estado || "sin_empezar",
      respondidas: f.respondidas || 0,
      total: f.total || TOTAL,
      aciertos: f.intento_estado === "terminado" ? f.aciertos : null,
      duracion_ms: f.intento_estado === "terminado" ? msDeMarca(f.terminado_en) - msDeMarca(f.iniciado_en) : null,
      nivel: f.intento_estado === "terminado" && nivelDe(f.aciertos) ? nivelDe(f.aciertos).nombre : null,
      personaje: f.personaje || null,
      personaje_arte: f.personaje_arte || null,
    })),
  };
}

export async function reabrirQuiz(env, evento, participanteId) {
  const participante = await env.DB.prepare(`SELECT id, nombre FROM evt_participantes WHERE id = ? AND evento_id = ?`)
    .bind(participanteId, evento.id)
    .first();
  if (!participante) return error(404, "participante_ajeno", "Ese jugador no es de este evento.");
  const intento = await intentoVivo(env, participanteId);
  if (!intento) return error(409, "sin_quiz", "Ese jugador no tiene ningún quiz que reabrir.");
  const anterior = await personajeDe(env, participanteId);

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE evt_intentos SET estado = 'anulado', reabierto_por = 'admin', reabierto_en = ? WHERE id = ? AND estado IN ('en_curso','terminado')`
    ).bind(marcaMs(), intento.id),
    env.DB.prepare(`DELETE FROM evt_participante_personaje WHERE participante_id = ?`).bind(participanteId),
  ]);
  await auditar(env, {
    eventoId: evento.id,
    actor: "admin",
    accion: "quiz_reabierto",
    entidad: "intento",
    entidadId: intento.id,
    detalle: { participante: participanteId, estado: intento.estado, aciertos: intento.aciertos, personaje: anterior ? anterior.id : null },
  });
  return { ok: true };
}
