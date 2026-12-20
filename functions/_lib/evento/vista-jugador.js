// Lo que ve un jugador en su movil, calculado en servidor.
//
// Lo usan /api/evento/ronda y /api/evento/mi-estado. Esta ultima es la que
// consulta el movil en cada sondeo: devuelve todo en UNA peticion porque el
// plan gratuito de Cloudflare cuenta cada peticion a las Functions contra un
// cupo diario compartido de 100.000. Con tres endpoints por sondeo, 30 moviles
// lo agotarian en una jornada y la API del torneo se caeria.

import { eventoPorId } from "./db.js";
import { amistosoDeJugador } from "./amistosos.js";
import { torneoDe, estadoDelReloj, extensionesDe, clasificacionCacheada } from "./torneo-db.js";
import { hash32 } from "../torneo/rng.js";
import { estadoDeFoto } from "./fotos.js";
import { fotosMazoDe, MAX_FOTOS_MAZO } from "./mazos.js";
import { concursoParaJugador } from "./concurso.js";
import { FASES_CORTE, esFaseDeCorte, etiquetaDeRonda } from "./outbox.js";
import { clasificacionFinalDelEvento } from "./cuadro-db.js";
import { resumenDelQuiz } from "../quiz/quiz-db.js";
import { compartirRetrato } from "../retratos/retratos-db.js";

const TERMINADO = ["finalizado", "archivado"];

/**
 * Vista de la ronda en juego para un participante: mesa, rival, reloj y
 * estado del resultado, siempre en primera persona.
 */
