// Pruebas del PIN de participante.
// Se ejecutan con el WebCrypto de Node, que es la misma API que expone el
// runtime de Cloudflare Workers.

import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";

// El modulo usa crypto global, como en Workers.
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const { generarPin, hashearPin, verificarPin, comparacionConstante, ITERACIONES_PIN } = await import(
  "../../functions/_lib/evento/pin.js"
);

const PEPPER = "pepper-de-pruebas-no-usar-en-produccion";

test("genera PIN de seis cifras", () => {
  for (let i = 0; i < 200; i++) {
    const pin = generarPin();
    assert.match(pin, /^\d{6}$/, `PIN invalido: ${pin}`);
  }
});

test("nunca genera secuencias ni repeticiones evidentes", () => {
  const prohibidos = new Set([
    "000000", "111111", "222222", "999999",
    "123456", "234567", "654321", "098765",
    "121212", "123123",
  ]);
  for (let i = 0; i < 2000; i++) {
    const pin = generarPin();
    assert.ok(!prohibidos.has(pin), `se genero un PIN debil: ${pin}`);
  }
});

test("los PIN generados se reparten (no son constantes)", () => {
  const vistos = new Set();
  for (let i = 0; i < 300; i++) vistos.add(generarPin());
  assert.ok(vistos.size > 250, `demasiada repeticion: ${vistos.size} distintos de 300`);
});

test("el hash verifica el PIN correcto y rechaza el incorrecto", async () => {
  const pin = "482913";
  const guardado = await hashearPin(pin, PEPPER);

  assert.equal(await verificarPin(pin, guardado, PEPPER), true);
  assert.equal(await verificarPin("482914", guardado, PEPPER), false);
  assert.equal(await verificarPin("000000", guardado, PEPPER), false);
});

test("el mismo PIN con distinta sal produce hashes distintos", async () => {
  const a = await hashearPin("482913", PEPPER);
  const b = await hashearPin("482913", PEPPER);
  assert.notEqual(a.sal, b.sal, "cada PIN debe tener su propia sal");
  assert.notEqual(a.hash, b.hash, "sales distintas deben dar hashes distintos");
});

test("sin el pepper correcto el PIN no valida", async () => {
  const guardado = await hashearPin("482913", PEPPER);
  assert.equal(await verificarPin("482913", guardado, "otro-pepper"), false);
  await assert.rejects(() => verificarPin("482913", guardado, ""), /EVENTO_PIN_PEPPER/);
});

test("el PIN no aparece en el material guardado", async () => {
  const pin = "482913";
  const guardado = await hashearPin(pin, PEPPER);
  const serializado = JSON.stringify(guardado);
  assert.ok(!serializado.includes(pin), "el PIN no puede aparecer en lo que se persiste");
  assert.equal(guardado.iteraciones, ITERACIONES_PIN);
});

test("rechaza entradas que no son de seis digitos", async () => {
  const guardado = await hashearPin("482913", PEPPER);
  for (const malo of ["", "12345", "1234567", "abcdef", "48291a", null, undefined]) {
    assert.equal(await verificarPin(malo, guardado, PEPPER), false, `deberia rechazar ${malo}`);
  }
});

test("la comparacion constante distingue correctamente", () => {
  assert.equal(comparacionConstante("abc", "abc"), true);
  assert.equal(comparacionConstante("abc", "abd"), false);
  assert.equal(comparacionConstante("abc", "ab"), false);
});

test("hashear un PIN cabe en el limite de CPU de Cloudflare", async () => {
  // Cloudflare corta a los 10 ms de CPU por peticion. Aqui medimos tiempo de
  // reloj en un ordenador cualquiera, que no es lo mismo: una sola medida
  // recoge cualquier pico del sistema (un antivirus, la GPU trabajando) y
  // falla sin que nada se haya roto. Por eso tomamos la mediana de varias y
  // dejamos un margen amplio; lo que se vigila es que nadie suba las
  // iteraciones del hash de golpe, no el milisegundo exacto.
  const PASADAS = 7;
  const tiempos = [];
  await hashearPin("482913", PEPPER); // calentamiento
  for (let i = 0; i < PASADAS; i++) {
    const inicio = process.hrtime.bigint();
    await hashearPin("482913", PEPPER);
    tiempos.push(Number(process.hrtime.bigint() - inicio) / 1e6);
  }
  tiempos.sort((a, b) => a - b);
  const mediana = tiempos[Math.floor(PASADAS / 2)];

  assert.ok(
    mediana < 30,
    `hashear tarda ${mediana.toFixed(2)} ms de mediana. El limite de Cloudflare ` +
      `son 10 ms de CPU: con este margen, en produccion se pasaria. Mira si ` +
      `alguien ha subido las iteraciones en functions/_lib/evento/pin.js.`
  );
  if (mediana > 9) {
    console.log(`    aviso: hashear va justo (${mediana.toFixed(2)} ms de mediana).` +
      " Si tu ordenador no es lento, revisa las iteraciones del hash.");
  }
});
