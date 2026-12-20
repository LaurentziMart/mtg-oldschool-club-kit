// Arranque guiado: deja la web lista para probarla en tu ordenador.
//
//   npm run bootstrap
//
// Hace cinco cosas, por orden, y se puede ejecutar las veces que haga falta
// (no repite lo que ya esta hecho ni pisa lo que ya has escrito):
//
//   1. Comprueba que tienes Node lo bastante nuevo.
//   2. Crea «.env» a partir de «.env.ejemplo», generando solas las claves
//      aleatorias y dejando en blanco lo que tienes que escribir tu.
//   3. Si falta algo tuyo, PARA y te dice exactamente que linea rellenar.
//   4. Copia «.env» a «.dev.vars», que es el fichero que lee Cloudflare
//      cuando pruebas en tu ordenador. Son el mismo formato.
//   5. Instala las dependencias y prepara la base de datos local.
//
// Con «npm run bootstrap -- --secretos» ademas sube los secretos de «.env» a
// Cloudflare, que a mano son seis comandos que piden el valor uno a uno.
//
// Este script NUNCA imprime el valor de un secreto: solo dice si esta o falta.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENV = join(RAIZ, ".env");
const EJEMPLO = join(RAIZ, ".env.ejemplo");
const DEV_VARS = join(RAIZ, ".dev.vars");

// Las que te tenemos que pedir a ti: no hay forma de inventarlas.
const TUYAS = {
  ADMIN_PASSWORD: "la contraseña del panel de administración (larga, y que no uses en otro sitio)",
  VAPID_SUBJECT: "el correo de contacto de la asociación, con «mailto:» delante",
};
// Las que se generan solas.
const AUTOMATICAS = ["SESSION_SECRET", "EVENTO_PIN_PEPPER", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"];
// Valores del ejemplo que NO cuentan como rellenados.
const SIN_RELLENAR = ["", "mailto:hola@tu-asociacion.org"];

const NODE_MINIMO = 22;
const soloSecretos = process.argv.includes("--secretos");

let fallos = 0;
const ok = (t) => console.log("  ✓ " + t);
const info = (t) => console.log("    " + t);
const mal = (t) => { console.log("  ✗ " + t); fallos++; };
const paso = (n, t) => console.log("\n" + n + ". " + t);

// --------------------------------------------------------------------------
//  Leer y escribir el .env (formato CLAVE=valor, una por linea)
// --------------------------------------------------------------------------

export function leerEnv(texto) {
  const valores = {};
  for (const linea of String(texto).split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith("#")) continue;
    const corte = limpia.indexOf("=");
    if (corte < 1) continue;
    valores[limpia.slice(0, corte).trim()] = limpia.slice(corte + 1).trim();
  }
  return valores;
}

/** Escribe un valor conservando los comentarios y el orden del fichero. */
export function ponerEnEnv(texto, clave, valor) {
  const lineas = String(texto).split(/\r?\n/);
  let puesta = false;
  const salida = lineas.map((linea) => {
    if (puesta) return linea;
    const limpia = linea.trim();
    if (limpia.startsWith("#") || !limpia.includes("=")) return linea;
    if (limpia.slice(0, limpia.indexOf("=")).trim() !== clave) return linea;
    puesta = true;
    return clave + "=" + valor;
  });
  if (!puesta) salida.push(clave + "=" + valor);
  return salida.join("\n");
}

/** Una cadena aleatoria larga, en base64url. */
export function claveAleatoria(bytes = 48) {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url");
}

async function parVapid() {
  const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return {
    VAPID_PUBLIC_KEY: Buffer.from(await crypto.subtle.exportKey("raw", par.publicKey)).toString("base64url"),
    VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey("jwk", par.privateKey)).d,
  };
}

export function loQueFalta(valores) {
  return Object.keys(TUYAS).filter((c) => SIN_RELLENAR.includes(valores[c] || ""));
}

// --------------------------------------------------------------------------

function correr(orden, argumentos, titulo) {
  const r = spawnSync(orden, argumentos, { stdio: "inherit", shell: process.platform === "win32" });
  if (r.status === 0) { ok(titulo); return true; }
  mal(titulo + " — falló");
  return false;
}

