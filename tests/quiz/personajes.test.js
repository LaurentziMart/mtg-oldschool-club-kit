// Personajes por defecto del quiz y marcas de tiempo del cronometro.

import test from "node:test";
import assert from "node:assert/strict";

import { personajesPorDefecto, PERSONAJES_POR_NIVEL } from "../../functions/_lib/quiz/personajes.js";
import { marcaMs, msDeMarca } from "../../functions/_lib/quiz/quiz-db.js";

test("cada nivel de la escala tiene personajes, todos con ilustracion y artista", () => {
  const lista = personajesPorDefecto();
  for (const orden of [1, 2, 3, 4, 5, 6]) {
    const delNivel = lista.filter((p) => p.orden === orden);
    assert.ok(delNivel.length >= 2, `nivel ${orden}`);
    assert.equal(delNivel.length, PERSONAJES_POR_NIVEL[orden].length, `falta alguna carta del nivel ${orden}`);
  }
  for (const p of lista) {
    assert.match(p.url_original, /^https:\/\/cards\.scryfall\.io\/art_crop\//, p.nombre);
    assert.match(p.scryfall_id, /^[0-9a-f-]{36}$/, p.nombre);
    assert.ok(p.artista && p.coleccion && p.anio >= 1993, p.nombre);
  }
});

test("los ejemplos del encargo estan en su nivel", () => {
  const nivelDe = (nombre) => personajesPorDefecto().find((p) => p.nombre === nombre).orden;
  assert.equal(nivelDe("Ornithopter"), 1);
  assert.equal(nivelDe("Mons's Goblin Raiders"), 2);
  assert.equal(nivelDe("Llanowar Elves"), 3);
  assert.equal(nivelDe("Serra Angel"), 4);
  assert.equal(nivelDe("Mahamoti Djinn"), 5);
  assert.equal(nivelDe("Serendib Efreet"), 5);
  assert.equal(nivelDe("Juzám Djinn"), 6);
});

test("el cronometro guarda milisegundos y se puede restar", () => {
  const inicio = new Date("2026-12-21T10:00:00.120Z");
  const fin = new Date("2026-12-21T10:03:42.580Z");
  assert.equal(marcaMs(inicio), "2026-12-21 10:00:00.120");
  assert.equal(msDeMarca(marcaMs(fin)) - msDeMarca(marcaMs(inicio)), 222460);
  // Sigue ordenando bien frente a las marcas sin milisegundos de datetime('now').
  assert.ok(marcaMs(inicio) > "2026-12-21 09:59:59" && marcaMs(inicio) < "2026-12-21 10:00:01");
});
