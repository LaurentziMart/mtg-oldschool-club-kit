// Generacion de emparejamientos suizos.
//
// Traduce las reglas del torneo a costes numericos y delega la optimizacion en
// emparejamiento-optimo.js. Modulo puro y determinista: con los mismos
// participantes, las mismas partidas y la misma semilla devuelve exactamente
// el mismo resultado, lo que permite auditar una ronda a posteriori.
//
// Jerarquia de costes (cada nivel domina por completo al siguiente):
//
//   1e9   repetir emparejamiento (rematch)        -> se evita siempre que exista alternativa
//   1e9   segundo bye para la misma persona       -> igual de prohibitivo
//   5e6   punto de mas del jugador que recibe bye -> el bye baja hacia la cola
//   1e6   (diferencia de puntos)^2                -> minimiza saltos de grupo
//   1e5   float repetido en la misma direccion    -> equilibra arriba/abajo
//   <1e3  ruido determinista                      -> desempata costes identicos

import { calcularClasificacion, REGLAS } from "./clasificacion.js";
import { emparejarCosteMinimo } from "./emparejamiento-optimo.js";
import { hashParts, jitter, JITTER_RANGE } from "./rng.js";

export const COSTES = {
  repeticion: 1e9,
  byeRepetido: 1e9,
  byePorPunto: 5e6,
  porDiferenciaPuntos: 1e6,
  floatRepetido: 1e5,
};

// Nodo virtual que representa "descansar". Emparejarse con el = recibir bye.
export const NODO_BYE = "__BYE__";

// Reconstruye, ronda a ronda, quien se enfrento a quien, quien descanso y en
// que direccion floto cada jugador. Se deriva del historial real en lugar de
// almacenarse aparte, para que no puedan desincronizarse.
export function analizarHistorial(participantes, partidas, opciones = {}) {
  const reglas = { ...REGLAS, ...(opciones.reglas || {}) };
  const enfrentamientos = new Map(); // "idA|idB" -> veces
  const byes = new Map(); // id -> veces
  const floatsArriba = new Map();
  const floatsAbajo = new Map();
  // Puntos acumulados ronda a ronda. Se calculan aqui de forma incremental en
  // lugar de reconstruir la clasificacion completa en cada ronda: para decidir
  // floats solo hacen falta puntos de partida, no los desempates, y el runtime
  // de Cloudflare limita mucho la CPU por peticion.
  const puntosPrevios = new Map();

  for (const p of participantes) {
    byes.set(p.id, 0);
    floatsArriba.set(p.id, 0);
    floatsAbajo.set(p.id, 0);
    puntosPrevios.set(p.id, 0);
  }

  const porRonda = new Map();
  for (const partida of partidas) {
    if (!porRonda.has(partida.ronda)) porRonda.set(partida.ronda, []);
    porRonda.get(partida.ronda).push(partida);
  }
  const rondas = [...porRonda.keys()].sort((a, b) => a - b);

  for (const ronda of rondas) {
    for (const partida of porRonda.get(ronda)) {
      if (partida.bye) {
        byes.set(partida.jugadorA, (byes.get(partida.jugadorA) || 0) + 1);
        continue;
      }
      const clave = claveEnfrentamiento(partida.jugadorA, partida.jugadorB);
      enfrentamientos.set(clave, (enfrentamientos.get(clave) || 0) + 1);

      const pa = puntosPrevios.get(partida.jugadorA) || 0;
      const pb = puntosPrevios.get(partida.jugadorB) || 0;
      if (pa > pb) {
        floatsAbajo.set(partida.jugadorA, (floatsAbajo.get(partida.jugadorA) || 0) + 1);
        floatsArriba.set(partida.jugadorB, (floatsArriba.get(partida.jugadorB) || 0) + 1);
      } else if (pb > pa) {
        floatsAbajo.set(partida.jugadorB, (floatsAbajo.get(partida.jugadorB) || 0) + 1);
        floatsArriba.set(partida.jugadorA, (floatsArriba.get(partida.jugadorA) || 0) + 1);
      }
    }

    // Una vez procesada la ronda, se suman sus puntos: la siguiente iteracion
    // vera los puntos con los que se emparejo la ronda siguiente.
    for (const partida of porRonda.get(ronda)) {
      if (partida.bye) {
        sumarPuntos(puntosPrevios, partida.jugadorA, reglas.puntosVictoria);
        continue;
      }
      const ja = Number(partida.juegosA) || 0;
      const jb = Number(partida.juegosB) || 0;
      if (ja > jb) sumarPuntos(puntosPrevios, partida.jugadorA, reglas.puntosVictoria);
      else if (jb > ja) sumarPuntos(puntosPrevios, partida.jugadorB, reglas.puntosVictoria);
      else {
        sumarPuntos(puntosPrevios, partida.jugadorA, reglas.puntosEmpate);
        sumarPuntos(puntosPrevios, partida.jugadorB, reglas.puntosEmpate);
      }
    }
  }

  return { enfrentamientos, byes, floatsArriba, floatsAbajo };
}

