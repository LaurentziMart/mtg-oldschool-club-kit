// Pruebas del traductor de las paginas de los jugadores (public/evento-assets/idioma.js):
// todo lo que el servidor genera para el jugador (enunciados del quiz, niveles,
// cronicas, epitetos) tiene que salir en ingles, danes y aleman, sin restos
// en castellano.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

import { generarQuiz, NOMBRE_DE_NIVEL } from "../../functions/_lib/quiz/enigmas.js";
import { CRONICAS_POR_NIVEL, EPITETOS, cronicaDelQuiz, TITULO } from "../../functions/_lib/quiz/cronica.js";

// El modulo es de navegador: se carga sin DOM y se usa su traducir().
const codigo = readFileSync(new URL("../../public/evento-assets/idioma.js", import.meta.url), "utf8");
const ventana = { navigator: { languages: ["es-ES"] } };
vm.runInNewContext(codigo, { window: ventana, globalThis: ventana, localStorage: undefined, RegExp, Object, String, Number, WeakMap });
const { traducir } = ventana.Idioma;

// Palabras que delatan un texto sin traducir.
const CASTELLANO = /¿|¡|\b(enigmas?|cuál|cuánto|qué|carta|criaturas|tiene|ilustró|sabio|desde|hoy|ronda)\b/i;

function comprobar(texto) {
  for (const idioma of ["en", "da", "de"]) {
    const salida = traducir(texto, idioma);
    assert.notEqual(salida, texto, `[${idioma}] sin traducir: ${texto}`);
    assert.ok(!CASTELLANO.test(salida), `[${idioma}] queda castellano: ${salida}`);
  }
}

test("todos los enunciados del quiz salen traducidos", () => {
  const vistos = new Set();
  for (let i = 0; i < 300; i++) {
    for (const e of generarQuiz(`idioma-${i}`)) {
      if (vistos.has(e.enunciado)) continue;
      vistos.add(e.enunciado);
      // "¿Cuál de estas cartas cuesta {2}{B}?" llega partido por los simbolos de mana.
      if (e.plantilla === "cual_coste") comprobar(e.enunciado.split("{")[0].trim());
      else comprobar(e.enunciado);
    }
  }
  assert.ok(vistos.size > 500);
});

test("los nombres de dificultad y los niveles por defecto", () => {
  for (const nombre of Object.values(NOMBRE_DE_NIVEL)) {
    for (const idioma of ["en", "da", "de"]) assert.ok(traducir(nombre, idioma) !== nombre || nombre === "Normal", nombre);
  }
  for (const nivel of ["Carne de cañón", "Criatura humilde", "Aventurero", "Criatura poderosa", "Élite", "Leyenda del evento"]) {
    assert.notEqual(traducir(nivel, "en"), nivel);
  }
});

test("todas las cronicas, con cualquier epiteto, salen traducidas", () => {
  const plantillas = Object.values(CRONICAS_POR_NIVEL).flat().map((v) => (typeof v === "string" ? v : v.texto));
  assert.equal(plantillas.length, 18);
  let n = 0;
  for (const [orden, variantes] of Object.entries(CRONICAS_POR_NIVEL)) {
    for (const personaje of Object.keys(EPITETOS)) {
      for (let s = 0; s < variantes.length * 4; s++) {
        const cronica = cronicaDelQuiz({ semilla: `s${s}`, jugador: "Ana Pérez", aciertos: Number(orden) === 6 ? 10 : 6, total: 10, duracionMs: 187000, nivelOrden: Number(orden), personaje });
        for (const idioma of ["en", "da", "de"]) {
          const salida = traducir(cronica.texto, idioma);
          assert.notEqual(salida, cronica.texto, `[${idioma}] ${cronica.texto}`);
          assert.ok(salida.includes("Ana Pérez"), salida);
          assert.ok(!salida.includes(EPITETOS[personaje]), `[${idioma}] epiteto sin traducir: ${salida}`);
          n++;
        }
      }
    }
  }
  assert.ok(n > 500);
  assert.notEqual(traducir(TITULO, "en"), TITULO);
});

test("los textos con datos de la pantalla del jugador", () => {
  const casos = {
    "Ronda 2 de 5": ["Round 2 of 5", "Runde 2 af 5", "Runde 2 von 5"],
    "Semifinales: te toca la mesa 3.": ["Semifinals: you're at table 3.", "Semifinaler: du sidder ved bord 3.", "Halbfinale: Du spielst an Tisch 3."],
    "Enigma 9 · Legendario": ["Riddle 9 · Legendary", "Gåde 9 · Legendarisk", "Rätsel 9 · Legendär"],
    "7 de 10 · 2:31 · Aventurero": ["7 of 10 · 2:31 · Adventurer", "7 af 10 · 2:31 · Eventyrer", "7 von 10 · 2:31 · Abenteurer"],
    "Estás apuntado con «Cuervos de Ith».": ["You're signed up with “Cuervos de Ith”.", "Du er tilmeldt med »Cuervos de Ith«.", "Du bist mit „Cuervos de Ith“ angemeldet."],
    "  Mesa  ": ["  Table  ", "  Bord  ", "  Tisch  "],
    "Mesa 4 · contra Bea": ["Table 4 · vs Bea", "Bord 4 · mod Bea", "Tisch 4 · gegen Bea"],
  };
  for (const [es, [en, da, de]] of Object.entries(casos)) {
    assert.equal(traducir(es, "en"), en);
    assert.equal(traducir(es, "da"), da);
    assert.equal(traducir(es, "de"), de);
  }
  assert.equal(traducir("Mesa", "es"), "Mesa");
  assert.equal(traducir("Texto que no esta en el diccionario", "en"), "Texto que no esta en el diccionario");
});

test("aleman: se elige solo con un navegador en aleman y tiene su formato de fechas", () => {
  const otra = { navigator: { languages: ["de-AT", "en"] } };
  vm.runInNewContext(codigo, { window: otra, globalThis: otra, localStorage: undefined, RegExp, Object, String, Number, WeakMap });
  assert.equal(otra.Idioma.actual, "de");
  assert.equal(otra.Idioma.locale(), "de-DE");
  assert.ok(otra.Idioma.IDIOMAS.includes("de"));
  assert.equal(traducir("Clasificación final", "de"), "Endwertung");
  assert.equal(traducir("Texto que no esta en el diccionario", "de"), "Texto que no esta en el diccionario");
});
