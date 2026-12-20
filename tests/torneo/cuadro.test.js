// Pruebas del corte final (Top 8, Top 4, Top 2) y de la clasificacion final.

import test from "node:test";
import assert from "node:assert/strict";

import { generarCuadro, avanzarCuadro, clasificacionFinal, plazasDelCorte, faseInicial } from "../../functions/_lib/torneo/cuadro.js";

const suizo = (n) =>
  Array.from({ length: n }, (_, i) => ({ id: `j${i + 1}`, nombre: `Jugador ${i + 1}`, puntos: 30 - i * 3, retirado: false }));

const ganar = (partida, ganador) => ({ ...partida, ganador });

test("plazas del corte: solo 8, 4 o 2; lo demas es sin corte", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 6, 8, 16].map(plazasDelCorte), [0, 0, 2, 2, 4, 4, 8, 8]);
  assert.equal(faseInicial(8), "cuartos");
  assert.equal(faseInicial(4), "semifinales");
  assert.equal(faseInicial(2), "final");
});

test("Top 8: cuartos 1-8, 4-5, 2-7, 3-6", () => {
  const { partidas, fase } = generarCuadro(suizo(12), { plazas: 8 });
  assert.equal(fase, "cuartos");
  assert.deepEqual(partidas.map((p) => [p.jugadorA, p.jugadorB]), [["j1", "j8"], ["j4", "j5"], ["j2", "j7"], ["j3", "j6"]]);
});

test("Top 4: semifinales 1-4 y 2-3, y luego la final entre los ganadores", () => {
  const { partidas, fase } = generarCuadro(suizo(9), { plazas: 4 });
  assert.equal(fase, "semifinales");
  assert.deepEqual(partidas.map((p) => [p.jugadorA, p.jugadorB]), [["j1", "j4"], ["j2", "j3"]]);

  const semis = [ganar(partidas[0], "j4"), ganar(partidas[1], "j2")];
  const tras = avanzarCuadro(semis);
  const final = tras.partidas.find((p) => p.fase === "final");
  assert.deepEqual([final.jugadorA, final.jugadorB], ["j4", "j2"]);
  assert.equal(tras.completo, false);

  const fin = avanzarCuadro([...semis, ganar(final, "j2")]);
  assert.equal(fin.completo, true);
  assert.equal(fin.campeon, "j2");
});

test("Top 2: directamente la final entre el 1.º y el 2.º", () => {
  const { partidas, fase } = generarCuadro(suizo(6), { plazas: 2 });
  assert.equal(fase, "final");
  assert.deepEqual(partidas.map((p) => [p.jugadorA, p.jugadorB]), [["j1", "j2"]]);
  assert.equal(avanzarCuadro([ganar(partidas[0], "j1")]).campeon, "j1");
});

test("Top 8 avanza a semifinales respetando las llaves", () => {
  const { partidas } = generarCuadro(suizo(8), { plazas: 8 });
  const cuartos = [ganar(partidas[0], "j1"), ganar(partidas[1], "j5"), ganar(partidas[2], "j7"), ganar(partidas[3], "j3")];
  const semis = avanzarCuadro(cuartos).partidas.filter((p) => p.fase === "semifinales");
  assert.deepEqual(semis.map((p) => [p.jugadorA, p.jugadorB]), [["j1", "j5"], ["j7", "j3"]]);
});

test("un retirado no entra en el corte", () => {
  const filas = suizo(6);
  filas[1].retirado = true;
  const { clasificados } = generarCuadro(filas, { plazas: 4 });
  assert.deepEqual(clasificados.map((c) => c.id), ["j1", "j3", "j4", "j5"]);
});

test("clasificacion final con Top 4: campeon, finalista, semifinalistas por su puesto del suizo y el resto", () => {
  const filas = suizo(7);
  const semis = [
    { fase: "semifinales", llave: 1, jugadorA: "j1", jugadorB: "j4", ganador: "j4" },
    { fase: "semifinales", llave: 2, jugadorA: "j2", jugadorB: "j3", ganador: "j2" },
  ];
  const final = { fase: "final", llave: 1, jugadorA: "j4", jugadorB: "j2", ganador: "j2" };
  const ranking = clasificacionFinal(filas, [...semis, final]);
  assert.deepEqual(ranking.map((f) => f.id), ["j2", "j4", "j1", "j3", "j5", "j6", "j7"]);
  assert.deepEqual(ranking.slice(0, 4).map((f) => f.fase), ["campeon", "final", "semifinales", "semifinales"]);
  assert.equal(ranking[4].fase, null);
  assert.equal(ranking[0].posicion, 1);
  assert.equal(ranking[6].posicion, 7);
});

test("clasificacion final sin corte: la del suizo tal cual", () => {
  const filas = suizo(5);
  assert.deepEqual(clasificacionFinal(filas, []).map((f) => f.id), ["j1", "j2", "j3", "j4", "j5"]);
});
