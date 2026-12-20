// Emparejamiento de peso maximo en grafos generales (algoritmo de blossoms).
//
// Implementacion del algoritmo de Edmonds con las mejoras de Galil: contrae
// ciclos impares ("blossoms") y mantiene variables duales para garantizar el
// optimo en O(n^3). Es el mismo algoritmo que usa NetworkX (max_weight_matching),
// que el encargo menciona como referencia; aqui va en JavaScript porque el
// backend del club son Cloudflare Functions y no Python.
//
// Se eligio frente a una busqueda con backtracking porque esta demuestra la
// optimalidad: con 30 jugadores el backtracking agotaba el presupuesto de
// exploracion en cada ronda sin cerrar la prueba, mientras que este termina en
// menos de un milisegundo.
//
// Los pesos deben ser ENTEROS (los costes del torneo lo son) para que la
// aritmetica dual sea exacta.

const SIN_ETIQUETA = 0;
const ETIQUETA_S = 1; // vertice exterior (par desde la raiz)
const ETIQUETA_T = 2; // vertice interior (impar desde la raiz)

/**
 * @param {Array} aristas  [[i, j, peso], ...] con i != j y pesos enteros
 * @param {boolean} cardinalidadMaxima  exige el maximo numero de parejas
 * @returns {Int32Array} mate: mate[v] = pareja de v, o -1 si queda libre
 */
