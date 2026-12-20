// Validacion y limpieza de las fotos que suben los jugadores.
//
// El caso que motivo la limpieza: el Safari del iPhone escribe un segmento Exif
// propio al exportar el lienzo, y antes eso dejaba a los iPhone sin poder subir
// ninguna foto ("La foto conserva metadatos (EXIF)").

import test from "node:test";
import assert from "node:assert/strict";

import { limpiarJpeg, tieneExif, validarFoto, dimensionesJpeg, tipoPorBytes } from "../../functions/_lib/evento/imagen.js";

const seg = (marcador, carga) => [0xff, marcador, (carga.length + 2) >> 8, (carga.length + 2) & 255, ...carga];
const texto = (s) => [...new TextEncoder().encode(s)];

// SOF0 de 8 bits con las dimensiones dadas y un componente.
const sof = (ancho, alto) => seg(0xc0, [8, alto >> 8, alto & 255, ancho >> 8, ancho & 255, 1, 1, 0x11, 0]);

const APP0_JFIF = seg(0xe0, [...texto("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const APP1_EXIF = seg(0xe1, [...texto("Exif"), 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 0]);
const APP1_XMP = seg(0xe1, texto("http://ns.adobe.com/xap/1.0/\u0000<x:xmpmeta/>"));
const APP2_ICC = seg(0xe2, [...texto("ICC_PROFILE"), 0, 1, 1, 0, 0, 0, 0]);
const APP13_IPTC = seg(0xed, texto("Photoshop 3.0\u0000"));
const COMENTARIO = seg(0xfe, texto("hecha con un movil"));
const DQT = seg(0xdb, [0, ...new Array(64).fill(16)]);
const COLA = [0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0, 0x12, 0x34, 0xff, 0xd9]; // SOS + datos + EOI

const jpeg = (...partes) => Uint8Array.from([0xff, 0xd8, ...partes.flat()]);

test("un JPEG limpio se devuelve tal cual, sin copiarlo", () => {
  const bytes = jpeg(APP0_JFIF, DQT, sof(1024, 768), COLA);
  assert.equal(limpiarJpeg(bytes), bytes);
  assert.equal(tieneExif(bytes), false);
});

test("quita Exif, XMP, IPTC y comentarios, y conserva imagen, JFIF e ICC", () => {
  const sucio = jpeg(APP0_JFIF, APP1_EXIF, APP2_ICC, APP1_XMP, APP13_IPTC, COMENTARIO, DQT, sof(800, 600), COLA);
  const limpio = limpiarJpeg(sucio);
  assert.ok(limpio && limpio !== sucio);
  assert.equal(tieneExif(limpio), false);
  assert.equal(tipoPorBytes(limpio), "image/jpeg");
  assert.deepEqual(dimensionesJpeg(limpio), { ancho: 800, alto: 600 });
  // Se queda solo lo que dice como se ve la foto, y la imagen entera.
  assert.ok(limpio.length < sucio.length);
  assert.equal(limpio.length, jpeg(APP0_JFIF, APP2_ICC, DQT, sof(800, 600), COLA).length);
  const final = [...limpio.subarray(limpio.length - COLA.length)];
  assert.deepEqual(final, COLA);
  assert.ok(!buscar(limpio, texto("Photoshop")), "no quedan metadatos de IPTC");
  assert.ok(!buscar(limpio, texto("movil")), "no queda el comentario");
  assert.ok(buscar(limpio, texto("ICC_PROFILE")), "el perfil de color se queda");
});

test("la foto del iPhone (Exif tras el JFIF) se acepta y se guarda sin metadatos", () => {
  const iphone = jpeg(APP0_JFIF, APP1_EXIF, DQT, sof(1280, 960), COLA);
  assert.equal(tieneExif(iphone), true, "asi llega del movil");
  const r = validarFoto(iphone);
  assert.equal(r.valida, true);
  assert.equal(r.ancho, 1280);
  assert.equal(r.metadatos_quitados, true);
  assert.equal(tieneExif(r.bytes), false, "lo que se guarda no lleva Exif");
});

test("lo que no es un JPEG entero se rechaza", () => {
  assert.equal(limpiarJpeg(jpeg(APP0_JFIF, DQT, sof(800, 600))), null, "sin el comienzo de la imagen");
  assert.equal(limpiarJpeg(Uint8Array.from([0xff, 0xd8, 0x00, 0x01, 0x02])), null, "basura tras la cabecera");
  assert.equal(limpiarJpeg(jpeg([0xff, 0xe1, 0xff, 0xf0], COLA)), null, "un segmento mas largo que el fichero");
  assert.equal(validarFoto(Uint8Array.from([0xff, 0xd8, 0xff, 0x00, 0x01])).valida, false);
});

test("las comprobaciones de siempre siguen en pie", () => {
  assert.equal(validarFoto(new Uint8Array(0)).valida, false);
  assert.equal(validarFoto(Uint8Array.from(texto("<html>"))).valida, false, "no es JPEG");
  assert.equal(validarFoto(jpeg(DQT, sof(100, 100), COLA)).valida, false, "demasiado pequena");
  assert.equal(validarFoto(jpeg(DQT, sof(4096, 3000), COLA)).valida, false, "demasiado grande");
  assert.equal(validarFoto(jpeg(DQT, sof(800, 600), COLA, new Array(1700000).fill(0))).valida, false, "pesa demasiado");
});

function buscar(bytes, aguja) {
  for (let i = 0; i + aguja.length <= bytes.length; i++) {
    let coincide = true;
    for (let j = 0; j < aguja.length; j++) {
      if (bytes[i + j] !== aguja[j]) {
        coincide = false;
        break;
      }
    }
    if (coincide) return true;
  }
  return false;
}
