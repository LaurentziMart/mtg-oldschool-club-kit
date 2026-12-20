// Pruebas de la parte pura del puente del cuadro: que toca a continuacion y
// de donde salen los puestos del suizo en las fases del corte.

import test from "node:test";
import assert from "node:assert/strict";

import { siguientePaso, semillasDelCuadro } from "../../functions/_lib/evento/cuadro-db.js";

const torneo = (rondas_suizas, plazas_corte) => ({ rondas_suizas, plazas_corte });
const evento = (estado = "en_curso") => ({ estado });
const ronda = (numero, fase, estado = "cerrada", mesas = 3) => ({ numero, fase, estado, mesas });

test("durante el suizo toca la siguiente ronda", () => {
  assert.equal(siguientePaso(evento(), torneo(3, 4), [ronda(1, "suizo")], 8).paso, "suizo");
  assert.equal(siguientePaso(evento("inscripcion"), torneo(3, 4), [], 8).paso, "suizo");
});

test("acabado el suizo toca la primera fase del corte que quepa", () => {
  const suizo = [ronda(1, "suizo"), ronda(2, "suizo")];
  assert.deepEqual(siguientePaso(evento(), torneo(2, 4), suizo, 9), { plazas: 4, plazas_configuradas: 4, paso: "semifinales" });
  assert.equal(siguientePaso(evento(), torneo(2, 8), suizo, 12).paso, "cuartos");
  // Con retirados, el Top 8 se queda en Top 4.
  const reducido = siguientePaso(evento(), torneo(2, 8), suizo, 6);
  assert.equal(reducido.paso, "semifinales");
  assert.equal(reducido.plazas, 4);
});

test("sin corte, acabado el suizo solo queda terminar", () => {
  assert.equal(siguientePaso(evento(), torneo(2, 0), [ronda(1, "suizo"), ronda(2, "suizo")], 8).paso, "terminar");
});

test("en el corte: semifinales llevan a la final y la final a terminar", () => {
  const conSemis = [ronda(1, "suizo"), ronda(2, "suizo"), ronda(3, "semifinales", "cerrada", 2)];
  assert.deepEqual(siguientePaso(evento("top_cut"), torneo(2, 4), conSemis, 9), { plazas: 4, plazas_configuradas: 4, paso: "final" });
  const conFinal = [...conSemis, ronda(4, "final", "en_curso", 1)];
  assert.equal(siguientePaso(evento("top_cut"), torneo(2, 4), conFinal, 9).paso, "terminar");
  assert.equal(siguientePaso(evento("finalizado"), torneo(2, 4), conFinal, 9).paso, "terminado");
});

test("una propuesta del corte aun no cuenta como fase empezada", () => {
  const rondas = [ronda(1, "suizo"), ronda(2, "suizo"), ronda(3, "semifinales", "propuesta", 2)];
  assert.equal(siguientePaso(evento(), torneo(2, 4), rondas, 9).paso, "semifinales");
});

test("los puestos del suizo se deducen de la primera fase del cuadro", () => {
  const semis = [
    { numero: 3, fase: "semifinales", mesa: 1, jugadorA: "ana", jugadorB: "dario" },
    { numero: 3, fase: "semifinales", mesa: 2, jugadorA: "bruno", jugadorB: "carla" },
    { numero: 4, fase: "final", mesa: 1, jugadorA: "dario", jugadorB: "bruno" },
  ];
  assert.deepEqual(semillasDelCuadro(semis), { ana: 1, dario: 4, bruno: 2, carla: 3 });
  assert.deepEqual(semillasDelCuadro([]), {});
});
