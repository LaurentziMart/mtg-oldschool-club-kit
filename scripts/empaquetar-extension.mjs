// Empaqueta la extension de WhatsApp en un ZIP para instalarla en otro
// portatil y lo deja dentro del bundle de Functions, desde donde lo sirve
// /api/evento/admin/extension solo a organizadores con sesion.
//
// Solo entran los ficheros de FICHEROS: nunca config.local.json, que lleva el
// codigo de vinculacion de este portatil.
//
// Uso, despues de cambiar la extension:  npm.cmd run ext:empaquetar
// (tests/extension/paquete.test.js falla si el paquete se queda atrasado)

import { readFileSync, writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = new URL("../", import.meta.url);
const CARPETA = new URL("extension-whatsapp/", RAIZ);
const DESTINO = new URL("functions/_lib/evento/extension-paquete.js", RAIZ);

export const FICHEROS = [
  "manifest.json",
  "background.js",
  "nucleo.js",
  "content.js",
  "whatsapp-dom.js",
  "popup.html",
  "popup.js",
  "LEEME.md",
];

// Carpeta que aparece al descomprimir. Sin version en el nombre: para
// actualizar se sustituyen los ficheros en la misma carpeta y Chrome conserva
// la extension (y su vinculacion).
export const CARPETA_EN_ZIP = "oraculo-whatsapp";

// Fecha fija en todas las entradas: el mismo contenido da el mismo ZIP.
const FECHA_DOS = ((2026 - 1980) << 9) | (1 << 5) | 1;

/** Contenido de un fichero de la extension, siempre con saltos de linea LF. */
export function leerFichero(nombre) {
  return Buffer.from(readFileSync(new URL(nombre, CARPETA), "utf8").replace(/\r\n/g, "\n"), "utf8");
}

const TABLA_CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(datos) {
  let c = 0xffffffff;
  for (const byte of datos) c = TABLA_CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP minimo (deflate, nombres UTF-8, sin cifrado ni zip64). */
export function construirZip(entradas) {
  const partes = [];
  const directorio = [];
  let desplazamiento = 0;

  for (const { nombre, datos } of entradas) {
    const nombreBytes = Buffer.from(nombre, "utf8");
    const comprimido = deflateRawSync(datos, { level: 9 });
    const crc = crc32(datos);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version necesaria para extraer
    local.writeUInt16LE(0x0800, 6); // nombres en UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10); // hora
    local.writeUInt16LE(FECHA_DOS, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comprimido.length, 18);
    local.writeUInt32LE(datos.length, 22);
    local.writeUInt16LE(nombreBytes.length, 26);
    local.writeUInt16LE(0, 28);
    partes.push(local, nombreBytes, comprimido);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // creada con
    central.writeUInt16LE(20, 6); // version necesaria
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(FECHA_DOS, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comprimido.length, 20);
    central.writeUInt32LE(datos.length, 24);
    central.writeUInt16LE(nombreBytes.length, 28);
    central.writeUInt32LE(desplazamiento, 42); // el resto de campos, a cero
    directorio.push(central, nombreBytes);

    desplazamiento += local.length + nombreBytes.length + comprimido.length;
  }

  const central = Buffer.concat(directorio);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(entradas.length, 8);
  fin.writeUInt16LE(entradas.length, 10);
  fin.writeUInt32LE(central.length, 12);
  fin.writeUInt32LE(desplazamiento, 16);
  return Buffer.concat([...partes, central, fin]);
}

export function construirPaquete() {
  const { version } = JSON.parse(leerFichero("manifest.json").toString("utf8"));
  const zip = construirZip(FICHEROS.map((f) => ({ nombre: `${CARPETA_EN_ZIP}/${f}`, datos: leerFichero(f) })));
  return {
    version,
    nombre: `oraculo-whatsapp-${version}.zip`,
    zip,
    sha256: createHash("sha256").update(zip).digest("hex"),
  };
}

function main() {
  const paquete = construirPaquete();
  const trozos = paquete.zip.toString("base64").match(/.{1,120}/g);
  const info = {
    version: paquete.version,
    nombre: paquete.nombre,
    bytes: paquete.zip.length,
    sha256: paquete.sha256,
    carpeta: CARPETA_EN_ZIP,
    ficheros: FICHEROS,
  };
  const modulo = `// Generado por scripts/empaquetar-extension.mjs a partir de extension-whatsapp/.
// No editar a mano: despues de cambiar la extension, ejecuta "npm.cmd run ext:empaquetar".
// Lo sirve /api/evento/admin/extension, solo a organizadores con sesion.

export const PAQUETE_EXTENSION = ${JSON.stringify(info, null, 2)};

export const PAQUETE_EXTENSION_BASE64 = [
${trozos.map((t) => `  "${t}",`).join("\n")}
].join("");
`;
  writeFileSync(DESTINO, modulo);
  console.log(`${paquete.nombre}: ${paquete.zip.length} bytes, ${FICHEROS.length} ficheros -> ${fileURLToPath(DESTINO)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
