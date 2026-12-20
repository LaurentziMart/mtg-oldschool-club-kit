// Corte final eliminatorio (Top 8, Top 4 o Top 2) y clasificacion final.
//
// Se congela la clasificacion al terminar el suizo y se genera el cuadro fijo:
// en Top 8, 1-8, 4-5, 2-7 y 3-6; en Top 4, 1-4 y 2-3; en Top 2, la final. Los
// cruces siguientes respetan las llaves. En eliminatorias no puede haber empate.

export const FASES = {
  cuartos: "cuartos",
  semifinales: "semifinales",
  final: "final",
};

// Llaves por tamano del corte: [semilla alta, semilla baja]. El orden de la
// lista define que ganadores se cruzan despues (el 1.º con el 2.º, el 3.º con
// el 4.º).
export const LLAVES = {
  8: [
    [1, 8],
    [4, 5],
    [2, 7],
    [3, 6],
  ],
  4: [
    [1, 4],
    [2, 3],
  ],
  2: [[1, 2]],
};
export const LLAVES_CUARTOS = LLAVES[8];

/** Plazas del corte que admite el cuadro: 8, 4 o 2. Cualquier otro valor, sin corte (0). */
export function plazasDelCorte(plazas) {
  const n = Number(plazas) || 0;
  if (n >= 8) return 8;
  if (n >= 4) return 4;
  if (n >= 2) return 2;
  return 0;
}

export function faseInicial(plazas) {
  const n = plazasDelCorte(plazas);
  return n === 8 ? FASES.cuartos : n === 4 ? FASES.semifinales : FASES.final;
}

/**
 * Construye la primera fase del corte a partir de la clasificacion del suizo.
 *
 * @param {Array} clasificacion  filas ordenadas (salida de calcularClasificacion)
 * @param {Object} opciones      { plazas = 8 }
 * @returns {{ clasificados, partidas, avisos, fase }}
 */
export function generarCuadro(clasificacion, opciones = {}) {
  const plazas = plazasDelCorte(opciones.plazas || 8) || 2;
  const fase = faseInicial(plazas);
  const avisos = [];

  const elegibles = clasificacion.filter((f) => !f.retirado);
  if (elegibles.length < plazas) {
    avisos.push({
      tipo: "insuficientes",
      mensaje: `Solo hay ${elegibles.length} jugadores activos para ${plazas} plazas de corte.`,
    });
  }

  const clasificados = elegibles.slice(0, plazas).map((f, i) => ({
    semilla: i + 1,
    id: f.id,
    nombre: f.nombre,
    alias: f.alias || null,
    puntos: f.puntos,
    omwp: f.omwp,
    gwp: f.gwp,
    ogwp: f.ogwp,
  }));

  // Si el jugador que entra justo en el corte empata en los cuatro criterios
  // con el primero que queda fuera, el orden lo decidio un hash: hay que
  // avisar para que el organizador lo resuelva como haya anunciado.
  const dentro = elegibles[plazas - 1];
  const fuera = elegibles[plazas];
  if (dentro && fuera && fuera.empateTecnico) {
    avisos.push({
      tipo: "corte_empatado",
      mensaje: `${dentro.nombre} y ${fuera.nombre} empatan en los cuatro criterios de desempate en el corte del Top ${plazas}. Resuelvelo manualmente antes de publicar el cuadro.`,
      dentro: dentro.id,
      fuera: fuera.id,
    });
  }

  const porSemilla = new Map(clasificados.map((c) => [c.semilla, c]));
  const partidas = LLAVES[plazas].map((llave, indice) => {
    const alta = porSemilla.get(llave[0]);
    const baja = porSemilla.get(llave[1]);
    return {
      fase,
      llave: indice + 1,
      mesa: indice + 1,
      semillaA: llave[0],
      semillaB: llave[1],
      jugadorA: alta ? alta.id : null,
      jugadorB: baja ? baja.id : null,
      ganador: null,
    };
  });

  return { clasificados, partidas, avisos, fase };
}

/**
 * Calcula las partidas de la siguiente fase a partir de los ganadores.
 * Vale para cualquier tamano: un Top 4 empieza directamente en semifinales.
 *
 * @param {Array} partidas  todas las partidas del cuadro conocidas hasta ahora
 * @returns {{ partidas, completo, campeon }}
 */
