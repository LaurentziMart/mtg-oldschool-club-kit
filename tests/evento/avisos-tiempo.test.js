// Pruebas de los avisos automaticos de tiempo de ronda: que aviso toca en cada
// momento y cuando deja de valer.

import test from "node:test";
import assert from "node:assert/strict";

import { opcionesDeAvisos, hitos, hitoVigente, margenSegundos, AVISOS_POR_DEFECTO } from "../../functions/_lib/evento/avisos-tiempo.js";

const PEDIDO = opcionesDeAvisos({});

test("por defecto: cada 10 minutos, minuto a minuto en los 5 ultimos y al acabar", () => {
  assert.deepEqual(PEDIDO, AVISOS_POR_DEFECTO);
  assert.deepEqual(hitos(50, PEDIDO), [0, 1, 2, 3, 4, 5, 10, 20, 30, 40]);
});

test("no repite el total de la ronda (ya lo dice el inicio) y se adapta a rondas cortas", () => {
  assert.ok(!hitos(50, PEDIDO).includes(50));
  assert.deepEqual(hitos(12, PEDIDO), [0, 1, 2, 3, 4, 5, 10]);
  assert.deepEqual(hitos(4, PEDIDO), [0, 1, 2, 3]);
});

test("los ajustes del evento cambian los hitos y 0 apaga cada parte", () => {
  const cada15 = opcionesDeAvisos({ whatsapp_tiempo_cada_minutos: 15, whatsapp_tiempo_ultimos_minutos: 3 });
  assert.deepEqual(hitos(50, cada15), [0, 1, 2, 3, 15, 30, 45]);
  const soloFin = opcionesDeAvisos({ whatsapp_tiempo_cada_minutos: 0, whatsapp_tiempo_ultimos_minutos: 0 });
  assert.deepEqual(hitos(50, soloFin), [0]);
  const sinFin = opcionesDeAvisos({ whatsapp_tiempo_fin: false });
  assert.ok(!hitos(50, sinFin).includes(0));
  assert.equal(opcionesDeAvisos({ whatsapp_tiempo: false }).activo, false);
});

test("valores fuera de rango o raros no rompen nada", () => {
  const raro = opcionesDeAvisos({ whatsapp_tiempo_cada_minutos: "abc", whatsapp_tiempo_ultimos_minutos: 99 });
  assert.equal(raro.cada, 10);
  assert.equal(raro.ultimos, 15);
  assert.equal(hitoVigente(NaN, 50, PEDIDO), null);
});

test("toca el aviso justo al alcanzar su minuto", () => {
  assert.equal(hitoVigente(600, 50, PEDIDO), 10);
  assert.equal(hitoVigente(590, 50, PEDIDO), 10);
  assert.equal(hitoVigente(300, 50, PEDIDO), 5);
  assert.equal(hitoVigente(179, 50, PEDIDO), 3);
  assert.equal(hitoVigente(60, 50, PEDIDO), 1);
  assert.equal(hitoVigente(0, 50, PEDIDO), 0);
});

test("antes de un hito, o nada mas empezar la ronda, no toca ninguno", () => {
  assert.equal(hitoVigente(50 * 60, 50, PEDIDO), null);
  assert.equal(hitoVigente(49 * 60 + 30, 50, PEDIDO), null);
  assert.equal(hitoVigente(601, 50, PEDIDO), null);
});

test("pasado su margen, un aviso ya no vale: diria un tiempo que no es verdad", () => {
  // Los minuto a minuto admiten 45 s de retraso; los de cada 10, 150 s.
  assert.equal(margenSegundos(3, PEDIDO), 45);
  assert.equal(margenSegundos(10, PEDIDO), 150);
  assert.equal(hitoVigente(180 - 44, 50, PEDIDO), 3);
  assert.equal(hitoVigente(180 - 46, 50, PEDIDO), null);
  assert.equal(hitoVigente(600 - 149, 50, PEDIDO), 10);
  assert.equal(hitoVigente(600 - 151, 50, PEDIDO), null);
});

test("en tiempo extra solo vale el aviso de fin durante su margen", () => {
  assert.equal(hitoVigente(-30, 50, PEDIDO), 0);
  assert.equal(hitoVigente(-91, 50, PEDIDO), null);
});

test("con hitos muy seguidos gana siempre el ultimo alcanzado", () => {
  const cada2 = opcionesDeAvisos({ whatsapp_tiempo_cada_minutos: 2, whatsapp_tiempo_ultimos_minutos: 0 });
  assert.equal(hitoVigente(230, 20, cada2), 4);
  assert.equal(hitoVigente(100, 20, cada2), 2);
});
