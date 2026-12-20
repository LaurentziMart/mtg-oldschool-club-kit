// Cambia el nombre de la asociacion, el proyecto de Cloudflare y el email de
// contacto en todo el codigo de una vez.
//
// Uso:
//   1. Edita personalizar.json (en la raiz) con los datos de tu asociacion.
//   2. npm run personalizar
//
// El script sabe que valores hay ahora en el codigo gracias a
// scripts/personalizacion-actual.json, los sustituye por los de
// personalizar.json en todos los ficheros de texto del repositorio y apunta
// los nuevos como "actuales". Se puede ejecutar las veces que haga falta.
//
// "proyecto_cloudflare" es el nombre del proyecto de Cloudflare Pages: la web
// queda en https://<proyecto>.pages.dev. Solo letras minusculas, numeros y
// guiones. Los enlaces de redes sociales de public/assets/js/site-data.js
// (socialLinks) hay que revisarlos a mano.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const ACTUAL = "scripts/personalizacion-actual.json";
const NUEVO = "personalizar.json";
const CAMPOS = ["nombre_completo", "nombre_corto", "proyecto_cloudflare", "email_contacto"];
const EXTENSIONES = /\.(js|mjs|html|css|json|webmanifest|toml|md|sql|py|bat|txt)$/i;
const NO_TOCAR = new Set(["package-lock.json", ACTUAL, NUEVO, "scripts/personalizar.mjs"]);

const actual = JSON.parse(readFileSync(ACTUAL, "utf8"));
const nuevo = JSON.parse(readFileSync(NUEVO, "utf8"));

for (const campo of CAMPOS) {
  if (typeof nuevo[campo] !== "string" || !nuevo[campo].trim()) {
    console.error(`Falta "${campo}" en ${NUEVO}`);
    process.exit(1);
  }
}
if (!/^[a-z0-9][a-z0-9-]{0,56}[a-z0-9]$/.test(nuevo.proyecto_cloudflare)) {
  console.error("proyecto_cloudflare: solo minusculas, numeros y guiones (por ejemplo: mi-asociacion)");
  process.exit(1);
}

const sinTildes = (t) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");

// Orden importante: primero lo largo (el email contiene el nombre del
// proyecto; el nombre completo contiene el corto).
const cambios = [
  [actual.email_contacto, nuevo.email_contacto],
  [actual.nombre_completo, nuevo.nombre_completo],
  [sinTildes(actual.nombre_completo), sinTildes(nuevo.nombre_completo)],
  [actual.nombre_corto, nuevo.nombre_corto],
  [sinTildes(actual.nombre_corto), sinTildes(nuevo.nombre_corto)],
  [actual.proyecto_cloudflare, nuevo.proyecto_cloudflare],
].filter(([de, a]) => de && de !== a);

if (!cambios.length) {
  console.log("Nada que cambiar: personalizar.json coincide con lo que ya hay en el codigo.");
  process.exit(0);
}

const ficheros = execFileSync("git", ["ls-files"], { encoding: "utf8" })
  .split("\n")
  .filter((f) => f && EXTENSIONES.test(f) && !NO_TOCAR.has(f));

let tocados = 0;
let extension = false;
for (const fichero of ficheros) {
  const antes = readFileSync(fichero, "utf8");
  let despues = antes;
  for (const [de, a] of cambios) despues = despues.split(de).join(a);
  if (despues !== antes) {
    writeFileSync(fichero, despues);
    tocados++;
    if (fichero.startsWith("extension-whatsapp/")) extension = true;
    console.log(`  cambiado: ${fichero}`);
  }
}

// La extension de WhatsApp se descarga desde la mesa de control como ZIP ya
// empaquetado: hay que rehacerlo para que lleve los textos nuevos.
if (extension) execFileSync(process.execPath, ["scripts/empaquetar-extension.mjs"], { stdio: "inherit" });

writeFileSync(ACTUAL, JSON.stringify(Object.fromEntries(CAMPOS.map((c) => [c, nuevo[c]])), null, 2) + "\n");
console.log(`\nListo: ${tocados} ficheros actualizados.`);
console.log("Revisa a mano las redes sociales (socialLinks) en public/assets/js/site-data.js y el logo en public/assets/img/.");