export function claveEnfrentamiento(a, b) {
  return String(a) < String(b) ? `${a}|${b}` : `${b}|${a}`;
}

function sumarPuntos(mapa, id, puntos) {
  mapa.set(id, (mapa.get(id) || 0) + puntos);
}

/**
 * Genera los emparejamientos de una ronda.
 *
 * @param {Object} entrada
 *   participantes  [{ id, nombre, alias?, retirado? }]
 *   partidas       partidas confirmadas de rondas anteriores
 *   ronda          numero de la ronda a generar (1..n)
 *   semilla        semilla persistida del torneo
 * @returns {Object} propuesta de ronda, sin publicar
 */
export function generarRonda({ participantes, partidas = [], ronda, semilla, reglas, mesasFijas = {} }) {
  if (!ronda || ronda < 1) throw new Error("Numero de ronda invalido");
  const semillaRonda = `${semilla || "sin-semilla"}:r${ronda}`;

  const activos = participantes.filter((p) => !p.retirado);
  const avisos = [];

  if (activos.length < 2) {
    return {
      ronda,
      emparejamientos: [],
      avisos: [{ tipo: "sin_jugadores", mensaje: "No hay suficientes jugadores activos para emparejar." }],
      requiereConfirmacion: false,
      exacto: true,
      coste: 0,
      algoritmo: "ninguno",
    };
  }

  const historial = analizarHistorial(participantes, partidas, { semilla, reglas });
  const clasificacion = calcularClasificacion(participantes, partidas, { semilla, reglas });
  const puntos = new Map(clasificacion.map((f) => [f.id, f.puntos]));

  const ids = activos.map((p) => p.id);
  const hayBye = ids.length % 2 === 1;
  const nodos = hayBye ? [...ids, NODO_BYE] : ids;

  const coste = (a, b) => costeDePareja(a, b, { historial, puntos, semilla: semillaRonda });
  const solucion = emparejarCosteMinimo(nodos, coste);

  if (!solucion.exacto) {
    avisos.push({
      tipo: "busqueda_incompleta",
      mensaje:
        "La busqueda de emparejamiento agoto el presupuesto de calculo y el resultado puede no ser optimo. Revisa la propuesta antes de publicar.",
    });
  }

  const emparejamientos = [];
  for (const [x, y] of solucion.parejas) {
    if (x === NODO_BYE || y === NODO_BYE) {
      const jugador = x === NODO_BYE ? y : x;
      emparejamientos.push({
        bye: true,
        jugadorA: jugador,
        jugadorB: null,
        puntosA: puntos.get(jugador) || 0,
        puntosB: null,
        repeticiones: 0,
        float: null,
      });
      continue;
    }

    const pa = puntos.get(x) || 0;
    const pb = puntos.get(y) || 0;
    // A es siempre el de mas puntos; con puntos iguales, decide un hash
    // estable para no colocar siempre al mismo jugador en el mismo lado.
    let jugadorA = x;
    let jugadorB = y;
    if (pb > pa || (pb === pa && hashParts(semillaRonda, x) > hashParts(semillaRonda, y))) {
      jugadorA = y;
      jugadorB = x;
    }

    const puntosA = puntos.get(jugadorA) || 0;
    const puntosB = puntos.get(jugadorB) || 0;
    emparejamientos.push({
      bye: false,
      jugadorA,
      jugadorB,
      puntosA,
      puntosB,
      repeticiones: historial.enfrentamientos.get(claveEnfrentamiento(jugadorA, jugadorB)) || 0,
      float: puntosA === puntosB ? null : { arriba: jugadorB, abajo: jugadorA, diferencia: puntosA - puntosB },
    });
  }

  // Mesas al azar en cada ronda (estable: la misma semilla da las mismas),
  // salvo los jugadores con mesa fija (el organizador que no se mueve, alguien
  // con problemas de movilidad...): su partida va siempre a su mesa y su rival
  // de esa ronda se sienta con el. Las demas ocupan los numeros libres desde
  // el 1. El bye va al final.
  const fijaDe = (id) => {
    const n = Number(mesasFijas && mesasFijas[id]);
    return Number.isInteger(n) && n > 0 ? n : null;
  };
  const sorteo = (m) => hashParts(semillaRonda, "mesa", [m.jugadorA, m.jugadorB].sort().join("|"));
  emparejamientos.sort((m1, m2) => {
    if (m1.bye !== m2.bye) return m1.bye ? 1 : -1;
    return sorteo(m1) - sorteo(m2) || String(m1.jugadorA).localeCompare(String(m2.jugadorA));
  });

  const ocupadas = new Set();
  for (const m of emparejamientos) {
    if (m.bye) continue;
    const a = fijaDe(m.jugadorA);
    const b = fijaDe(m.jugadorB);
    // Si los dos tienen mesa fija y se enfrentan, se queda la mas baja.
    const deseada = [a, b].filter(Boolean).sort((x, y) => x - y)[0] || null;
    if (!deseada) continue;
    if (ocupadas.has(deseada)) {
      avisos.push({
        tipo: "mesa_fija",
        mensaje: `${nombreDe(participantes, m.jugadorA)} - ${nombreDe(participantes, m.jugadorB)}: la mesa fija ${deseada} ya la ocupa otra partida con mesa fija. Se les asigna otra mesa.`,
        jugadorA: m.jugadorA,
        jugadorB: m.jugadorB,
      });
      continue;
    }
    if (a && b && a !== b) {
      avisos.push({
        tipo: "mesa_fija",
        mensaje: `${nombreDe(participantes, m.jugadorA)} (mesa ${a}) y ${nombreDe(participantes, m.jugadorB)} (mesa ${b}) tienen mesa fija y se enfrentan: juegan en la ${deseada}.`,
        jugadorA: m.jugadorA,
        jugadorB: m.jugadorB,
      });
    }
    m.mesa = deseada;
    ocupadas.add(deseada);
  }
  let libre = 0;
  for (const m of emparejamientos) {
    if (m.bye) m.mesa = null;
    else if (!m.mesa) {
      do libre++;
      while (ocupadas.has(libre));
      m.mesa = libre;
    }
    m.ronda = ronda;
  }
  emparejamientos.sort((m1, m2) => (m1.bye ? Infinity : m1.mesa) - (m2.bye ? Infinity : m2.mesa));

  // Avisos que el organizador debe ver ANTES de publicar.
  const repetidos = emparejamientos.filter((m) => m.repeticiones > 0);
  for (const m of repetidos) {
    avisos.push({
      tipo: "rematch",
      mensaje: `Mesa ${m.mesa}: ${nombreDe(participantes, m.jugadorA)} y ${nombreDe(participantes, m.jugadorB)} ya se enfrentaron ${m.repeticiones} vez/veces. No existe alternativa sin repeticion.`,
      jugadorA: m.jugadorA,
      jugadorB: m.jugadorB,
    });
  }

  const conBye = emparejamientos.find((m) => m.bye);
  if (conBye) {
    const repetido = (historial.byes.get(conBye.jugadorA) || 0) > 0;
    avisos.push({
      tipo: repetido ? "bye_repetido" : "bye",
      mensaje: repetido
        ? `${nombreDe(participantes, conBye.jugadorA)} recibe un SEGUNDO bye. No habia otro candidato elegible.`
        : `${nombreDe(participantes, conBye.jugadorA)} descansa esta ronda (bye, 2-0, 3 puntos).`,
      jugador: conBye.jugadorA,
    });
  }

  for (const m of emparejamientos) {
    if (m.float && Math.abs(m.float.diferencia) >= 3) {
      avisos.push({
        tipo: "float",
        mensaje: `Mesa ${m.mesa}: salto de ${m.float.diferencia} puntos entre ${nombreDe(participantes, m.jugadorA)} y ${nombreDe(participantes, m.jugadorB)}.`,
        jugadorA: m.jugadorA,
        jugadorB: m.jugadorB,
      });
    }
  }

  return {
    ronda,
    emparejamientos,
    avisos,
    // Un rematch o una busqueda no exacta exigen confirmacion explicita.
    requiereConfirmacion: repetidos.length > 0 || !solucion.exacto,
    exacto: solucion.exacto,
    coste: solucion.coste,
    algoritmo: solucion.algoritmo,
  };
}

