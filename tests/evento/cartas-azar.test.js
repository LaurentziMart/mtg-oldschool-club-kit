// Pruebas de las cartas de azar del contador (public/evento-assets/cartas-azar.js):
// la cuenta de Mana Clash, el descarte al azar, los datos de las cartas y que
// todo lo que sale por pantalla esta traducido.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Los dos modulos son de navegador: se cargan sin DOM (solo tocan document
// dentro de las funciones) y se usa lo que dejan en window.
function cargar(ruta, extra) {
  const codigo = readFileSync(new URL(ruta, import.meta.url), "utf8");
  const ventana = { navigator: { languages: ["es-ES"] } };
  vm.runInNewContext(codigo, Object.assign({ window: ventana, globalThis: ventana, crypto, Math, Object, String, Number, RegExp, WeakMap }, extra || {}));
  return ventana;
}

// Lo que sale del vm lleva sus propios Array y Object: se copia para poder
// compararlo con deepEqual.
function propio(valor) {
  return JSON.parse(JSON.stringify(valor));
}

const { CartasAzar } = cargar("../../public/evento-assets/cartas-azar.js");
const { Idioma } = cargar("../../public/evento-assets/idioma.js", { localStorage: undefined });

// ---------------------------------------------------------------------
//  Mana Clash
// ---------------------------------------------------------------------
// Cada jugador que saca cruz se come 1; se acaba cuando las dos salen cara.
function simular(secuencia) {
  const dano = [0, 0];
  let fin = false;
  let tiradas = 0;
  for (const [caraYo, caraRival] of secuencia) {
    assert.equal(fin, false, "sigue tirando despues de acabar");
    const r = CartasAzar.logica.tirada(caraYo, caraRival);
    dano[0] += r.dano[0];
    dano[1] += r.dano[1];
    fin = r.fin;
    tiradas++;
  }
  return { dano, fin, tiradas };
}

test("una tirada de Mana Clash: cruz duele, dos caras acaban", () => {
  assert.deepEqual(propio(CartasAzar.logica.tirada(true, true)), { dano: [0, 0], fin: true });
  assert.deepEqual(propio(CartasAzar.logica.tirada(false, false)), { dano: [1, 1], fin: false });
  assert.deepEqual(propio(CartasAzar.logica.tirada(true, false)), { dano: [0, 1], fin: false });
  assert.deepEqual(propio(CartasAzar.logica.tirada(false, true)), { dano: [1, 0], fin: false });
});

test("un Mana Clash entero cuenta los daños de los dos", () => {
  const r = simular([[false, false], [true, false], [false, true], [true, true]]);
  assert.deepEqual(r.dano, [2, 2]);
  assert.equal(r.fin, true);
  assert.equal(r.tiradas, 4);
});

test("Mana Clash no se acaba hasta que las dos son cara", () => {
  // Una cara suelta no termina nada, por muchas que salgan.
  const largo = simular([[true, false], [true, false], [true, false], [true, true]]);
  assert.deepEqual(largo.dano, [0, 3]);
  assert.equal(largo.fin, true);
  // A la primera tambien puede acabarse sin un solo daño.
  const corto = simular([[true, true]]);
  assert.deepEqual(corto.dano, [0, 0]);
  assert.equal(corto.fin, true);
});

// ---------------------------------------------------------------------
//  Descarte al azar (Mind Twist, Hymn to Tourach)
// ---------------------------------------------------------------------
test("el descarte saca posiciones distintas, en orden y dentro de la mano", () => {
  for (let intento = 0; intento < 200; intento++) {
    const mano = 1 + (intento % 12);
    const cuantas = 1 + (intento % 4);
    const salen = CartasAzar.logica.posiciones(mano, cuantas);
    assert.equal(salen.length, Math.min(cuantas, mano));
    assert.equal(new Set(salen).size, salen.length, "hay posiciones repetidas");
    assert.deepEqual(propio(salen.slice().sort((a, b) => a - b)), propio(salen), "no salen en orden");
    for (const p of salen) assert.ok(p >= 1 && p <= mano, `posicion fuera de la mano: ${p}`);
  }
});

