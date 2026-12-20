// Mensajes de salida hacia WhatsApp: plantillas, claves de idempotencia y
// politica de reintentos.
//
// Modulo puro, sin base de datos: se prueba aislado en tests/evento/.
//
// El servidor publico SOLO crea mensajes pendientes en evt_outbox. Nunca conoce
// la sesion, las cookies ni las credenciales de WhatsApp: quien envia es el
// agente local del portatil, que reclama los mensajes por HTTPS.
//
// El texto de sabor es determinista (no se llama a ningun modelo generativo
// durante el torneo), respetuoso y desactivable.

import { hashParts } from "../torneo/rng.js";

// Plantillas iniciales del encargo. Editables desde el panel: se guardan en
// evt_ajustes con la clave whatsapp_plantillas y sustituyen a estas.
export const PLANTILLAS_POR_DEFECTO = {
  resultado: "Ronda {round_number} - Mesa {table_number}\n{player_a_name} {player_a_games}-{player_b_games} {player_b_name}\n{flavour_text}",
  inicio_ronda: "Comienza la ronda {round_number} de {swiss_rounds}.\nTiempo: {round_minutes} minutos.",
  aviso_tiempo: "{round_label}: {time_left}.{pending_text}",
  fin_tiempo: "{round_label}: ¡se acabó el tiempo!{pending_text}",
  emparejamientos: "Emparejamientos de la ronda {round_number}\n{pairings}",
  // Corte final (cuartos, semifinales y final).
  resultado_corte: "{match_label}\n{player_a_name} {player_a_games}-{player_b_games} {player_b_name}\n{advance_text}\n{flavour_text}",
  inicio_corte: "{phase_start}.\nTiempo: {round_minutes} minutos.",
  emparejamientos_corte: "{phase_title} del Top {cut_size}\n{pairings}",
  clasificacion_final: "Clasificación final de {event_name}\n{ranking}",
  // Al terminar el quiz, la cronica epica del jugador.
  quiz_resultado: "{chronicle_title} · {level}\n{chronicle}",
  // Pie de la imagen del retrato. Corto: WhatsApp recorta los largos con
  // "Leer mas" y la extension reconoce el mensaje enviado por este texto.
  retrato: "Retrato de Shandalar: {player_name} como {character}",
};

// Como se nombra cada fase del corte en los mensajes y en las pantallas.
export const FASES_CORTE = {
  cuartos: { titulo: "Cuartos de final", comienza: "Comienzan los cuartos de final", pasaA: "pasa a semifinales", seJuega: "se juegan los cuartos de final", puesto: "cuartofinalista" },
  semifinales: { titulo: "Semifinales", comienza: "Comienzan las semifinales", pasaA: "pasa a la final", seJuega: "se juegan las semifinales", puesto: "semifinalista" },
  final: { titulo: "Final", comienza: "Comienza la final", pasaA: null, seJuega: "se juega la final", puesto: "finalista" },
};

export function esFaseDeCorte(fase) {
  return Object.prototype.hasOwnProperty.call(FASES_CORTE, fase);
}

/** "Ronda 3" en el suizo; "Semifinales" o "Final" en el corte. */
export function etiquetaDeRonda(numero, fase) {
  return esFaseDeCorte(fase) ? FASES_CORTE[fase].titulo : `Ronda ${numero}`;
}

export const MAX_INTENTOS = 5;

// Espera antes de cada reintento, en segundos. Crece para no machacar a
// WhatsApp si hay un problema de conexion, pero con tope para que un mensaje
// no se quede horas atascado en pleno torneo.
const ESPERAS_SEGUNDOS = [30, 60, 120, 300, 600];

export function segundosHastaReintento(intentos) {
  const i = Math.max(0, Math.min(intentos - 1, ESPERAS_SEGUNDOS.length - 1));
  return ESPERAS_SEGUNDOS[i];
}

// Mientras el agente tiene reclamado un mensaje, nadie mas puede cogerlo. Si el
// agente muere sin informar, el mensaje vuelve a estar disponible al vencer.
export const SEGUNDOS_DE_LEASE = 180;

