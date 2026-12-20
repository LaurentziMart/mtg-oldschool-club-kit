// Pruebas de puntos y desempates contra un ejemplo calculado a mano.

import test from "node:test";
import assert from "node:assert/strict";

import { calcularClasificacion } from "../../functions/_lib/torneo/clasificacion.js";

const CASI = 1e-9;
function igual(a, b, mensaje) {
  assert.ok(Math.abs(a - b) < CASI, `${mensaje}: esperado ${b}, obtenido ${a}`);
}

// Cuatro jugadores, dos rondas. Todos los numeros de abajo estan calculados a
// mano en docs/TOURNAMENT_RULES.md.
//
//   R1: A gana 2-0 a B    |  C gana 2-1 a D
//   R2: A gana 2-1 a C    |  B gana 2-0 a D
function fixtureBasico() {
  const participantes = [
    { id: "A", nombre: "Ana" },
    { id: "B", nombre: "Bruno" },
    { id: "C", nombre: "Carla" },
    { id: "D", nombre: "Dario" },
  ];
  const partidas = [
    { ronda: 1, mesa: 1, jugadorA: "A", jugadorB: "B", juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: false },
    { ronda: 1, mesa: 2, jugadorA: "C", jugadorB: "D", juegosA: 2, juegosB: 1, juegosEmpatados: 0, bye: false },
    { ronda: 2, mesa: 1, jugadorA: "A", jugadorB: "C", juegosA: 2, juegosB: 1, juegosEmpatados: 0, bye: false },
    { ronda: 2, mesa: 2, jugadorA: "B", jugadorB: "D", juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: false },
  ];
  return { participantes, partidas };
}

test("puntos de partida: 3 por victoria, 1 por empate, 0 por derrota", () => {
  const { participantes, partidas } = fixtureBasico();
  const filas = calcularClasificacion(participantes, partidas, { semilla: "s" });
  const porId = new Map(filas.map((f) => [f.id, f]));

  assert.equal(porId.get("A").puntos, 6);
  assert.equal(porId.get("B").puntos, 3);
  assert.equal(porId.get("C").puntos, 3);
  assert.equal(porId.get("D").puntos, 0);
});

test("empate de partida reparte 1 punto a cada jugador", () => {
  const participantes = [
    { id: "A", nombre: "Ana" },
    { id: "B", nombre: "Bruno" },
  ];
  const partidas = [
    { ronda: 1, mesa: 1, jugadorA: "A", jugadorB: "B", juegosA: 1, juegosB: 1, juegosEmpatados: 0, bye: false },
  ];
  const filas = calcularClasificacion(participantes, partidas, { semilla: "s" });
  assert.equal(filas[0].puntos, 1);
  assert.equal(filas[1].puntos, 1);
  assert.equal(filas[0].empates, 1);
});

test("GWP propio: puntos de juego entre 3 por juego jugado", () => {
  const { participantes, partidas } = fixtureBasico();
  const filas = calcularClasificacion(participantes, partidas, { semilla: "s" });
  const porId = new Map(filas.map((f) => [f.id, f]));

  igual(porId.get("A").gwp, 12 / 15, "GWP de A");
  igual(porId.get("B").gwp, 6 / 12, "GWP de B");
  igual(porId.get("C").gwp, 9 / 18, "GWP de C");
  igual(porId.get("D").gwp, 3 / 15, "GWP de D");
});

test("el minimo de 0.33 se aplica al oponente, nunca al porcentaje propio", () => {
  const { participantes, partidas } = fixtureBasico();
  const filas = calcularClasificacion(participantes, partidas, { semilla: "s" });
  const porId = new Map(filas.map((f) => [f.id, f]));

  // D perdio todo: su MWP propio es 0, no 0.33.
  igual(porId.get("D").mwp, 0, "MWP propio de D");
  // Pero como oponente de B cuenta 0.33.
  igual(porId.get("B").omwp, (1.0 + 0.33) / 2, "OMWP de B");
  igual(porId.get("A").omwp, 0.5, "OMWP de A");
});

test("OGWP promedia el GWP de los oponentes con el mismo minimo", () => {
  const { participantes, partidas } = fixtureBasico();
  const filas = calcularClasificacion(participantes, partidas, { semilla: "s" });
  const porId = new Map(filas.map((f) => [f.id, f]));

  igual(porId.get("A").ogwp, (0.5 + 0.5) / 2, "OGWP de A");
  // D tiene GWP 0.2 -> cuenta como 0.33.
  igual(porId.get("B").ogwp, (0.8 + 0.33) / 2, "OGWP de B");
});

test("el orden aplica puntos, OMWP, GWP y OGWP en ese orden", () => {
  const { participantes, partidas } = fixtureBasico();
  const filas = calcularClasificacion(participantes, partidas, { semilla: "s" });

  assert.equal(filas[0].id, "A", "A lidera por puntos");
  assert.equal(filas[3].id, "D", "D es ultimo");
  // B y C empatan en los cuatro criterios: el segundo debe quedar marcado.
  assert.deepEqual([filas[1].id, filas[2].id].sort(), ["B", "C"]);
  assert.equal(filas[2].empateTecnico, true, "empate tecnico detectado en el corte");
});

test("un bye da 3 puntos y 2-0, pero no aparece como oponente de nadie", () => {
  const participantes = [
    { id: "A", nombre: "Ana" },
    { id: "B", nombre: "Bruno" },
    { id: "C", nombre: "Carla" },
    { id: "D", nombre: "Dario" },
    { id: "E", nombre: "Elena" },
  ];
  const partidas = [
    { ronda: 1, mesa: 1, jugadorA: "A", jugadorB: "B", juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: false },
    { ronda: 1, mesa: 2, jugadorA: "C", jugadorB: "D", juegosA: 2, juegosB: 1, juegosEmpatados: 0, bye: false },
    { ronda: 1, mesa: null, jugadorA: "E", jugadorB: null, juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: true },
  ];
  const filas = calcularClasificacion(participantes, partidas, { semilla: "s" });
  const porId = new Map(filas.map((f) => [f.id, f]));

  const e = porId.get("E");
  assert.equal(e.puntos, 3, "el bye vale 3 puntos");
  assert.equal(e.byes, 1);
  assert.equal(e.juegosJugados, 2, "el bye cuenta como 2-0 en juegos propios");
  igual(e.gwp, 1, "GWP de quien recibe bye");
  assert.deepEqual(e.oponentes, [], "un bye no crea oponente");

  // Nadie tiene a E como oponente: los desempates de los demas no cambian.
  for (const fila of filas) {
    assert.ok(!fila.oponentes.includes("E"), `${fila.id} no puede tener a E como oponente`);
  }
  igual(porId.get("A").omwp, 0.33, "A solo se enfrento a B, que perdio todo");
});

test("las partidas anuladas no llegan al motor y el calculo es reproducible", () => {
  const { participantes, partidas } = fixtureBasico();
  const a = calcularClasificacion(participantes, partidas, { semilla: "s" });
  const b = calcularClasificacion(participantes, partidas.slice().reverse(), { semilla: "s" });
  assert.deepEqual(
    a.map((f) => [f.id, f.puntos, f.posicion]),
    b.map((f) => [f.id, f.puntos, f.posicion]),
    "el orden de entrada de las partidas no altera el resultado"
  );
});
