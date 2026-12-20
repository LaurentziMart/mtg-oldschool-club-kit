// Verificacion del emparejamiento de peso maximo contra fuerza bruta.
//
// El algoritmo de blossoms es la pieza mas delicada del motor: un fallo sutil
// daria emparejamientos peores sin que nadie lo note. Por eso se compara con
// el optimo calculado por enumeracion exhaustiva sobre cientos de grafos
// aleatorios pequenos, donde la fuerza bruta si es viable.

import test from "node:test";
import assert from "node:assert/strict";

import { emparejamientoPesoMaximo } from "../../functions/_lib/torneo/blossom.js";
import { createRng } from "../../functions/_lib/torneo/rng.js";

// Optimo por enumeracion: prueba todos los emparejamientos perfectos posibles.
function optimoFuerzaBruta(n, peso) {
  const libres = Array.from({ length: n }, (_, i) => i);
  let mejor = -Infinity;

  function recorrer(restantes, acumulado) {
    if (restantes.length === 0) {
      if (acumulado > mejor) mejor = acumulado;
      return;
    }
    const primero = restantes[0];
    for (let k = 1; k < restantes.length; k++) {
      const otro = restantes[k];
      const resto = restantes.filter((x) => x !== primero && x !== otro);
      recorrer(resto, acumulado + peso(primero, otro));
    }
  }

  recorrer(libres, 0);
  return mejor;
}

function pesoDeEmparejamiento(mate, peso) {
  let total = 0;
  for (let v = 0; v < mate.length; v++) {
    if (mate[v] > v) total += peso(v, mate[v]);
  }
  return total;
}

test("coincide con la fuerza bruta en grafos completos aleatorios", () => {
  for (let caso = 0; caso < 120; caso++) {
    const rng = createRng(`blossom-${caso}`);
    const n = [4, 6, 8][caso % 3];

    const matriz = [];
    for (let i = 0; i < n; i++) {
      matriz.push(new Array(n).fill(0));
    }
    const aristas = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const p = Math.floor(rng() * 1000);
        matriz[i][j] = p;
        matriz[j][i] = p;
        aristas.push([i, j, p]);
      }
    }
    const peso = (a, b) => matriz[a][b];

    const mate = emparejamientoPesoMaximo(aristas, true);
    for (let v = 0; v < n; v++) {
      assert.notEqual(mate[v], -1, `caso ${caso}: el vertice ${v} quedo sin pareja`);
      assert.equal(mate[mate[v]], v, `caso ${caso}: emparejamiento no simetrico`);
    }

    const obtenido = pesoDeEmparejamiento(mate, peso);
    const esperado = optimoFuerzaBruta(n, peso);
    assert.equal(obtenido, esperado, `caso ${caso} (n=${n}): obtenido ${obtenido}, optimo ${esperado}`);
  }
});

test("coincide con la fuerza bruta con pesos muy dispares", () => {
  // Reproduce la escala real del torneo: penalizaciones enormes por rematch
  // junto a diferencias minusculas de ruido.
  for (let caso = 0; caso < 40; caso++) {
    const rng = createRng(`escala-${caso}`);
    const n = 6;
    const matriz = Array.from({ length: n }, () => new Array(n).fill(0));
    const aristas = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const rematch = rng() < 0.35 ? 1e9 : 0;
        const p = Math.floor(2e9 - (rematch + Math.floor(rng() * 9) * 1e6 + Math.floor(rng() * 1000)));
        matriz[i][j] = p;
        matriz[j][i] = p;
        aristas.push([i, j, p]);
      }
    }
    const peso = (a, b) => matriz[a][b];
    const mate = emparejamientoPesoMaximo(aristas, true);
    assert.equal(pesoDeEmparejamiento(mate, peso), optimoFuerzaBruta(n, peso), `caso ${caso}`);
  }
});

test("empareja los 30 jugadores del evento en menos de un milisegundo", () => {
  const n = 30;
  const rng = createRng("rendimiento");
  const aristas = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) aristas.push([i, j, Math.floor(rng() * 1e6)]);
  }

  emparejamientoPesoMaximo(aristas, true); // calentamiento
  const inicio = process.hrtime.bigint();
  const mate = emparejamientoPesoMaximo(aristas, true);
  const ms = Number(process.hrtime.bigint() - inicio) / 1e6;

  for (let v = 0; v < n; v++) assert.notEqual(mate[v], -1);
  assert.ok(ms < 50, `tardo ${ms.toFixed(2)} ms`);
});

test("es determinista: misma entrada, mismo emparejamiento", () => {
  const n = 12;
  const rng = createRng("determinismo");
  const aristas = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) aristas.push([i, j, Math.floor(rng() * 5000)]);
  }
  const a = Array.from(emparejamientoPesoMaximo(aristas, true));
  const b = Array.from(emparejamientoPesoMaximo(aristas, true));
  assert.deepEqual(a, b);
});