async function principal() {
  console.log("\n  Oráculo — arranque guiado");
  console.log("  " + "─".repeat(50));

  // 1 ----------------------------------------------------------------------
  paso(1, "Comprobar Node");
  const version = Number(process.versions.node.split(".")[0]);
  if (version < NODE_MINIMO) {
    mal("tienes Node " + process.versions.node + " y hace falta " + NODE_MINIMO + " o más nuevo");
    info("Descárgalo en https://nodejs.org (la versión LTS) y vuelve a ejecutar esto.");
    return 1;
  }
  ok("Node " + process.versions.node);

  // 2 ----------------------------------------------------------------------
  paso(2, "Preparar el fichero .env con las contraseñas");
  if (!existsSync(EJEMPLO)) { mal("no encuentro .env.ejemplo: ¿estás en la carpeta del proyecto?"); return 1; }

  let texto;
  if (existsSync(ENV)) {
    texto = readFileSync(ENV, "utf8");
    ok(".env ya existe (no lo toco: lo que escribiste se queda)");
  } else {
    texto = readFileSync(EJEMPLO, "utf8");
    ok(".env creado a partir de .env.ejemplo");
  }

  // Las automáticas, solo si están vacías. Generarlas de nuevo rompería los
  // PIN de los jugadores y los avisos del móvil.
  const antes = leerEnv(texto);
  const generadas = [];
  for (const clave of ["SESSION_SECRET", "EVENTO_PIN_PEPPER"]) {
    if (!antes[clave]) { texto = ponerEnEnv(texto, clave, claveAleatoria()); generadas.push(clave); }
  }
  if (!antes.VAPID_PUBLIC_KEY || !antes.VAPID_PRIVATE_KEY) {
    const par = await parVapid();
    for (const [clave, valor] of Object.entries(par)) texto = ponerEnEnv(texto, clave, valor);
    generadas.push("VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY");
  }
  writeFileSync(ENV, texto, "utf8");
  if (generadas.length) {
    ok("generadas solas: " + generadas.join(", "));
    info("No las cambies nunca una vez publicada la web: ver por qué en .env.ejemplo.");
  } else {
    ok("las claves automáticas ya estaban");
  }

  // 3 ----------------------------------------------------------------------
  paso(3, "Comprobar lo que tienes que escribir tú");
  const valores = leerEnv(readFileSync(ENV, "utf8"));
  const faltan = loQueFalta(valores);
  if (faltan.length) {
    console.log("\n  ⚠  Falta que rellenes esto a mano. Abre este fichero:\n");
    console.log("       " + ENV + "\n");
    for (const clave of faltan) {
      const puesto = valores[clave] || "";
      console.log("       " + clave + "=" + puesto + (puesto ? "    ← esto es el ejemplo, cámbialo" : ""));
      console.log("           ↑ " + TUYAS[clave]);
    }
    console.log("\n  Guarda el fichero y vuelve a ejecutar:  npm run bootstrap\n");
    return 2;
  }
  ok("están todas");

  // 4 ----------------------------------------------------------------------
  paso(4, "Copiar .env a .dev.vars (el que lee Cloudflare en tu ordenador)");
  writeFileSync(DEV_VARS, readFileSync(ENV, "utf8"), "utf8");
  ok(".dev.vars al día");
  info("Ninguno de los dos se sube a git: están en .gitignore.");

  // Sin personalizar, la web apunta al club del que salio el kit: el nombre, el
  // proyecto de Cloudflare y la URL de los avisos push.
  const sinPersonalizar = avisarSiNoEstaPersonalizado();

  if (soloSecretos) return await subirSecretos(valores);

  // 5 ----------------------------------------------------------------------
  paso(5, "Instalar dependencias y preparar la base de datos local");
  if (!existsSync(join(RAIZ, "node_modules"))) {
    if (!correr("npm", ["install"], "dependencias instaladas")) return 1;
  } else {
    ok("las dependencias ya estaban");
  }
  if (!correr("npm", ["run", "db:local"], "esquema de la web cargado")) return 1;
  if (!correr("npm", ["run", "evt:db:local"], "tablas de torneos cargadas")) return 1;

  // --------------------------------------------------------------------------
  console.log("\n  " + "─".repeat(50));
  if (fallos) {
    console.log("  Terminado con " + fallos + " fallo(s). Mira los mensajes de arriba.\n");
    return 1;
  }
  console.log("  Listo. Ahora:\n");
  console.log("      npm run dev\n");
  console.log("  y abre http://127.0.0.1:8788 en el navegador.");
  console.log("  El panel está en http://127.0.0.1:8788/admin/ (usuario «" + (valores.ADMIN_USER || "admin") + "»).\n");
  if (sinPersonalizar) {
    console.log("  Antes de publicarla, ponle el nombre de tu asociación:\n");
    console.log("      edita personalizar.json  y luego  npm run personalizar\n");
  }
  console.log("  Para publicarla en internet, sigue docs/1-INSTALAR.md desde el paso 3.");
  console.log("  Cuando la tengas publicada, sube los secretos con:\n");
  console.log("      npm run bootstrap -- --secretos\n");
  return 0;
}

