// Clasificacion y desempates del torneo suizo.
//
// Modulo puro: no conoce D1, ni Cloudflare, ni HTTP. Recibe participantes y
// partidas confirmadas y devuelve la tabla ordenada. Se prueba de forma
// aislada en tests/torneo/.
//
// Orden de desempate implementado (el mismo de las reglas oficiales de torneo
// y el exigido por el encargo):
//   1. Puntos de partida
//   2. OMWP  porcentaje de victorias de partida de los oponentes
//   3. GWP   porcentaje de victorias de juego propio
//   4. OGWP  porcentaje de victorias de juego de los oponentes
//
// El minimo de 0.33 se aplica al porcentaje de CADA OPONENTE al promediarlo,
// no al porcentaje propio del jugador. Los byes se ignoran como oponente.

import { hashParts } from "./rng.js";

export const REGLAS = {
  puntosVictoria: 3,
  puntosEmpate: 1,
  puntosDerrota: 0,
  puntosJuegoVictoria: 3,
  puntosJuegoEmpate: 1,
  puntosJuegoDerrota: 0,
  // Minimo que las reglas de torneo imponen al porcentaje de un oponente.
  minimoPorcentajeOponente: 0.33,
  // Un bye vale como victoria 2-0 (lo fija el encargo). Cuenta para los
  // juegos propios del jugador, pero el bye nunca es oponente de nadie.
  byeJuegosGanados: 2,
  byeCuentaJuegosPropios: true,
};

// Estructura acumulada por jugador antes de calcular porcentajes.
function nuevoAcumulado(participante) {
  return {
    id: participante.id,
    nombre: participante.nombre,
    alias: participante.alias || null,
    retirado: Boolean(participante.retirado),
    puntos: 0,
    partidasJugadas: 0,
    victorias: 0,
    empates: 0,
    derrotas: 0,
    byes: 0,
    puntosJuego: 0,
    juegosJugados: 0,
    oponentes: [],
  };
}

// Reparte una partida confirmada entre los dos acumulados implicados.
function aplicarPartida(acc, partida, reglas) {
  const a = acc.get(partida.jugadorA);

  if (partida.bye) {
    if (!a) return;
    a.puntos += reglas.puntosVictoria;
    a.partidasJugadas += 1;
    a.victorias += 1;
    a.byes += 1;
    if (reglas.byeCuentaJuegosPropios) {
      a.puntosJuego += reglas.puntosJuegoVictoria * reglas.byeJuegosGanados;
      a.juegosJugados += reglas.byeJuegosGanados;
    }
    // Un bye no anade oponente: no contamina OMWP ni OGWP de nadie.
    return;
  }

  const b = acc.get(partida.jugadorB);
  if (!a || !b) return;

  const juegosA = Number(partida.juegosA) || 0;
  const juegosB = Number(partida.juegosB) || 0;
  const juegosEmpatados = Number(partida.juegosEmpatados) || 0;

  // Puntos de partida segun quien gano mas juegos.
  if (juegosA > juegosB) {
    a.puntos += reglas.puntosVictoria;
    b.puntos += reglas.puntosDerrota;
    a.victorias += 1;
    b.derrotas += 1;
  } else if (juegosB > juegosA) {
    b.puntos += reglas.puntosVictoria;
    a.puntos += reglas.puntosDerrota;
    b.victorias += 1;
    a.derrotas += 1;
  } else {
    a.puntos += reglas.puntosEmpate;
    b.puntos += reglas.puntosEmpate;
    a.empates += 1;
    b.empates += 1;
  }

  a.partidasJugadas += 1;
  b.partidasJugadas += 1;

  // Puntos de juego: 3 por juego ganado, 1 por juego empatado.
  a.puntosJuego += juegosA * reglas.puntosJuegoVictoria + juegosEmpatados * reglas.puntosJuegoEmpate;
  b.puntosJuego += juegosB * reglas.puntosJuegoVictoria + juegosEmpatados * reglas.puntosJuegoEmpate;

  const totalJuegos = juegosA + juegosB + juegosEmpatados;
  a.juegosJugados += totalJuegos;
  b.juegosJugados += totalJuegos;

  a.oponentes.push(b.id);
  b.oponentes.push(a.id);
}

// Porcentaje propio de victorias de partida. Sin minimo: el 0.33 solo se
// aplica cuando este jugador actua como oponente de otro.
function mwpPropio(j, reglas) {
  if (j.partidasJugadas === 0) return 0;
  return j.puntos / (reglas.puntosVictoria * j.partidasJugadas);
}