function nombreDe(participantes, id) {
  const p = participantes.find((x) => x.id === id);
  return p ? p.alias || p.nombre : String(id);
}

function costeDePareja(a, b, ctx) {
  const { historial, puntos, semilla } = ctx;
  const ruido = jitter(semilla, "pareja", ...[a, b].sort());

  if (a === NODO_BYE || b === NODO_BYE) {
    const jugador = a === NODO_BYE ? b : a;
    const yaDescanso = historial.byes.get(jugador) || 0;
    return (
      yaDescanso * COSTES.byeRepetido +
      (puntos.get(jugador) || 0) * COSTES.byePorPunto +
      ruido
    );
  }

  const veces = historial.enfrentamientos.get(claveEnfrentamiento(a, b)) || 0;
  const diferencia = Math.abs((puntos.get(a) || 0) - (puntos.get(b) || 0));

  // Quien sube y quien baja si se emparejan: penaliza repetir direccion.
  let costeFloat = 0;
  if (diferencia > 0) {
    const pa = puntos.get(a) || 0;
    const pb = puntos.get(b) || 0;
    const sube = pa < pb ? a : b;
    const baja = pa < pb ? b : a;
    costeFloat =
      (historial.floatsArriba.get(sube) || 0) * COSTES.floatRepetido +
      (historial.floatsAbajo.get(baja) || 0) * COSTES.floatRepetido;
  }

  return (
    veces * COSTES.repeticion +
    diferencia * diferencia * COSTES.porDiferenciaPuntos +
    costeFloat +
    ruido
  );
}

// Expuesto para las pruebas: verifica que el ruido nunca puede alterar el
// orden de los criterios reales.
export const MARGEN_RUIDO = JITTER_RANGE;