/**
 * Sustituye {marcadores} por valores. Los marcadores desconocidos quedan
 * vacios.
 *
 * Una linea que SOLO contenia marcadores y queda vacia se elimina: asi un texto
 * de sabor desactivado no deja un hueco. Las lineas en blanco que el
 * organizador puso a proposito en la plantilla se respetan.
 */
export function renderizar(plantilla, datos) {
  return String(plantilla || "")
    .split("\n")
    .map((linea) => {
      const soloMarcadores = /^\s*(\{[a-z_]+\}\s*)+$/.test(linea);
      const resultado = linea.replace(/\{([a-z_]+)\}/g, (_, clave) => {
        const valor = datos[clave];
        return valor === undefined || valor === null ? "" : String(valor);
      });
      if (soloMarcadores && resultado.trim() === "") return null;
      return resultado.replace(/\s+$/, "");
    })
    .filter((linea) => linea !== null)
    .join("\n")
    .trim();
}

export function plantillasDe(config) {
  const propias = config && typeof config.whatsapp_plantillas === "object" ? config.whatsapp_plantillas : {};
  return { ...PLANTILLAS_POR_DEFECTO, ...propias };
}

// ---------------------------------------------------------------------
//  Claves de idempotencia estables
// ---------------------------------------------------------------------
// Una misma clave nunca produce dos envios. Cambia solo cuando el mensaje es
// realmente otro: una correccion (nueva version), otro inicio de reloj, otro
// emparejamiento tras re-emparejar.

export function claveResultado(resultadoId, version) {
  return `match-result:${resultadoId}:v${version}`;
}

export function claveInicioRonda(rondaId, iniciadaEn) {
  return `round-start:${rondaId}:${String(iniciadaEn).replace(/[^0-9]/g, "")}`;
}

export function claveEmparejamientos(rondaId, generacion) {
  return `pairings:${rondaId}:g${generacion}`;
}

export function claveAviso(id) {
  return `notice:${id}`;
}

// Un aviso automatico de tiempo por ronda, minutos extra concedidos y minuto
// anunciado: si se amplia la ronda, los hitos vuelven a avisarse.
export function claveAvisoTiempo(rondaId, extensionMinutos, minuto) {
  return `time:${rondaId}:e${extensionMinutos}:m${minuto}`;
}

export function leerClaveAvisoTiempo(clave) {
  const partes = /^time:([^:]+):e(-?\d+):m(\d+)$/.exec(String(clave || ""));
  return partes ? { rondaId: partes[1], extension: Number(partes[2]), minuto: Number(partes[3]) } : null;
}

// La clasificacion final sale sola una vez por evento. Si el organizador la
// vuelve a publicar a mano (por ejemplo, tras corregir la final), lleva sufijo.
export function claveClasificacionFinal(eventoId, sufijo = null) {
  return sufijo ? `final-ranking:${eventoId}:${sufijo}` : `final-ranking:${eventoId}`;
}

// La cronica del quiz sale una vez por intento (reabrir el quiz es otro intento).
export function claveResultadoQuiz(intentoId) {
  return `quiz-result:${intentoId}`;
}

// Cada imagen de retrato se publica una vez. Volver a mandarla a mano lleva sufijo.
export function claveRetrato(imagenId, sufijo = null) {
  return sufijo ? `portrait:${imagenId}:${sufijo}` : `portrait:${imagenId}`;
}

// ---------------------------------------------------------------------
//  Constructores de mensajes
// ---------------------------------------------------------------------