export function emparejamientoPesoMaximo(aristas, cardinalidadMaxima = false) {
  if (aristas.length === 0) return new Int32Array(0);

  // --- Preparacion -------------------------------------------------------
  let nvertice = 0;
  for (const [i, j] of aristas) {
    if (i >= nvertice) nvertice = i + 1;
    if (j >= nvertice) nvertice = j + 1;
  }
  const narista = aristas.length;

  let pesoMaximo = 0;
  for (const [, , p] of aristas) if (p > pesoMaximo) pesoMaximo = p;

  // endpoint[2*k] e endpoint[2*k+1] son los extremos de la arista k.
  const endpoint = new Int32Array(2 * narista);
  for (let k = 0; k < narista; k++) {
    endpoint[2 * k] = aristas[k][0];
    endpoint[2 * k + 1] = aristas[k][1];
  }

  // neighbend[v] = semi-aristas que llegan a v (indice del extremo OPUESTO).
  const neighbend = Array.from({ length: nvertice }, () => []);
  for (let k = 0; k < narista; k++) {
    neighbend[aristas[k][0]].push(2 * k + 1);
    neighbend[aristas[k][1]].push(2 * k);
  }

  const mate = new Int32Array(nvertice).fill(-1);

  // Los blossoms se numeran de nvertice a 2*nvertice-1.
  const label = new Int32Array(2 * nvertice);
  const labelend = new Int32Array(2 * nvertice).fill(-1);
  const inblossom = new Int32Array(2 * nvertice);
  for (let v = 0; v < nvertice; v++) inblossom[v] = v;
  const blossomparent = new Int32Array(2 * nvertice).fill(-1);
  const blossomchilds = new Array(2 * nvertice).fill(null);
  const blossombase = new Int32Array(2 * nvertice).fill(-1);
  for (let v = 0; v < nvertice; v++) blossombase[v] = v;
  const blossomendps = new Array(2 * nvertice).fill(null);
  const bestedge = new Int32Array(2 * nvertice).fill(-1);
  const blossombestedges = new Array(2 * nvertice).fill(null);
  const unusedblossoms = [];
  for (let b = nvertice; b < 2 * nvertice; b++) unusedblossoms.push(b);

  // Variables duales: cada vertice arranca en el peso maximo y los blossoms en
  // 0. Con slack(k) = dual[i] + dual[j] - 2*peso, esto garantiza que ninguna
  // arista empiece con holgura negativa, que es la invariante del algoritmo.
  const dualvar = new Float64Array(2 * nvertice);
  for (let v = 0; v < nvertice; v++) dualvar[v] = pesoMaximo;

  const allowedge = new Uint8Array(narista);
  let queue = [];

  // --- Utilidades --------------------------------------------------------

  // Holgura de la arista k: 0 significa que es "ajustada" y puede usarse.
  function slack(k) {
    const [i, j, p] = aristas[k];
    return dualvar[i] + dualvar[j] - 2 * p;
  }

  // Hojas (vertices reales) de un blossom.
  function* blossomLeaves(b) {
    if (b < nvertice) {
      yield b;
      return;
    }
    for (const t of blossomchilds[b]) {
      if (t < nvertice) yield t;
      else yield* blossomLeaves(t);
    }
  }

  // Etiqueta como S o T el vertice/blossom w.
  function assignLabel(w, t, p) {
    const b = inblossom[w];
    label[w] = t;
    label[b] = t;
    labelend[w] = p;
    labelend[b] = p;
    bestedge[w] = -1;
    bestedge[b] = -1;
    if (t === ETIQUETA_S) {
      for (const v of blossomLeaves(b)) queue.push(v);
    } else {
      const base = blossombase[b];
      assignLabel(endpoint[mate[base]], ETIQUETA_S, mate[base] ^ 1);
    }
  }

  // Antepasado comun de dos vertices recorriendo el arbol alternante.
  function scanBlossom(v, w) {
    const camino = [];
    let base = -1;
    while (v !== -1 || w !== -1) {
      let b = inblossom[v];
      if (label[b] & 4) {
        base = blossombase[b];
        break;
      }
      camino.push(b);
      label[b] = 5;
      if (labelend[b] === -1) v = -1;
      else {
        v = endpoint[labelend[b]];
        b = inblossom[v];
        v = endpoint[labelend[b]];
      }
      if (w !== -1) {
        const tmp = v;
        v = w;
        w = tmp;
      }
    }
    for (const b of camino) label[b] = ETIQUETA_S;
    return base;
  }

  // Contrae el ciclo impar que se acaba de detectar en un nuevo blossom.
  function addBlossom(base, k) {
    let v = aristas[k][0];
    let w = aristas[k][1];
    const bb = inblossom[base];
    let bv = inblossom[v];
    let bw = inblossom[w];

    const b = unusedblossoms.pop();
    blossombase[b] = base;
    blossomparent[b] = -1;
    blossomparent[bb] = b;

    const childs = [];
    const endps = [];
    blossomchilds[b] = childs;
    blossomendps[b] = endps;

    while (bv !== bb) {
      blossomparent[bv] = b;
      childs.push(bv);
      endps.push(labelend[bv]);
      v = endpoint[labelend[bv]];
      bv = inblossom[v];
    }
    childs.push(bb);
    childs.reverse();
    endps.reverse();
    endps.push(2 * k);

    while (bw !== bb) {
      blossomparent[bw] = b;
      childs.push(bw);
      endps.push(labelend[bw] ^ 1);
      w = endpoint[labelend[bw]];
      bw = inblossom[w];
    }

    label[b] = ETIQUETA_S;
    labelend[b] = labelend[bb];
    dualvar[b] = 0;
    for (const leaf of blossomLeaves(b)) {
      if (label[inblossom[leaf]] === ETIQUETA_T) queue.push(leaf);
      inblossom[leaf] = b;
    }

    // Mejor arista del nuevo blossom hacia fuera.
    const bestedgeto = new Int32Array(2 * nvertice).fill(-1);
    for (const bvi of childs) {
      let nblists;
      if (blossombestedges[bvi] === null) {
        nblists = [];
        for (const leaf of blossomLeaves(bvi)) {
          const lista = [];
          for (const p of neighbend[leaf]) lista.push(Math.floor(p / 2));
          nblists.push(lista);
        }
      } else {
        nblists = [blossombestedges[bvi]];
      }
      for (const nblist of nblists) {
        for (const kk of nblist) {
          let i = aristas[kk][0];
          let j = aristas[kk][1];
          if (inblossom[j] === b) {
            const tmp = i;
            i = j;
            j = tmp;
          }
          const bj = inblossom[j];
          if (bj !== b && label[bj] === ETIQUETA_S && (bestedgeto[bj] === -1 || slack(kk) < slack(bestedgeto[bj]))) {
            bestedgeto[bj] = kk;
          }
        }
      }
      blossombestedges[bvi] = null;
      bestedge[bvi] = -1;
    }

    const mejores = [];
    for (let i = 0; i < bestedgeto.length; i++) if (bestedgeto[i] !== -1) mejores.push(bestedgeto[i]);
    blossombestedges[b] = mejores;
    bestedge[b] = -1;
    for (const kk of mejores) {
      if (bestedge[b] === -1 || slack(kk) < slack(bestedge[b])) bestedge[b] = kk;
    }
  }

  // Deshace un blossom, devolviendo sus hijos al grafo.
  function expandBlossom(b, endstage) {
    for (const s of blossomchilds[b]) {
      blossomparent[s] = -1;
      if (s < nvertice) inblossom[s] = s;
      else if (endstage && dualvar[s] === 0) expandBlossom(s, endstage);
      else for (const v of blossomLeaves(s)) inblossom[v] = s;
    }

    if (!endstage && label[b] === ETIQUETA_T) {
      const entrychild = inblossom[endpoint[labelend[b] ^ 1]];
      let j = blossomchilds[b].indexOf(entrychild);
      let jstep;
      let endptrick;
      if (j & 1) {
        j -= blossomchilds[b].length;
        jstep = 1;
        endptrick = 0;
      } else {
        jstep = -1;
        endptrick = 1;
      }

      let p = labelend[b];
      while (j !== 0) {
        label[endpoint[p ^ 1]] = SIN_ETIQUETA;
        label[endpoint[indice(blossomendps[b], j - endptrick) ^ endptrick ^ 1]] = SIN_ETIQUETA;
        assignLabel(endpoint[p ^ 1], ETIQUETA_T, p);
        allowedge[Math.floor(indice(blossomendps[b], j - endptrick) / 2)] = 1;
        j += jstep;
        p = indice(blossomendps[b], j - endptrick) ^ endptrick;
        allowedge[Math.floor(p / 2)] = 1;
        j += jstep;
      }

      let bv = indice(blossomchilds[b], j);
      label[endpoint[p ^ 1]] = ETIQUETA_T;
      label[bv] = ETIQUETA_T;
      labelend[endpoint[p ^ 1]] = p;
      labelend[bv] = p;
      bestedge[bv] = -1;
      j += jstep;
      while (indice(blossomchilds[b], j) !== entrychild) {
        bv = indice(blossomchilds[b], j);
        if (label[bv] === ETIQUETA_S) {
          j += jstep;
          continue;
        }
        let v = -1;
        for (const leaf of blossomLeaves(bv)) {
          if (label[leaf] !== SIN_ETIQUETA) {
            v = leaf;
            break;
          }
        }
        if (v !== -1) {
          label[v] = SIN_ETIQUETA;
          label[endpoint[mate[blossombase[bv]]]] = SIN_ETIQUETA;
          assignLabel(v, ETIQUETA_T, labelend[v]);
        }
        j += jstep;
      }
    }

    // -1 marca el numero de blossom como reciclado (distinto de "sin etiqueta").
    label[b] = -1;
    labelend[b] = -1;
    blossomchilds[b] = null;
    blossomendps[b] = null;
    blossombase[b] = -1;
    blossombestedges[b] = null;
    bestedge[b] = -1;
    unusedblossoms.push(b);
  }

  // Rota los hijos del blossom para que su base pase a ser v.
  function augmentBlossom(b, v) {
    let t = v;
    while (blossomparent[t] !== b) t = blossomparent[t];
    if (t >= nvertice) augmentBlossom(t, v);

    const i0 = blossomchilds[b].indexOf(t);
    let i = i0;
    let j = i0;
    let jstep;
    let endptrick;
    if (i & 1) {
      j -= blossomchilds[b].length;
      jstep = 1;
      endptrick = 0;
    } else {
      jstep = -1;
      endptrick = 1;
    }

    while (j !== 0) {
      j += jstep;
      t = indice(blossomchilds[b], j);
      const p = indice(blossomendps[b], j - endptrick) ^ endptrick;
      if (t >= nvertice) augmentBlossom(t, endpoint[p]);
      j += jstep;
      t = indice(blossomchilds[b], j);
      if (t >= nvertice) augmentBlossom(t, endpoint[p ^ 1]);
      mate[endpoint[p]] = p ^ 1;
      mate[endpoint[p ^ 1]] = p;
    }

    const childs = blossomchilds[b];
    const endps = blossomendps[b];
    blossomchilds[b] = childs.slice(i0).concat(childs.slice(0, i0));
    blossomendps[b] = endps.slice(i0).concat(endps.slice(0, i0));
    blossombase[b] = blossombase[blossomchilds[b][0]];
  }

  // Invierte el camino aumentante encontrado.
  function augmentMatching(k) {
    const [v0, w0] = aristas[k];
    for (const [inicio, p0] of [
      [v0, 2 * k + 1],
      [w0, 2 * k],
    ]) {
      let s = inicio;
      let p = p0;
      for (;;) {
        const bs = inblossom[s];
        if (bs >= nvertice) augmentBlossom(bs, s);
        mate[s] = p;
        if (labelend[bs] === -1) break;
        const t = endpoint[labelend[bs]];
        const bt = inblossom[t];
        // Se avanza por el arbol alternante: s salta al otro extremo de la
        // arista etiquetada y j es el vertice que queda emparejado.
        s = endpoint[labelend[bt]];
        const j = endpoint[labelend[bt] ^ 1];
        if (bt >= nvertice) augmentBlossom(bt, j);
        mate[j] = labelend[bt];
        p = labelend[bt] ^ 1;
      }
    }
  }

  // Indexacion circular con soporte de indices negativos (como en Python).
  function indice(lista, i) {
    const n = lista.length;
    return lista[((i % n) + n) % n];
  }

  // --- Bucle principal: una etapa por cada pareja que se anade -----------
  for (let etapa = 0; etapa < nvertice; etapa++) {
    label.fill(SIN_ETIQUETA);
    bestedge.fill(-1);
    for (let b = nvertice; b < 2 * nvertice; b++) blossombestedges[b] = null;
    allowedge.fill(0);
    queue = [];

    for (let v = 0; v < nvertice; v++) {
      if (mate[v] === -1 && label[inblossom[v]] === SIN_ETIQUETA) assignLabel(v, ETIQUETA_S, -1);
    }

    let augmented = false;

    for (;;) {
      while (queue.length > 0 && !augmented) {
        const v = queue.pop();
        for (const p of neighbend[v]) {
          const k = Math.floor(p / 2);
          const w = endpoint[p];
          if (inblossom[v] === inblossom[w]) continue;

          let kslack = 0;
          if (!allowedge[k]) {
            kslack = slack(k);
            if (kslack <= 0) allowedge[k] = 1;
          }

          if (allowedge[k]) {
            if (label[inblossom[w]] === SIN_ETIQUETA) {
              assignLabel(w, ETIQUETA_T, p ^ 1);
            } else if (label[inblossom[w]] === ETIQUETA_S) {
              const base = scanBlossom(v, w);
              if (base >= 0) {
                addBlossom(base, k);
              } else {
                augmentMatching(k);
                augmented = true;
                break;
              }
            } else if (label[w] === SIN_ETIQUETA) {
              label[w] = ETIQUETA_T;
              labelend[w] = p ^ 1;
            }
          } else if (label[inblossom[w]] === ETIQUETA_S) {
            const b = inblossom[v];
            if (bestedge[b] === -1 || kslack < slack(bestedge[b])) bestedge[b] = k;
          } else if (label[w] === SIN_ETIQUETA) {
            if (bestedge[w] === -1 || kslack < slack(bestedge[w])) bestedge[w] = k;
          }
        }
      }

      if (augmented) break;

      // --- Ajuste de las variables duales -------------------------------
      let deltatype = -1;
      let delta = 0;
      let deltaedge = -1;
      let deltablossom = -1;

      if (!cardinalidadMaxima) {
        deltatype = 1;
        delta = Math.min(...Array.from({ length: nvertice }, (_, v) => dualvar[v]));
      }

      for (let v = 0; v < nvertice; v++) {
        if (label[inblossom[v]] === SIN_ETIQUETA && bestedge[v] !== -1) {
          const d = slack(bestedge[v]);
          if (deltatype === -1 || d < delta) {
            delta = d;
            deltatype = 2;
            deltaedge = bestedge[v];
          }
        }
      }

      for (let b = 0; b < 2 * nvertice; b++) {
        if (blossomparent[b] === -1 && label[b] === ETIQUETA_S && bestedge[b] !== -1) {
          const kslack = slack(bestedge[b]);
          const d = kslack / 2;
          if (deltatype === -1 || d < delta) {
            delta = d;
            deltatype = 3;
            deltaedge = bestedge[b];
          }
        }
      }

      for (let b = nvertice; b < 2 * nvertice; b++) {
        if (blossombase[b] >= 0 && blossomparent[b] === -1 && label[b] === ETIQUETA_T && (deltatype === -1 || dualvar[b] < delta)) {
          delta = dualvar[b];
          deltatype = 4;
          deltablossom = b;
        }
      }

      if (deltatype === -1) {
        // No queda nada que ajustar: el emparejamiento ya es maximo.
        deltatype = 1;
        delta = Math.max(0, Math.min(...Array.from({ length: nvertice }, (_, v) => dualvar[v])));
      }

      for (let v = 0; v < nvertice; v++) {
        const l = label[inblossom[v]];
        if (l === ETIQUETA_S) dualvar[v] -= delta;
        else if (l === ETIQUETA_T) dualvar[v] += delta;
      }
      for (let b = nvertice; b < 2 * nvertice; b++) {
        if (blossombase[b] >= 0 && blossomparent[b] === -1) {
          if (label[b] === ETIQUETA_S) dualvar[b] += delta;
          else if (label[b] === ETIQUETA_T) dualvar[b] -= delta;
        }
      }

      if (deltatype === 1) break; // optimo alcanzado
      if (deltatype === 2) {
        allowedge[deltaedge] = 1;
        let v = aristas[deltaedge][0];
        if (label[inblossom[v]] !== ETIQUETA_S) v = aristas[deltaedge][1];
        queue.push(v);
      } else if (deltatype === 3) {
        allowedge[deltaedge] = 1;
        const v = aristas[deltaedge][0];
        queue.push(v);
      } else if (deltatype === 4) {
        expandBlossom(deltablossom, false);
      }
    }

    if (!augmented) break;

    for (let b = nvertice; b < 2 * nvertice; b++) {
      if (blossomparent[b] === -1 && blossombase[b] >= 0 && label[b] === ETIQUETA_S && dualvar[b] === 0) {
        expandBlossom(b, true);
      }
    }
  }

  // mate[] guarda semi-aristas: se traduce a vertices.
  const resultado = new Int32Array(nvertice).fill(-1);
  for (let v = 0; v < nvertice; v++) {
    if (mate[v] !== -1) resultado[v] = endpoint[mate[v]];
  }
  return resultado;
}
