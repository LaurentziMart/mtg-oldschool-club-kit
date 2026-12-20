// Cronica epica del quiz, su mensaje para el grupo y el pie del retrato.

import test from "node:test";
import assert from "node:assert/strict";

import { cronicaDelQuiz, tiempoLegible, EPITETOS, CRONICAS_POR_NIVEL, TITULO } from "../../functions/_lib/quiz/cronica.js";
import { PERSONAJES_POR_NIVEL } from "../../functions/_lib/quiz/personajes.js";
import {
  mensajeResultadoQuiz,
  mensajeRetrato,
  claveResultadoQuiz,
  claveRetrato,
  PLANTILLAS_POR_DEFECTO,
} from "../../functions/_lib/evento/outbox.js";

const base = { semilla: "intento-1", jugador: "Ana", aciertos: 7, total: 10, duracionMs: 187400, nivelOrden: 4, personaje: "Serra Angel" };

test("el tiempo se lee como lo diria una persona", () => {
  assert.equal(tiempoLegible(48200), "48 s");
  assert.equal(tiempoLegible(180000), "3 min");
  assert.equal(tiempoLegible(187400), "3 min 7 s");
  assert.equal(tiempoLegible(-5), "0 s");
});

test("todos los personajes por defecto tienen epiteto", () => {
  for (const nombres of Object.values(PERSONAJES_POR_NIVEL)) {
    for (const nombre of nombres) assert.ok(EPITETOS[nombre] && EPITETOS[nombre].startsWith(nombre), nombre);
  }
});

test("la cronica es determinista y nombra al jugador, su criatura y sus aciertos", () => {
  const a = cronicaDelQuiz(base);
  const b = cronicaDelQuiz(base);
  assert.deepEqual(a, b);
  assert.equal(a.titulo, TITULO);
  assert.match(a.texto, /Ana/);
  assert.match(a.texto, /Serra Angel/);
  assert.doesNotMatch(a.texto, /\{[a-z]+\}/, "no quedan marcadores sin sustituir");
});

test("cada nivel tiene su tono y ninguna plantilla deja marcadores", () => {
  for (const orden of [1, 2, 3, 4, 5, 6]) {
    const aciertos = orden === 6 ? 10 : orden;
    const vistas = new Set();
    for (let i = 0; i < 40; i++) {
      const c = cronicaDelQuiz({ ...base, semilla: `s${i}`, nivelOrden: orden, aciertos });
      assert.doesNotMatch(c.texto, /\{|\}/, `nivel ${orden}`);
      assert.ok(c.texto.length < 330, `nivel ${orden}: ${c.texto.length} caracteres`);
      vistas.add(c.texto);
    }
    assert.equal(vistas.size, CRONICAS_POR_NIVEL[orden].length, `nivel ${orden}: salen todas las variantes`);
  }
});

test("las cronicas de pleno solo salen con todos los aciertos", () => {
  for (let i = 0; i < 30; i++) {
    const c = cronicaDelQuiz({ ...base, semilla: `x${i}`, nivelOrden: 6, aciertos: 9 });
    assert.doesNotMatch(c.texto, /Ni un solo error|resolvió todos/);
  }
});

test("sin personaje o sin jugador no hay cronica; un personaje propio sale con su nombre", () => {
  assert.equal(cronicaDelQuiz({ ...base, personaje: null }), null);
  assert.equal(cronicaDelQuiz({ ...base, jugador: "" }), null);
  assert.match(cronicaDelQuiz({ ...base, personaje: "Lord Cthulhu" }).texto, /Lord Cthulhu/);
});

test("el mensaje del grupo lleva titulo, nivel y cronica; sin nivel no deja el separador", () => {
  const cronica = cronicaDelQuiz(base);
  const texto = mensajeResultadoQuiz({}, { jugador: "Ana", aciertos: 7, total: 10, nivel: "Criatura poderosa", personaje: "Serra Angel", cronica });
  assert.equal(texto, `Crónica de Shandalar · Criatura poderosa\n${cronica.texto}`);
  const sinNivel = mensajeResultadoQuiz({}, { jugador: "Ana", cronica });
  assert.equal(sinNivel.split("\n")[0], "Crónica de Shandalar");
  assert.equal(mensajeResultadoQuiz({}, { jugador: "Ana", cronica: null }), "");
});

test("el pie del retrato es corto y las claves no se repiten", () => {
  assert.equal(mensajeRetrato({}, { jugador: "Ana", personaje: "Serra Angel" }), "Retrato de Shandalar: Ana como Serra Angel");
  assert.ok(PLANTILLAS_POR_DEFECTO.retrato.length < 80);
  assert.equal(claveResultadoQuiz("i1"), "quiz-result:i1");
  assert.equal(claveRetrato("img"), "portrait:img");
  assert.notEqual(claveRetrato("img", "manual-1"), claveRetrato("img"));
});
