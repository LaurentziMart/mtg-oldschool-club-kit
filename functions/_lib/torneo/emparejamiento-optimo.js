// Emparejamiento de coste minimo (minimum-cost perfect matching).
//
// El encargo prohibe expresamente emparejar con un "sort" y parejas
// consecutivas: hay que modelarlo como un problema de optimizacion. Esta es la
// pieza generica; quien decide los costes es emparejamiento.js.
//
// Se resuelve con el algoritmo de blossoms (ver blossom.js), que devuelve el
// optimo demostrado en O(n^3). La conversion de "coste minimo" a "peso maximo"
// es directa: como todo emparejamiento perfecto usa exactamente n/2 aristas,
// maximizar (K - coste) equivale a minimizar el coste.
//
// El grafo es completo y no hay aristas prohibidas, solo penalizaciones muy
// altas. Asi SIEMPRE existe solucion: una repeticion inevitable sale como
// coste altisimo y se avisa al organizador, en lugar de fallar sin ronda.

import { emparejamientoPesoMaximo } from "./blossom.js";

/**
 * @param {Array} ids         identificadores de los nodos (longitud PAR)
 * @param {Function} costeFn  (idA, idB) -> entero no negativo
 * @returns {{parejas: Array, coste: number, exacto: boolean, algoritmo: string}}
 */
export function emparejarCosteMinimo(ids, costeFn) {
  const n = ids.length;
  if (n % 2 !== 0) throw new Error("emparejarCosteMinimo requiere un numero par de nodos");
  if (n === 0) return { parejas: [], coste: 0, exacto: true, algoritmo: "blossom" };
  if (n === 2) {
    return {
      parejas: [[ids[0], ids[1]]],
      coste: costeFn(ids[0], ids[1]),
      exacto: true,
      algoritmo: "trivial",
    };
  }

  // Matriz de costes. Deben ser ENTEROS: la aritmetica dual del algoritmo lo
  // exige para ser exacta, y todos los costes del torneo lo son por diseno.
  const costes = new Map();
  let costeMaximo = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const c = Math.round(Number(costeFn(ids[i], ids[j])) || 0);
      costes.set(i * n + j, c);
      if (c > costeMaximo) costeMaximo = c;
    }
  }

  // peso = costeMaximo - coste + 1, siempre positivo.
  const aristas = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      aristas.push([i, j, costeMaximo - costes.get(i * n + j) + 1]);
    }
  }

  const mate = emparejamientoPesoMaximo(aristas, true);

  const parejas = [];
  let coste = 0;
  for (let i = 0; i < n; i++) {
    const j = mate[i];
    if (j <= i) continue;
    parejas.push([ids[i], ids[j]]);
    coste += costes.get(i * n + j);
  }

  // Con grafo completo y cardinalidad maxima el emparejamiento es perfecto.
  // Si no lo fuera, algo va muy mal y es mejor enterarse aqui que en el evento.
  if (parejas.length !== n / 2) {
    throw new Error(`El emparejamiento no es perfecto: ${parejas.length} parejas para ${n} nodos`);
  }

  return { parejas, coste, exacto: true, algoritmo: "blossom" };
}