export function mensajeResultado(config, datos) {
  const sabor = config && config.whatsapp_sabor === false ? "" : textoDeSabor(datos);
  const comunes = {
    round_number: datos.ronda,
    round_label: etiquetaDeRonda(datos.ronda, datos.fase),
    table_number: datos.mesa,
    player_a_name: datos.nombreA,
    player_b_name: datos.nombreB,
    player_a_games: datos.juegosA,
    player_b_games: datos.juegosB,
    flavour_text: sabor,
  };
  if (!esFaseDeCorte(datos.fase)) return renderizar(plantillasDe(config).resultado, comunes);

  // En el corte no hay empates: el marcador dice quien sigue.
  const fase = FASES_CORTE[datos.fase];
  const juegosA = Number(datos.juegosA) || 0;
  const juegosB = Number(datos.juegosB) || 0;
  const ganador = juegosA > juegosB ? datos.nombreA : juegosB > juegosA ? datos.nombreB : null;
  let avance = "";
  if (ganador) avance = fase.pasaA ? `${ganador} ${fase.pasaA}.` : `¡${ganador} gana el torneo!`;
  return renderizar(plantillasDe(config).resultado_corte, {
    ...comunes,
    phase_title: fase.titulo,
    // La final es una sola mesa: basta con decir "Final".
    match_label: datos.fase === "final" ? fase.titulo : `${fase.titulo} - Mesa ${datos.mesa}`,
    winner_name: ganador,
    advance_text: avance,
  });
}

export function mensajeInicioRonda(config, datos) {
  if (esFaseDeCorte(datos.fase)) {
    const fase = FASES_CORTE[datos.fase];
    return renderizar(plantillasDe(config).inicio_corte, {
      round_number: datos.ronda,
      round_label: fase.titulo,
      phase_title: fase.titulo,
      phase_start: fase.comienza,
      round_minutes: datos.minutos,
    });
  }
  return renderizar(plantillasDe(config).inicio_ronda, {
    round_number: datos.ronda,
    round_label: etiquetaDeRonda(datos.ronda, datos.fase),
    swiss_rounds: datos.rondasSuizas,
    round_minutes: datos.minutos,
  });
}

export function mensajeAvisoTiempo(config, datos) {
  const minutos = Math.max(0, Math.round(Number(datos.minutos) || 0));
  return renderizar(plantillasDe(config).aviso_tiempo, {
    round_number: datos.ronda,
    round_label: etiquetaDeRonda(datos.ronda, datos.fase),
    minutes: minutos,
    time_left: minutos === 1 ? "queda 1 minuto" : `quedan ${minutos} minutos`,
    pending_tables: datos.mesasPendientes,
    pending_text: textoMesasPendientes(datos.mesasPendientes),
  });
}

export function mensajeFinTiempo(config, datos) {
  return renderizar(plantillasDe(config).fin_tiempo, {
    round_number: datos.ronda,
    round_label: etiquetaDeRonda(datos.ronda, datos.fase),
    pending_tables: datos.mesasPendientes,
    pending_text: textoMesasPendientes(datos.mesasPendientes),
  });
}

// Puestos que se listan en el grupo. Un mensaje largo sale en WhatsApp Web
// recortado con "Leer mas" y la extension no lo reconoceria como enviado; la
// clasificacion completa esta en la pagina de cada jugador. Con 10 cabe
// siempre el cuadro entero (como mucho, Top 8).
export const PUESTOS_EN_EL_GRUPO = 10;

/**
 * Clasificacion final para el grupo. `filas` sale de clasificacionFinal (motor):
 * primero el cuadro y despues el resto por su puesto en el suizo.
 */
export function mensajeClasificacionFinal(config, datos) {
  const filas = datos.filas || [];
  const maximo = Number(datos.maximo) || PUESTOS_EN_EL_GRUPO;
  const lineas = filas.slice(0, maximo).map((f) => {
    const nombre = f.alias || f.nombre;
    let detalle;
    if (f.fase === "campeon") detalle = "gana el torneo";
    else if (esFaseDeCorte(f.fase)) detalle = FASES_CORTE[f.fase].puesto;
    else detalle = Number(f.puntos) === 1 ? "1 pt" : `${Number(f.puntos) || 0} pts`;
    return `${f.posicion}. ${nombre} · ${detalle}${f.retirado ? " · baja" : ""}`;
  });
  if (filas.length > maximo) {
    lineas.push(`Y ${filas.length - maximo} más: la clasificación completa está en vuestra página del torneo.`);
  }
  return renderizar(plantillasDe(config).clasificacion_final, {
    event_name: datos.evento,
    ranking: lineas.join("\n"),
  });
}