/** Avisa (sin parar) si el kit sigue con los datos del club de origen. */
export function avisarSiNoEstaPersonalizado() {
  let datos;
  try {
    datos = JSON.parse(readFileSync(join(RAIZ, "personalizar.json"), "utf8"));
  } catch {
    return false;
  }
  if (datos.proyecto_cloudflare !== "oraculo-del-norte") return false;
  console.log("");
  console.log("  ⚠  Esto todavía se llama «" + datos.nombre_completo + "».");
  console.log("     Mientras no lo cambies, la web lleva ese nombre y los avisos del");
  console.log("     móvil apuntan a oraculo-del-norte.pages.dev, que es de otro club.");
  console.log("     Se arregla editando personalizar.json y pasando: npm run personalizar");
  return true;
}

// --------------------------------------------------------------------------
//  Subir los secretos a Cloudflare
// --------------------------------------------------------------------------

async function subirSecretos(valores) {
  paso(5, "Subir los secretos a Cloudflare");
  const proyecto = process.env.PAGES_PROJECT || leerNombreDelProyecto();
  if (!proyecto) {
    mal("no sé cómo se llama tu proyecto de Pages");
    info("Ejecuta:  PAGES_PROJECT=el-nombre npm run bootstrap -- --secretos");
    info("(en Windows PowerShell:  $env:PAGES_PROJECT=\"el-nombre\"; npm run bootstrap -- --secretos)");
    return 1;
  }
  info("Proyecto: " + proyecto);
  info("Cada secreto tarda unos segundos. Se aplican en el siguiente despliegue.\n");

  for (const clave of ["ADMIN_PASSWORD", "SESSION_SECRET", "EVENTO_PIN_PEPPER", "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"]) {
    const valor = valores[clave];
    if (!valor) { mal(clave + " está vacío en .env"); continue; }
    // El valor va por la entrada estándar: así no aparece en la línea de
    // comandos ni queda en el historial de la terminal.
    const r = spawnSync("npx", ["wrangler", "pages", "secret", "put", clave, "--project-name", proyecto], {
      input: valor + "\n",
      stdio: ["pipe", "ignore", "inherit"],
      shell: process.platform === "win32",
    });
    if (r.status === 0) ok(clave); else mal(clave + " — falló");
  }
  console.log("\n  " + "─".repeat(50));
  console.log(fallos ? "  Terminado con " + fallos + " fallo(s).\n" : "  Secretos subidos. Publica para que se apliquen:  npm run deploy\n");
  return fallos ? 1 : 0;
}

function leerNombreDelProyecto() {
  try {
    const toml = readFileSync(join(RAIZ, "wrangler.toml"), "utf8");
    const m = toml.match(/^\s*name\s*=\s*"([^"]+)"/m);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

// Solo se ejecuta si lo llamas directamente; importado, sirve para las pruebas.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await principal());
}
