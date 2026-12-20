// Pruebas del telefono de contacto: formato que acepta wa.me.

import test from "node:test";
import assert from "node:assert/strict";

import { normalizarTelefono } from "../../functions/_lib/evento/contacto.js";

test("un movil espanol sin prefijo recibe el 34", () => {
  assert.equal(normalizarTelefono("600 11 22 33"), "34600112233");
  assert.equal(normalizarTelefono("600-112-233"), "34600112233");
  assert.equal(normalizarTelefono("(600) 112 233"), "34600112233");
});

test("con prefijo internacional se respeta y se quita el + o el 00", () => {
  assert.equal(normalizarTelefono("+34 600 11 22 33"), "34600112233");
  assert.equal(normalizarTelefono("0033 6 12 34 56 78"), "33612345678");
  assert.equal(normalizarTelefono("+1 415 555 0100"), "14155550100");
});

test("lo que no parece un telefono se rechaza", () => {
  assert.equal(normalizarTelefono(""), null);
  assert.equal(normalizarTelefono(null), null);
  assert.equal(normalizarTelefono("12345"), null);
  assert.equal(normalizarTelefono("600 11 22 3a"), null);
  assert.equal(normalizarTelefono("+12345678901234567"), null);
});