export async function vistaDeRonda(env, participante, evento, torneo) {
  if (!torneo) return { ronda: null, mensaje: "El torneo todavia no ha empezado." };

  const ronda = await env.DB.prepare(
    `SELECT * FROM evt_rondas
      WHERE torneo_id = ? AND estado IN ('publicada','en_curso','pausada','esperando_resultados')
      ORDER BY numero DESC LIMIT 1`
  )
    .bind(torneo.id)
    .first();

  if (!ronda) {
    if (evento && TERMINADO.includes(evento.estado)) {
      return { ronda: null, mensaje: "El torneo ha terminado. ¡Gracias por jugar!" };
    }
    return { ronda: null, mensaje: "No hay ninguna ronda en juego ahora mismo." };
  }

  const emparejamiento = await env.DB.prepare(
    `SELECT e.*, pa.nombre AS nombre_a, pa.alias AS alias_a, pb.nombre AS nombre_b, pb.alias AS alias_b
       FROM evt_emparejamientos e
       JOIN evt_participantes pa ON pa.id = e.jugador_a_id
       LEFT JOIN evt_participantes pb ON pb.id = e.jugador_b_id
      WHERE e.ronda_id = ? AND e.anulado = 0 AND (e.jugador_a_id = ? OR e.jugador_b_id = ?)`
  )
    .bind(ronda.id, participante.id, participante.id)
    .first();

  const extras = await extensionesDe(env, ronda.id, emparejamiento ? emparejamiento.id : null);
  const reloj = estadoDelReloj(ronda, extras);
  const cabecera = {
    numero: ronda.numero,
    fase: ronda.fase,
    titulo: etiquetaDeRonda(ronda.numero, ronda.fase),
    estado: ronda.estado,
    total_suizas: torneo.rondas_suizas,
  };

  if (!emparejamiento) {
    let mensaje = "No estas emparejado en esta ronda. Si crees que es un error, avisa al organizador.";
    if (esFaseDeCorte(ronda.fase)) {
      // En el corte solo juegan unos pocos: lo normal es no tener mesa.
      const enElCuadro = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM evt_emparejamientos e JOIN evt_rondas r ON r.id = e.ronda_id
          WHERE r.torneo_id = ? AND r.fase != 'suizo' AND r.estado != 'propuesta' AND e.anulado = 0
            AND (e.jugador_a_id = ? OR e.jugador_b_id = ?)`
      )
        .bind(torneo.id, participante.id, participante.id)
        .first();
      const seJuega = FASES_CORTE[ronda.fase].seJuega;
      mensaje =
        enElCuadro && enElCuadro.n > 0
          ? `Has quedado fuera del cuadro. Ahora ${seJuega}.`
          : `Ahora ${seJuega} entre los mejores del suizo. Tu torneo ha terminado: ¡gracias por jugar!`;
    }
    return {
      ronda: cabecera,
      emparejamiento: null,
      reloj,
      mensaje,
      amistoso: await amistosoDeJugador(env, ronda.id, participante.id),
    };
  }

  const soyA = emparejamiento.jugador_a_id === participante.id;

  if (emparejamiento.es_bye) {
    return {
      ronda: cabecera,
      emparejamiento: { id: emparejamiento.id, bye: true, mesa: null, rival: null, mis_puntos: emparejamiento.puntos_a },
      reloj,
      resultado: { estado: "bye", texto: "Descansas esta ronda. Se te anota victoria 2-0 y 3 puntos." },
      amistoso: await amistosoDeJugador(env, ronda.id, participante.id),
    };
  }

  const rival = soyA
    ? { id: emparejamiento.jugador_b_id, nombre: emparejamiento.nombre_b, alias: emparejamiento.alias_b, puntos: emparejamiento.puntos_b }
    : { id: emparejamiento.jugador_a_id, nombre: emparejamiento.nombre_a, alias: emparejamiento.alias_a, puntos: emparejamiento.puntos_a };

  const oficial = await env.DB.prepare(
    `SELECT juegos_a, juegos_b, juegos_empatados, estado, version FROM evt_resultados
      WHERE emparejamiento_id = ? AND vigente = 1`
  )
    .bind(emparejamiento.id)
    .first();

  const propuesta = await env.DB.prepare(
    `SELECT id, propuesto_por, juegos_a, juegos_b, juegos_empatados, creado_en FROM evt_resultados_propuestos
      WHERE emparejamiento_id = ? AND estado = 'pendiente'`
  )
    .bind(emparejamiento.id)
    .first();

  return {
    ronda: cabecera,
    emparejamiento: {
      id: emparejamiento.id,
      bye: false,
      mesa: emparejamiento.mesa,
      soy_jugador_a: soyA,
      mis_puntos: soyA ? emparejamiento.puntos_a : emparejamiento.puntos_b,
      rival,
      repeticiones: emparejamiento.repeticiones,
    },
    reloj,
    resultado: estadoDelResultado({ oficial, propuesta, soyA, participanteId: participante.id }),
    // El que gana porque su rival no ha podido venir se queda sin jugar: aqui
    // ve con quien echa la partida amistosa mientras tanto.
    amistoso: await amistosoDeJugador(env, ronda.id, participante.id),
  };
}

// Traduce el estado interno (jugador A y B) a la perspectiva de quien pregunta.
function estadoDelResultado({ oficial, propuesta, soyA, participanteId }) {
  if (oficial && oficial.estado === "confirmado") {
    return {
      estado: "confirmado",
      mis_juegos: soyA ? oficial.juegos_a : oficial.juegos_b,
      juegos_rival: soyA ? oficial.juegos_b : oficial.juegos_a,
      juegos_empatados: oficial.juegos_empatados,
      texto: "Resultado confirmado por ambos.",
    };
  }

  if (oficial && oficial.estado === "en_disputa") {
    return {
      estado: "en_disputa",
      mis_juegos: soyA ? oficial.juegos_a : oficial.juegos_b,
      juegos_rival: soyA ? oficial.juegos_b : oficial.juegos_a,
      texto: "Hay desacuerdo con el resultado. El organizador tiene que resolverlo.",
    };
  }

  if (oficial && oficial.estado === "anulado") {
    return { estado: "anulado", texto: "El organizador ha anulado esta mesa." };
  }

  if (propuesta) {
    const loPropuseYo = propuesta.propuesto_por === participanteId;
    return {
      estado: loPropuseYo ? "esperando_rival" : "debes_confirmar",
      propuesta_id: propuesta.id,
      mis_juegos: soyA ? propuesta.juegos_a : propuesta.juegos_b,
      juegos_rival: soyA ? propuesta.juegos_b : propuesta.juegos_a,
      juegos_empatados: propuesta.juegos_empatados,
      texto: loPropuseYo
        ? "Enviado. Falta que tu rival lo confirme."
        : "Tu rival ha comunicado el resultado. Confirmalo o rechazalo.",
    };
  }

  return { estado: "pendiente", texto: "Cuando termineis, uno de los dos comunica el resultado." };
}

/**
 * Estado completo del jugador en una sola lectura: identidad, evento, ronda,
 * posicion y un numero de version.
 *
 * La version cambia cuando cambia algo que el jugador deberia notar (le
 * emparejan, su rival comunica un resultado, se confirma, cambia la ronda).
 * El movil la compara con la anterior para avisar sin tener que interpretar
 * todos los campos.
 */
export async function estadoDelJugador(env, participante) {
  const evento = await eventoPorId(env, participante.eventoId);
  const torneo = evento ? await torneoDe(env, evento.id) : null;
  const vista = await vistaDeRonda(env, participante, evento, torneo);

  let posicion = null;
  let totalJugadores = null;
  let clasificacionVisible = false;
  let clasificacionFinal = null;
  if (evento && torneo) {
    const filas = await clasificacionCacheada(env, evento, torneo);
    const mia = filas.find((f) => f.id === participante.id);
    totalJugadores = filas.length;
    clasificacionVisible = torneo.clasificacion_visible === 1;

    // Terminado el torneo, todos ven la clasificacion final (tambien sale en el
    // grupo). La opcion de ocultar solo afecta a la provisional.
    if (TERMINADO.includes(evento.estado)) {
      const final = await clasificacionFinalDelEvento(env, evento, torneo, filas);
      clasificacionFinal = final.map((f) => ({
        posicion: f.posicion,
        nombre: f.nombre,
        alias: f.alias,
        puntos: f.puntos,
        retirado: f.retirado,
        fase: f.fase,
        soy_yo: f.id === participante.id,
      }));
    }

    if (mia) {
      const miFinal = clasificacionFinal ? clasificacionFinal.find((f) => f.soy_yo) : null;
      posicion = {
        // Si el organizador oculta la clasificacion, el jugador sigue viendo sus
        // puntos pero no su puesto, que revelaria la tabla por deduccion.
        posicion: miFinal ? miFinal.posicion : clasificacionVisible ? mia.posicion : null,
        final: Boolean(miFinal),
        puntos: mia.puntos,
        victorias: mia.victorias,
        empates: mia.empates,
        derrotas: mia.derrotas,
        byes: mia.byes,
      };
    }
  }

  const huella = [
    evento ? evento.estado : "",
    vista.ronda ? `${vista.ronda.numero}:${vista.ronda.estado}` : "",
    vista.emparejamiento ? `${vista.emparejamiento.id}` : "",
    vista.resultado ? `${vista.resultado.estado}:${vista.resultado.propuesta_id || ""}:${vista.resultado.mis_juegos ?? ""}-${vista.resultado.juegos_rival ?? ""}` : "",
    posicion ? `${posicion.puntos}${posicion.final ? `:${posicion.posicion}` : ""}` : "",
  ].join("|");

  return {
    version: hash32(huella).toString(36),
    participante: { id: participante.id, nombre: participante.nombre, alias: participante.alias, estado: participante.estado },
    evento: evento
      ? { id: evento.id, nombre: evento.nombre, estado: evento.estado, fecha: evento.fecha, direccion: evento.direccion, zona_horaria: evento.zona_horaria }
      : null,
    ...vista,
    posicion,
    total_jugadores: totalJugadores,
    clasificacion_visible: clasificacionVisible,
    clasificacion_final: clasificacionFinal,
    // Su foto para el photocall: null (no hay), pendiente_validacion, valida o
    // rechazada. Solo el estado; la imagen se pide aparte (/api/evento/mi-foto).
    foto: await estadoDeFoto(env, participante.id),
    // Si acepto que su retrato de Shandalar salga en el grupo de WhatsApp.
    compartir_retrato: await compartirRetrato(env, participante.id),
    // Fotos de su mazo (sin bytes: cada imagen se pide en /api/evento/mis-mazos/:id).
    // Pasan a la galeria de la web cuando termina el evento.
    ...(await fotosMazoParaVista(env, participante.id)),
    // Concurso de mazo original: null si este evento no lo tiene. Sus fotos son
    // privadas (solo las ve la organizacion).
    concurso: await concursoParaVista(env, participante),
    // Resumen del quiz para la pantalla principal; el quiz se juega aparte
    // (/api/evento/quiz).
    quiz: await resumenDelQuiz(env, participante, evento),
    // Pista para el movil: cuanto esperar antes de volver a preguntar. Mas
    // rapido solo mientras hay un resultado a medio confirmar.
    sondeo_segundos: intervaloRecomendado(vista),
    servidor_ahora: new Date().toISOString(),
  };
}

// Sin la migracion 004 la tabla no existe: la pantalla del jugador no puede
// romperse por eso. Sin el campo, el movil no ensena la tarjeta de los mazos.
async function fotosMazoParaVista(env, participanteId) {
  try {
    return { fotos_mazo: await fotosMazoDe(env, participanteId), max_fotos_mazo: MAX_FOTOS_MAZO };
  } catch {
    return {};
  }
}

// Igual que las fotos del mazo: sin la migracion 006 no hay concurso.
async function concursoParaVista(env, participante) {
  try {
    return await concursoParaJugador(env, participante);
  } catch {
    return null;
  }
}

// Solo se acelera para quien ESPERA la confirmacion del rival: quien tiene que
// confirmar ya esta mirando la pantalla, y pedir mas a menudo no le ayuda.
// Quien ya tiene su mesa cerrada (resultado confirmado o bye) solo espera la
// ronda siguiente: cada 60 s. Ver docs/LIMITES-Y-RENDIMIENTO.md.
export function intervaloRecomendado(vista) {
  const estado = vista && vista.resultado ? vista.resultado.estado : null;
  if (estado === "esperando_rival") return 10;
  if (estado === "confirmado" || (vista && vista.emparejamiento && vista.emparejamiento.bye)) return 60;
  if (vista && vista.ronda && ["publicada", "en_curso", "pausada", "esperando_resultados"].includes(vista.ronda.estado)) {
    return 30;
  }
  return 60;
}