export function avanzarCuadro(partidas) {
  const cuartos = partidas.filter((p) => p.fase === FASES.cuartos).sort((a, b) => a.llave - b.llave);
  const semis = partidas.filter((p) => p.fase === FASES.semifinales).sort((a, b) => a.llave - b.llave);
  const final = partidas.find((p) => p.fase === FASES.final) || null;

  const resultado = { partidas: partidas.slice(), completo: false, campeon: null };

  const ganadoresCuartos = cuartos.map((p) => p.ganador);
  const cuartosResueltos = cuartos.length === 4 && ganadoresCuartos.every(Boolean);

  if (cuartosResueltos && semis.length === 0) {
    // Llave 1 con llave 2, llave 3 con llave 4: respeta el cuadro.
    resultado.partidas.push(
      nuevaPartida(FASES.semifinales, 1, 1, ganadoresCuartos[0], ganadoresCuartos[1]),
      nuevaPartida(FASES.semifinales, 2, 2, ganadoresCuartos[2], ganadoresCuartos[3])
    );
    return resultado;
  }

  const ganadoresSemis = semis.map((p) => p.ganador);
  const semisResueltas = semis.length === 2 && ganadoresSemis.every(Boolean);

  if (semisResueltas && !final) {
    resultado.partidas.push(nuevaPartida(FASES.final, 1, 1, ganadoresSemis[0], ganadoresSemis[1]));
    return resultado;
  }

  if (final && final.ganador) {
    resultado.completo = true;
    resultado.campeon = final.ganador;
  }

  return resultado;
}

function nuevaPartida(fase, llave, mesa, jugadorA, jugadorB) {
  return { fase, llave, mesa, jugadorA, jugadorB, ganador: null, semillaA: null, semillaB: null };
}

/**
 * Clasificacion final del evento. Primero el cuadro: campeon, finalista,
 * semifinalistas y cuartofinalistas (dentro de cada grupo, por su puesto en el
 * suizo). Despues, el resto en el orden del suizo.
 *
 * @param {Array} clasificacionSuizo  filas ordenadas del suizo
 * @param {Array} partidasCuadro      partidas del corte con su ganador (puede estar vacio)
 * @returns {Array<{posicion, id, nombre, alias, puntos, retirado, fase}>}
 *   fase: "campeon" | "final" | "semifinales" | "cuartos" | null (no llego al corte)
 */
export function clasificacionFinal(clasificacionSuizo, partidasCuadro = []) {
  const puestoSuizo = new Map(clasificacionSuizo.map((f, i) => [f.id, i]));
  const porId = new Map(clasificacionSuizo.map((f) => [f.id, f]));
  const colocados = new Set();
  const lista = [];

  const colocar = (ids, fase) => {
    ids
      .filter((id) => id && porId.has(id) && !colocados.has(id))
      .sort((a, b) => puestoSuizo.get(a) - puestoSuizo.get(b))
      .forEach((id) => {
        colocados.add(id);
        lista.push({ id, fase });
      });
  };
  const perdedor = (p) => (p.ganador === p.jugadorA ? p.jugadorB : p.jugadorA);

  const final = partidasCuadro.find((p) => p.fase === FASES.final && p.ganador);
  if (final) {
    colocar([final.ganador], "campeon");
    colocar([perdedor(final)], FASES.final);
  }
  colocar(partidasCuadro.filter((p) => p.fase === FASES.semifinales && p.ganador).map(perdedor), FASES.semifinales);
  colocar(partidasCuadro.filter((p) => p.fase === FASES.cuartos && p.ganador).map(perdedor), FASES.cuartos);
  colocar(clasificacionSuizo.map((f) => f.id), null);

  return lista.map((x, i) => {
    const f = porId.get(x.id);
    return { posicion: i + 1, id: x.id, nombre: f.nombre, alias: f.alias || null, puntos: f.puntos, retirado: Boolean(f.retirado), fase: x.fase };
  });
}

// En eliminatorias no puede existir empate final: el resultado debe declarar
// un ganador. Se usa tanto en la API como en el panel del organizador.
export function validarResultadoEliminatoria({ juegosA, juegosB }) {
  const a = Number(juegosA) || 0;
  const b = Number(juegosB) || 0;
  if (a === b) {
    return {
      valido: false,
      error:
        "En eliminatorias no puede haber empate. Aplica el procedimiento anunciado (turnos adicionales o decision del organizador) y registra un ganador.",
    };
  }
  return { valido: true, ganadorEsA: a > b };
}
