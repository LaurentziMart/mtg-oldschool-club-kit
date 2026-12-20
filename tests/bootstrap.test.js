// Pruebas del arranque guiado (scripts/bootstrap.mjs).
//
// Lo que importa aqui no es que el script se vea bonito, sino que no pierda
// datos: el .env lo escribe una persona a mano y el script lo reescribe. Si se
// come un comentario, una clave o el valor que alguien acaba de poner, esa
// persona no tiene forma de saberlo.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { leerEnv, ponerEnEnv, claveAleatoria, loQueFalta } from "../scripts/bootstrap.mjs";

const EJEMPLO = readFileSync(new URL("../.env.ejemplo", import.meta.url), "utf8");

test("lee claves y valores, y pasa de comentarios y lineas vacias", () => {
  const v = leerEnv("# un comentario\n\nA=1\n  B = dos  \n#C=3\n");
  assert.deepEqual(v, { A: "1", B: "dos" });
});

test("un valor con signos igual se lee entero", () => {
  // Las claves VAPID y las aleatorias en base64url pueden llevar «=» al final.
  const v = leerEnv("SESSION_SECRET=abc=def==\n");
  assert.equal(v.SESSION_SECRET, "abc=def==");
});

test("poner un valor no se lleva por delante los comentarios", () => {
  const original = "# explicacion importante\nA=\n# otra\nB=2\n";
  const salida = ponerEnEnv(original, "A", "nuevo");
  assert.match(salida, /# explicacion importante/);
  assert.match(salida, /# otra/);
  assert.equal(leerEnv(salida).A, "nuevo");
  assert.equal(leerEnv(salida).B, "2", "no toca las demas");
});

test("poner un valor respeta el orden del fichero", () => {
  const salida = ponerEnEnv("A=1\nB=2\nC=3\n", "B", "x");
  assert.deepEqual(Object.keys(leerEnv(salida)), ["A", "B", "C"]);
});

test("una clave que no estaba se anade al final", () => {
  const salida = ponerEnEnv("A=1\n", "NUEVA", "v");
  assert.equal(leerEnv(salida).NUEVA, "v");
  assert.equal(leerEnv(salida).A, "1");
});

test("no confunde una clave con otra que empieza igual", () => {
  // VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY, o ADMIN_USER y ADMIN_USERNAME.
  const salida = ponerEnEnv("VAPID_PUBLIC_KEY=pub\nVAPID_PRIVATE_KEY=priv\n", "VAPID_PRIVATE_KEY", "nueva");
  const v = leerEnv(salida);
  assert.equal(v.VAPID_PUBLIC_KEY, "pub", "la publica no se toca");
  assert.equal(v.VAPID_PRIVATE_KEY, "nueva");
});

test("no escribe dentro de un comentario que contenga la clave", () => {
  const original = "# ADMIN_PASSWORD=no-esto\nADMIN_PASSWORD=\n";
  const salida = ponerEnEnv(original, "ADMIN_PASSWORD", "real");
  assert.match(salida, /# ADMIN_PASSWORD=no-esto/, "el comentario sigue igual");
  assert.equal(leerEnv(salida).ADMIN_PASSWORD, "real");
});

test("las claves aleatorias son largas, distintas y sin caracteres raros", () => {
  const a = claveAleatoria();
  const b = claveAleatoria();
  assert.notEqual(a, b);
  assert.ok(a.length >= 60, "corta: " + a.length);
  // base64url: nada que rompa un fichero de tipo CLAVE=valor.
  assert.match(a, /^[A-Za-z0-9_-]+$/);
});

test("el .env.ejemplo tiene todas las claves que el codigo espera", () => {
  const v = leerEnv(EJEMPLO);
  for (const clave of [
    "ADMIN_USER", "ADMIN_PASSWORD", "VAPID_SUBJECT",
    "SESSION_SECRET", "EVENTO_PIN_PEPPER", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY",
  ]) {
    assert.ok(clave in v, "falta " + clave + " en .env.ejemplo");
  }
});

test("el .env.ejemplo no lleva ningun secreto de verdad", () => {
  const v = leerEnv(EJEMPLO);
  for (const clave of ["ADMIN_PASSWORD", "SESSION_SECRET", "EVENTO_PIN_PEPPER", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"]) {
    assert.equal(v[clave], "", clave + " deberia estar vacia en el ejemplo");
  }
});

test("recien copiado del ejemplo, pide la contrasena y el correo", () => {
  assert.deepEqual(loQueFalta(leerEnv(EJEMPLO)).sort(), ["ADMIN_PASSWORD", "VAPID_SUBJECT"]);
});

test("el correo de ejemplo no cuela como relleno", () => {
  // Dejarlo puesto mandaria avisos push con un contacto que no existe.
  const v = leerEnv(EJEMPLO);
  v.ADMIN_PASSWORD = "algo";
  assert.deepEqual(loQueFalta(v), ["VAPID_SUBJECT"]);
  v.VAPID_SUBJECT = "mailto:hola@clubdragon.org";
  assert.deepEqual(loQueFalta(v), []);
});

test("una vez relleno, no pide nada mas", () => {
  let texto = EJEMPLO;
  texto = ponerEnEnv(texto, "ADMIN_PASSWORD", "una-larga");
  texto = ponerEnEnv(texto, "VAPID_SUBJECT", "mailto:hola@ejemplo.org");
  texto = ponerEnEnv(texto, "SESSION_SECRET", claveAleatoria());
  texto = ponerEnEnv(texto, "EVENTO_PIN_PEPPER", claveAleatoria());
  assert.deepEqual(loQueFalta(leerEnv(texto)), []);
});

test("el bootstrap nunca imprime el valor de un secreto", () => {
  const fuente = readFileSync(new URL("../scripts/bootstrap.mjs", import.meta.url), "utf8");
  // Los console.log del script no deben interpolar valores del .env.
  for (const linea of fuente.split("\n")) {
    if (!linea.includes("console.log")) continue;
    assert.ok(
      !/valores\[|valor\b|par\./.test(linea) || linea.includes("ADMIN_USER"),
      "esta linea podria sacar un secreto por pantalla: " + linea.trim()
    );
  }
});

test("los secretos se pasan a wrangler por la entrada estandar, no en la orden", () => {
  // En la linea de comandos quedarian en el historial de la terminal y los
  // veria cualquiera que mire la lista de procesos.
  const fuente = readFileSync(new URL("../scripts/bootstrap.mjs", import.meta.url), "utf8");
  assert.match(fuente, /input:\s*valor/);
  assert.ok(!/secret", "put", clave, valor/.test(fuente), "el valor no puede ir como argumento");
});

test("el .env esta en .gitignore", () => {
  const ignorados = readFileSync(new URL("../.gitignore", import.meta.url), "utf8").split(/\r?\n/).map((l) => l.trim());
  assert.ok(ignorados.includes(".env"), "sin esto, la primera persona que lo use sube su contrasena a git");
  assert.ok(ignorados.includes(".dev.vars"));
});
