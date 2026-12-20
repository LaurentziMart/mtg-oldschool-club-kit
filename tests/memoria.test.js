// Pruebas de la memoria del agente (scripts/memoria.mjs y .agente/).
//
// La memoria se sube a git, así que lo que de verdad importa es que el
// comprobador cace un secreto pegado por descuido. Lo demás es que el índice y
// los ficheros no se desincronicen, que es como la memoria deja de leerse.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { leerCabecera, enlacesDe, revisarSecretos, comprobar, construirIndice, cargar, TIPOS } from "../scripts/memoria.mjs";

const uno = (campos = {}, cuerpo = "Un hecho.") => ({
  fichero: (campos.nombre || "x") + ".md",
  texto: `---\nnombre: ${campos.nombre || "x"}\ndescripcion: ${campos.descripcion || "d"}\ntipo: ${campos.tipo || "decision"}\nfecha: ${campos.fecha || "2026-12-20"}\n---\n\n${cuerpo}\n`,
  get cabecera() { return leerCabecera(this.texto); },
});

test("lee la cabecera", () => {
  const c = leerCabecera("---\nnombre: hola\ntipo: club\n---\n\ncuerpo");
  assert.equal(c.nombre, "hola");
  assert.equal(c.tipo, "club");
});

test("sin cabecera devuelve null", () => {
  assert.equal(leerCabecera("solo texto"), null);
});

test("encuentra los enlaces entre recuerdos", () => {
  assert.deepEqual(enlacesDe("ver [[uno]] y tambien [[otro-mas]]"), ["uno", "otro-mas"]);
});

// --- lo importante: que no se cuele un secreto ------------------------------

test("caza un secreto con su valor", () => {
  assert.ok(revisarSecretos("---\n---\nADMIN_PASSWORD=loquesea123").length);
  assert.ok(revisarSecretos("---\n---\nEVENTO_PIN_PEPPER = abc12345xyz").length);
});

test("caza una contrasena escrita en prosa", () => {
  assert.ok(revisarSecretos("---\n---\nLa contraseña es Patatas1234").length);
  assert.ok(revisarSecretos("---\n---\nla clave: SuperSecreto99").length);
});

test("caza una clave privada pegada entera", () => {
  assert.ok(revisarSecretos("---\n---\n-----BEGIN PRIVATE KEY-----\nMIIE").length);
});

test("caza una cadena larguisima, que suele ser una clave", () => {
  assert.ok(revisarSecretos("---\n---\nvalor: " + "a".repeat(45)).length);
});

test("NO se queja de hablar de los secretos sin decirlos", () => {
  // Esto es justo lo que SÍ queremos en la memoria.
  const bueno = "---\n---\nLa contraseña del panel vive en el .env, en ADMIN_PASSWORD. No la cambies.";
  assert.deepEqual(revisarSecretos(bueno), []);
});

test("no mira la cabecera, solo el cuerpo", () => {
  // «descripcion: ... la contraseña es obligatoria ...» no es un secreto.
  const texto = "---\ndescripcion: explica donde esta la contraseña del panel\n---\n\nCuerpo limpio.";
  assert.deepEqual(revisarSecretos(texto), []);
});

// --- el indice y los ficheros tienen que cuadrar ----------------------------

test("se queja si falta un campo", () => {
  const r = uno();
  r.texto = r.texto.replace(/^descripcion: .*$/m, "");
  assert.ok(comprobar([{ ...r, cabecera: leerCabecera(r.texto) }]).some((p) => p.includes("descripcion")));
});

test("se queja de un tipo inventado", () => {
  const r = uno({ tipo: "cosas" });
  assert.ok(comprobar([{ ...r, cabecera: r.cabecera }]).some((p) => p.includes("cosas")));
});

test("se queja si el nombre de dentro no cuadra con el fichero", () => {
  const r = uno({ nombre: "uno" });
  r.fichero = "otro.md";
  assert.ok(comprobar([{ ...r, cabecera: r.cabecera }]).some((p) => p.includes("no cuadra")));
});

test("se queja de dos recuerdos con el mismo nombre", () => {
  const a = uno({ nombre: "igual" });
  const b = uno({ nombre: "igual" });
  const problemas = comprobar([{ ...a, cabecera: a.cabecera }, { ...b, cabecera: b.cabecera }]);
  assert.ok(problemas.some((p) => p.includes("dos recuerdos")));
});

test("se queja de una fecha relativa o mal puesta", () => {
  const r = uno({ fecha: "ayer" });
  assert.ok(comprobar([{ ...r, cabecera: r.cabecera }]).some((p) => p.includes("AAAA-MM-DD")));
});

test("se queja de un recuerdo que no esta en el indice", () => {
  const r = uno({ nombre: "recuerdo-fantasma" });
  assert.ok(comprobar([{ ...r, cabecera: r.cabecera }]).some((p) => p.includes("MEMORIA.md no menciona")));
});

test("el indice agrupa por tipo y enlaza a cada fichero", () => {
  const a = uno({ nombre: "una-decision", tipo: "decision", descripcion: "porque si" });
  const b = uno({ nombre: "un-fallo", tipo: "incidencia", descripcion: "se rompio" });
  const indice = construirIndice([{ ...a, cabecera: a.cabecera }, { ...b, cabecera: b.cabecera }]);
  assert.match(indice, /\[una-decision\]\(memoria\/una-decision\.md\) — porque si/);
  assert.match(indice, /\[un-fallo\]\(memoria\/un-fallo\.md\) — se rompio/);
  assert.ok(indice.indexOf("Decisiones") < indice.indexOf("Incidencias"));
});

// --- la memoria de verdad que viaja en el repositorio -----------------------

test("la memoria incluida en el kit esta sana", () => {
  const problemas = comprobar();
  assert.deepEqual(problemas, [], "pasa «npm run memoria» para ver el detalle");
});

test("la memoria incluida trae algo de lo aprendido", () => {
  const recuerdos = cargar();
  assert.ok(recuerdos.length >= 8, "solo " + recuerdos.length + " recuerdos");
  const tipos = new Set(recuerdos.map((r) => r.cabecera.tipo));
  assert.ok(tipos.has("decision") && tipos.has("incidencia"));
});

test("todo recuerdo explica el porque", () => {
  // Un hecho sin su razon no se respeta: dentro de seis meses alguien lo salta.
  for (const r of cargar()) {
    assert.match(r.texto, /\*\*Por qu[eé]:\*\*/, r.fichero + " no dice por qué");
  }
});

test("los enlaces [[...]] apuntan a recuerdos que existen", () => {
  const recuerdos = cargar();
  const nombres = new Set(recuerdos.map((r) => r.cabecera.nombre));
  for (const r of recuerdos) {
    for (const destino of enlacesDe(r.texto)) {
      assert.ok(nombres.has(destino), r.fichero + " enlaza a [[" + destino + "]], que no existe");
    }
  }
});

test("el LEEME explica el formato y la regla de los secretos", () => {
  const leeme = readFileSync(new URL("../.agente/LEEME.md", import.meta.url), "utf8");
  for (const tipo of TIPOS) assert.ok(leeme.includes("`" + tipo + "`"), "el LEEME no explica el tipo " + tipo);
  assert.match(leeme, /Nunca un secreto/i);
});