test("el descarte no pide mas cartas de las que hay", () => {
  assert.deepEqual(propio(CartasAzar.logica.posiciones(3, 9)), [1, 2, 3]);
  assert.deepEqual(propio(CartasAzar.logica.posiciones(4, 0)), []);
  assert.deepEqual(propio(CartasAzar.logica.posiciones(0, 2)), []);
});

test("el descarte puede sacar cualquier posicion de la mano", () => {
  // Con el sorteo siempre al principio o siempre al final salen los extremos.
  assert.deepEqual(propio(CartasAzar.logica.posiciones(5, 2, () => 0)), [1, 2]);
  assert.deepEqual(propio(CartasAzar.logica.posiciones(5, 2, (n) => n - 1)), [4, 5]);
  // Y con el azar de verdad, en 500 intentos salen todas alguna vez.
  const vistas = new Set();
  for (let i = 0; i < 500; i++) for (const p of CartasAzar.logica.posiciones(7, 2)) vistas.add(p);
  assert.equal(vistas.size, 7);
});

// ---------------------------------------------------------------------
//  Las cartas
// ---------------------------------------------------------------------
test("las cartas que hay y sus datos", () => {
  const nombres = propio(CartasAzar.cartas.map((c) => c.nombre));
  // Las siete cartas de moneda de Old School 93/94, mas el descarte al azar.
  assert.deepEqual(nombres.slice().sort(), [
    "Bottle of Suleiman", "Goblin Artisans", "Goblin Kites", "Mana Clash",
    "Mijae Djinn", "Mind Twist", "Orcish Captain", "Ydwen Efreet",
  ]);
  const ids = propio(CartasAzar.cartas.map((c) => c.id));
  assert.equal(new Set(ids).size, ids.length, "hay ids repetidos");
  for (const c of CartasAzar.cartas) {
    for (const campo of ["id", "nombre", "coleccion", "artista", "arte", "texto", "resumen", "modo"]) {
      assert.ok(c[campo], `${c.nombre}: falta ${campo}`);
    }
    // La ilustracion es una ruta de Scryfall (se enlaza, no se copia).
    assert.match(c.arte, /^[0-9a-f]\/[0-9a-f]\/[0-9a-f-]+\.jpg\?\d+$/, `${c.nombre}: ilustracion rara`);
    // Las de moneda dicen que pasa con cara y que pasa con cruz.
    if (c.modo === "simple" || c.modo === "botella") {
      assert.ok(c.gana && c.pierde, `${c.nombre}: falta que pasa con cara o con cruz`);
      assert.match(c.texto, /flip a coin/i, `${c.nombre}: el texto no habla de la moneda`);
    }
  }
  const mindTwist = CartasAzar.cartas.find((c) => c.id === "descarte-al-azar");
  assert.match(mindTwist.texto, /at random/i);
});

// ---------------------------------------------------------------------
//  Idiomas
// ---------------------------------------------------------------------
test("todo lo que sale por pantalla esta traducido", () => {
  const textos = CartasAzar.textos();
  assert.ok(textos.length > 30);
  for (const texto of textos) {
    for (const idioma of ["en", "da", "de"]) {
      const salida = Idioma.traducir(texto, idioma);
      assert.notEqual(salida, texto, `[${idioma}] sin traducir: ${texto}`);
    }
  }
});

test("la pestaña del contador avisa de las cartas de azar, tambien fuera de casa", () => {
  const html = readFileSync(new URL("../../public/evento/index.html", import.meta.url), "utf8");
  const aviso = /Dentro, en las opciones, están las cartas de azar: [^<]+/.exec(html);
  assert.ok(aviso, "la tarjeta del contador no nombra las cartas de azar");
  assert.match(html, /<script src="\/evento-assets\/cartas-azar\.js" defer><\/script>/);
  for (const idioma of ["en", "da", "de"]) {
    assert.notEqual(Idioma.traducir(aviso[0], idioma), aviso[0], `[${idioma}] sin traducir el aviso`);
  }
});
