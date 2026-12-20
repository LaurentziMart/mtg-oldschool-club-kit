// Instrucciones para el modelo de los retratos y validacion de lo que entrega.

import test from "node:test";
import assert from "node:assert/strict";

import { promptDelRetrato, semillaDe, DESCRIPCIONES } from "../../functions/_lib/retratos/prompts.js";
import { validarRetrato, limpiarInforme, opcionesDeRetratos } from "../../functions/_lib/retratos/retratos-db.js";
import { PERSONAJES_POR_NIVEL } from "../../functions/_lib/quiz/personajes.js";

test("cada personaje por defecto tiene descripcion para el modelo", () => {
  for (const nombres of Object.values(PERSONAJES_POR_NIVEL)) {
    for (const nombre of nombres) assert.ok(DESCRIPCIONES[nombre], nombre);
  }
});

test("el prompt usa la foto como identidad y la carta como escena y estilo", () => {
  const p = promptDelRetrato({ nombre: "Serra Angel", carta_nombre: "Serra Angel", prompt: "" });
  assert.match(p, /image 1/);
  assert.match(p, /image 2/);
  assert.match(p, /Serra Angel/);
  assert.match(p, /great brown feathered wings/);
  assert.match(p, /Keep the person recognizable/);
  assert.match(p, /No text/);
});

// Lo que se aprendio en la primera prueba real: si no se pide transformar a la
// persona en lo que hay en la carta, el modelo pinta una escena suya.
test("el prompt manda transformar a la persona en la criatura de la carta", () => {
  for (const carta of Object.keys(DESCRIPCIONES)) {
    const p = promptDelRetrato({ nombre: carta, carta_nombre: carta, prompt: "" });
    assert.match(p, /^Transform the person from image 1 into the scene painted in image 2/, carta);
    assert.match(p, /the person becomes /, carta);
    assert.match(p, /Copy the painting of image 2/, carta);
  }
});

test("el prompt propio del organizador sustituye a la descripcion por defecto", () => {
  const p = promptDelRetrato({ nombre: "Serra Angel", carta_nombre: "Serra Angel", prompt: "a knight made of light" });
  assert.match(p, /a knight made of light/);
  assert.doesNotMatch(p, /feathered wings/);
});

test("la semilla es estable por imagen y distinta entre imagenes", () => {
  assert.equal(semillaDe("a"), semillaDe("a"));
  assert.notEqual(semillaDe("a"), semillaDe("b"));
  assert.ok(Number.isSafeInteger(semillaDe("a")) && semillaDe("a") >= 0);
});

function jpeg(ancho, alto, { exif = false } = {}) {
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, alto >> 8, alto & 255, ancho >> 8, ancho & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  const app1 = exif ? [0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0, 0] : [];
  return Uint8Array.from([0xff, 0xd8, ...app1, ...sof, 0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]);
}

test("solo se aceptan retratos JPEG de tamano razonable y sin EXIF", () => {
  assert.equal(validarRetrato(jpeg(1024, 1024)).valida, true);
  assert.equal(validarRetrato(jpeg(100, 100)).valida, false);
  assert.equal(validarRetrato(jpeg(4096, 1024)).valida, false);
  assert.equal(validarRetrato(jpeg(1024, 1024, { exif: true })).valida, false);
  assert.equal(validarRetrato(new TextEncoder().encode("<html>")).valida, false);
  assert.equal(validarRetrato(new Uint8Array(0)).valida, false);
});

test("del informe del generador solo se guardan campos conocidos, cortos y en ASCII", () => {
  const limpio = limpiarInforme({ workflow: "retrato_v1", modelos: ["flux-2-klein-4b-fp8.safetensors"], pasos: "4", duracion_ms: 5300, foto: "base64...", nombre: "Ana Núñez", simulado: true });
  assert.deepEqual(limpio, { workflow: "retrato_v1", pasos: 4, duracion_ms: 5300, simulado: true, modelos: ["flux-2-klein-4b-fp8.safetensors"] });
  assert.deepEqual(limpiarInforme(null), {});
});

test("por defecto los retratos se piden solos, sin revision y van a WhatsApp", () => {
  assert.deepEqual(opcionesDeRetratos({}), { activos: true, revision: false, whatsapp: true });
  assert.deepEqual(opcionesDeRetratos({ retratos_activos: false, retratos_revision: true, whatsapp_retratos: false }), { activos: false, revision: true, whatsapp: false });
});