function gwpPropio(j, reglas) {
  if (j.juegosJugados === 0) return 0;
  return j.puntosJuego / (reglas.puntosJuegoVictoria * j.juegosJugados);
}

function promedioOponentes(oponentes, valorPorId, minimo) {
  if (oponentes.length === 0) return 0;
  let suma = 0;
  for (const id of oponentes) suma += Math.max(minimo, valorPorId.get(id) || 0);
  return suma / oponentes.length;
}

/**
 * Calcula la clasificacion completa.
 *
 * @param {Array} participantes  [{ id, nombre, alias?, retirado? }]
 * @param {Array} partidas       partidas CONFIRMADAS y no anuladas:
 *                               [{ ronda, jugadorA, jugadorB|null, juegosA,
 *                                  juegosB, juegosEmpatados, bye }]
 * @param {Object} opciones      { semilla, reglas }
 * @returns {Array} filas ordenadas con posicion y desempates
 */
export function calcularClasificacion(participantes, partidas, opciones = {}) {
  const reglas = { ...REGLAS, ...(opciones.reglas || {}) };
  const semilla = opciones.semilla || "sin-semilla";

  const acc = new Map();
  for (const p of participantes) acc.set(p.id, nuevoAcumulado(p));

  const ordenadas = partidas
    .slice()
    .sort((x, y) => (x.ronda || 0) - (y.ronda || 0) || String(x.mesa || "").localeCompare(String(y.mesa || "")));
  for (const partida of ordenadas) aplicarPartida(acc, partida, reglas);

  const jugadores = [...acc.values()];

  // Porcentajes propios primero: los necesitan los promedios de oponentes.
  const mwpPorId = new Map();
  const gwpPorId = new Map();
  for (const j of jugadores) {
    mwpPorId.set(j.id, mwpPropio(j, reglas));
    gwpPorId.set(j.id, gwpPropio(j, reglas));
  }

  const filas = jugadores.map((j) => {
    const mwp = mwpPorId.get(j.id);
    const gwp = gwpPorId.get(j.id);
    return {
      ...j,
      mwp,
      gwp,
      omwp: promedioOponentes(j.oponentes, mwpPorId, reglas.minimoPorcentajeOponente),
      ogwp: promedioOponentes(j.oponentes, gwpPorId, reglas.minimoPorcentajeOponente),
      // Desempate final determinista cuando los cuatro criterios coinciden.
      // No es alfabetico (sesgaria a los nombres bajos) sino un hash estable
      // de la semilla del torneo, y se marca para que el organizador pueda
      // intervenir si cae justo en el corte del Top 8.
      desempateFinal: hashParts(semilla, "desempate", j.id),
    };
  });

  filas.sort(compararFilas);

  let posicion = 0;
  for (let i = 0; i < filas.length; i++) {
    const anterior = filas[i - 1];
    const fila = filas[i];
    posicion = i + 1;
    fila.posicion = posicion;
    // Empate real = coinciden los cuatro criterios oficiales.
    fila.empateTecnico = Boolean(anterior && mismosCriterios(anterior, fila));
  }

  return filas;
}

function mismosCriterios(a, b) {
  return (
    a.puntos === b.puntos &&
    casiIgual(a.omwp, b.omwp) &&
    casiIgual(a.gwp, b.gwp) &&
    casiIgual(a.ogwp, b.ogwp)
  );
}

// Los porcentajes son flotantes: comparamos con tolerancia para no crear
// diferencias artificiales por error de coma flotante.
const EPSILON = 1e-9;
function casiIgual(a, b) {
  return Math.abs(a - b) < EPSILON;
}

export function compararFilas(a, b) {
  if (a.puntos !== b.puntos) return b.puntos - a.puntos;
  if (!casiIgual(a.omwp, b.omwp)) return b.omwp - a.omwp;
  if (!casiIgual(a.gwp, b.gwp)) return b.gwp - a.gwp;
  if (!casiIgual(a.ogwp, b.ogwp)) return b.ogwp - a.ogwp;
  if (a.desempateFinal !== b.desempateFinal) return a.desempateFinal - b.desempateFinal;
  return String(a.id).localeCompare(String(b.id));
}

// Formato de presentacion. La precision decimal completa se conserva en la
// fila; solo se redondea al mostrar.
export function formatearPorcentaje(valor) {
  return (Math.round(valor * 10000) / 100).toFixed(2) + " %";
}