/**
 * Cronica del quiz para el grupo.
 * @param datos { jugador, aciertos, total, tiempo, nivel, personaje, cronica: { titulo, texto } }
 */
export function mensajeResultadoQuiz(config, datos) {
  if (!datos.cronica || !datos.cronica.texto) return "";
  return renderizar(plantillasDe(config).quiz_resultado, {
    player_name: datos.jugador,
    score: datos.aciertos,
    total: datos.total,
    time: datos.tiempo,
    level: datos.nivel,
    character: datos.personaje,
    chronicle_title: datos.cronica.titulo,
    chronicle: datos.cronica.texto,
  })
    // Sin nivel, la primera linea no debe quedarse con el separador colgando.
    .replace(/ ·[ \t]*(\n|$)/, "$1");
}

/** Pie de la imagen del retrato. */
export function mensajeRetrato(config, datos) {
  return renderizar(plantillasDe(config).retrato, {
    player_name: datos.jugador,
    character: datos.personaje,
    level: datos.nivel,
  });
}

function textoMesasPendientes(n) {
  const mesas = Number(n) || 0;
  if (mesas <= 0) return "";
  return mesas === 1 ? " Falta el resultado de 1 mesa." : ` Faltan resultados de ${mesas} mesas.`;
}

export function mensajeEmparejamientos(config, datos) {
  if (esFaseDeCorte(datos.fase)) {
    // En el corte se indica el puesto de cada uno en el suizo: "Ana (1.º)".
    const conSemilla = (nombre, semilla) => (semilla ? `${nombre} (${semilla}.º)` : nombre);
    const lineas = datos.mesas.map((m) => `Mesa ${m.mesa}: ${conSemilla(m.nombreA, m.semillaA)} - ${conSemilla(m.nombreB, m.semillaB)}`);
    const fase = FASES_CORTE[datos.fase];
    return renderizar(plantillasDe(config).emparejamientos_corte, {
      round_number: datos.ronda,
      round_label: fase.titulo,
      phase_title: fase.titulo,
      cut_size: datos.plazas,
      pairings: lineas.join("\n"),
    });
  }
  const lineas = datos.mesas.map((m) =>
    m.bye ? `Bye: ${m.nombreA}` : `Mesa ${m.mesa}: ${m.nombreA} - ${m.nombreB}`
  );
  return renderizar(plantillasDe(config).emparejamientos, {
    round_number: datos.ronda,
    pairings: lineas.join("\n"),
  });
}

/**
 * Texto de sabor que relaciona los personajes del quiz. Determinista: el
 * mismo resultado produce siempre la misma frase. Solo aparece si los dos
 * jugadores tienen personaje asignado.
 */
export function textoDeSabor(datos) {
  const a = datos.personajeA;
  const b = datos.personajeB;
  if (!a || !b) return "";

  const juegosA = Number(datos.juegosA) || 0;
  const juegosB = Number(datos.juegosB) || 0;
  const semilla = hashParts("sabor", datos.ronda, datos.mesa, a, b);

  if (juegosA === juegosB) {
    const empates = [
      `${a} y ${b} se miden sin que ninguno ceda terreno.`,
      `Ni ${a} ni ${b} logran imponerse esta vez.`,
      `${a} y ${b} se separan con honores repartidos.`,
    ];
    return empates[semilla % empates.length];
  }

  const ganador = juegosA > juegosB ? a : b;
  const perdedor = juegosA > juegosB ? b : a;
  const victorias = [
    `${ganador} se impone a ${perdedor}.`,
    `${ganador} gana el duelo frente a ${perdedor}.`,
    `La mesa es para ${ganador}; ${perdedor} vendera cara su revancha.`,
  ];
  return victorias[semilla % victorias.length];
}
