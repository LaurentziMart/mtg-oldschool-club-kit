// Pruebas de la logica de sesion que no necesita base de datos:
// escalado del bloqueo y proteccion CSRF.

import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const { minutosDeBloqueo, estaBloqueado, comprobarCsrf, CONSTANTES_SESION } = await import(
  "../../functions/_lib/evento/sesion.js"
);

function peticion({ cookie = "", csrf = null, origin = null, url = "https://oraculo.example/api/evento/resultado" } = {}) {
  const cabeceras = new Headers();
  if (cookie) cabeceras.set("Cookie", cookie);
  if (csrf) cabeceras.set("X-CSRF-Token", csrf);
  if (origin) cabeceras.set("Origin", origin);
  return new Request(url, { method: "POST", headers: cabeceras });
}

test("el bloqueo escala por tandas de intentos fallidos", () => {
  // Por debajo del umbral no hay bloqueo.
  for (let i = 0; i < CONSTANTES_SESION.INTENTOS_ANTES_DE_BLOQUEAR; i++) {
    assert.equal(minutosDeBloqueo(i), 0, `${i} fallos no deberian bloquear`);
  }
  // Al alcanzarlo, bloqueo creciente.
  assert.equal(minutosDeBloqueo(5), 1);
  assert.equal(minutosDeBloqueo(9), 1);
  assert.equal(minutosDeBloqueo(10), 5);
  assert.equal(minutosDeBloqueo(15), 15);
  assert.equal(minutosDeBloqueo(20), 60);
  // No crece indefinidamente: se queda en el maximo.
  assert.equal(minutosDeBloqueo(100), 60);
});

test("estaBloqueado compara contra la hora actual", () => {
  const futuro = new Date(Date.now() + 60000).toISOString().replace("T", " ").slice(0, 19);
  const pasado = new Date(Date.now() - 60000).toISOString().replace("T", " ").slice(0, 19);

  assert.equal(estaBloqueado({ bloqueado_hasta: futuro }), true);
  assert.equal(estaBloqueado({ bloqueado_hasta: pasado }), false);
  assert.equal(estaBloqueado({ bloqueado_hasta: null }), false);
  assert.equal(estaBloqueado(null), false);
});

test("CSRF: rechaza si falta el token", () => {
  assert.equal(comprobarCsrf(peticion()).valido, false);
  assert.equal(comprobarCsrf(peticion({ cookie: "evt_csrf=abc123" })).valido, false, "sin cabecera");
  assert.equal(comprobarCsrf(peticion({ csrf: "abc123" })).valido, false, "sin cookie");
});

test("CSRF: rechaza si el token no coincide", () => {
  const r = comprobarCsrf(peticion({ cookie: "evt_csrf=abc123", csrf: "abc124" }));
  assert.equal(r.valido, false);
  assert.match(r.error, /CSRF/);
});

test("CSRF: acepta cuando cookie y cabecera coinciden", () => {
  const token = "a".repeat(64);
  assert.equal(comprobarCsrf(peticion({ cookie: `evt_csrf=${token}`, csrf: token })).valido, true);
});

test("CSRF: rechaza una peticion desde otro origen", () => {
  const token = "a".repeat(64);
  const r = comprobarCsrf(
    peticion({ cookie: `evt_csrf=${token}`, csrf: token, origin: "https://sitio-malicioso.example" })
  );
  assert.equal(r.valido, false);
  assert.match(r.error, /Origen/);
});

test("CSRF: acepta el origen propio", () => {
  const token = "a".repeat(64);
  const r = comprobarCsrf(
    peticion({ cookie: `evt_csrf=${token}`, csrf: token, origin: "https://oraculo.example" })
  );
  assert.equal(r.valido, true);
});

test("CSRF: lee la cookie correcta aunque haya otras", () => {
  const token = "b".repeat(64);
  const cookie = `oraculo_session=loquesea; evt_sesion=xyz; evt_csrf=${token}`;
  assert.equal(comprobarCsrf(peticion({ cookie, csrf: token })).valido, true);
});
