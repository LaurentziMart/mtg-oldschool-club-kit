// El ZIP que se descarga desde la mesa de control (pestana WhatsApp) tiene que
// ser la extension actual, completa y sin la configuracion local de nadie.

import test from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";

import { PAQUETE_EXTENSION, PAQUETE_EXTENSION_BASE64 } from "../../functions/_lib/evento/extension-paquete.js";
import { FICHEROS, CARPETA_EN_ZIP, leerFichero, crc32 } from "../../scripts/empaquetar-extension.mjs";

const REEMPAQUETAR = "el paquete esta atrasado: ejecuta npm.cmd run ext:empaquetar";
const zip = Buffer.from(PAQUETE_EXTENSION_BASE64, "base64");

// Lector minimo de ZIP: directorio central -> cabecera local -> datos.
function leerZip(buf) {
  const fin = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(fin >= 0, "falta el final del directorio central");
  const total = buf.readUInt16LE(fin + 10);
  let p = buf.readUInt32LE(fin + 16);
  const entradas = [];
  for (let i = 0; i < total; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50, "entrada del directorio central");
    const metodo = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const comprimido = buf.readUInt32LE(p + 20);
    const tamano = buf.readUInt32LE(p + 24);
    const largoNombre = buf.readUInt16LE(p + 28);
    const largoExtra = buf.readUInt16LE(p + 30);
    const largoComentario = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nombre = buf.toString("utf8", p + 46, p + 46 + largoNombre);
    assert.equal(buf.readUInt32LE(local), 0x04034b50, `cabecera local de ${nombre}`);
    const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const bruto = buf.subarray(inicio, inicio + comprimido);
    entradas.push({ nombre, crc, tamano, datos: metodo === 8 ? inflateRawSync(bruto) : bruto });
    p += 46 + largoNombre + largoExtra + largoComentario;
  }
  return entradas;
}

test("el paquete es la version actual de la extension", () => {
  const manifest = JSON.parse(leerFichero("manifest.json").toString("utf8"));
  assert.equal(PAQUETE_EXTENSION.version, manifest.version, REEMPAQUETAR);
  assert.equal(PAQUETE_EXTENSION.nombre, `oraculo-whatsapp-${manifest.version}.zip`);
  assert.equal(PAQUETE_EXTENSION.bytes, zip.length);
});

test("el ZIP es valido y cada fichero coincide con el de la extension", () => {
  const entradas = leerZip(zip);
  assert.deepEqual(entradas.map((e) => e.nombre), FICHEROS.map((f) => `${CARPETA_EN_ZIP}/${f}`), REEMPAQUETAR);
  for (const e of entradas) {
    assert.equal(e.datos.length, e.tamano, `tamano de ${e.nombre}`);
    assert.equal(crc32(e.datos), e.crc, `CRC de ${e.nombre}`);
    assert.ok(leerFichero(e.nombre.slice(CARPETA_EN_ZIP.length + 1)).equals(e.datos), `${e.nombre}: ${REEMPAQUETAR}`);
  }
});

test("lleva todo lo que la extension necesita para cargar", () => {
  const manifest = JSON.parse(leerFichero("manifest.json").toString("utf8"));
  const necesarios = new Set([
    manifest.background.service_worker,
    ...manifest.content_scripts.flatMap((c) => c.js),
    manifest.action.default_popup,
  ]);
  // Modulos importados por el service worker y scripts de la ventanita.
  for (const [, ruta] of leerFichero("background.js").toString("utf8").matchAll(/from\s+["']\.\/([^"']+)["']/g)) necesarios.add(ruta);
  for (const [, ruta] of leerFichero("popup.html").toString("utf8").matchAll(/<script[^>]+src=["']([^"']+)["']/g)) necesarios.add(ruta);
  for (const fichero of necesarios) assert.ok(FICHEROS.includes(fichero), `falta ${fichero} en el paquete`);
});

test("nunca incluye la configuracion local con el codigo de vinculacion", () => {
  assert.ok(!FICHEROS.some((f) => /config/i.test(f)));
  assert.ok(!leerZip(zip).some((e) => /config/i.test(e.nombre)));
});
