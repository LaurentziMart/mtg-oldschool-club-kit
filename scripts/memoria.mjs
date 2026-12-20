// La memoria del agente: listar, comprobar y crear recuerdos.
//
//   npm run memoria                       lista y comprueba
//   npm run memoria -- --indice           reescribe .agente/MEMORIA.md
//   npm run memoria -- --nuevo como-va    crea un recuerdo en blanco
//
// Ver .agente/LEEME.md para qué es todo esto.

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
export const CARPETA = join(RAIZ, ".agente", "memoria");
export const INDICE = join(RAIZ, ".agente", "MEMORIA.md");

export const TIPOS = ["decision", "incidencia", "club", "pendiente"];
const CAMPOS = ["nombre", "descripcion", "tipo", "fecha"];

// Lo que no puede acabar en un fichero que se sube a git. Son avisos, no
// certezas: mejor una falsa alarma que una contraseña publicada.
const SOSPECHOSO = [
  [/\b(ADMIN_PASSWORD|SESSION_SECRET|EVENTO_PIN_PEPPER|VAPID_PRIVATE_KEY)\s*=\s*\S+/i, "parece un secreto con su valor"],
  [/\b(contrase[a-zñ]*|password|clave)\s*(es|:)\s*["'`]?[A-Za-z0-9_@#$%^&*!-]{8,}/i, "parece una contraseña escrita"],
  [/\b[A-Za-z0-9_-]{40,}\b/, "una cadena muy larga: ¿es una clave?"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "una clave privada"],
];

export function leerCabecera(texto) {
  const m = String(texto).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const campos = {};
  for (const linea of m[1].split(/\r?\n/)) {
    const corte = linea.indexOf(":");
    if (corte < 1) continue;
    campos[linea.slice(0, corte).trim()] = linea.slice(corte + 1).trim();
  }
  return campos;
}

export function enlacesDe(texto) {
  return [...String(texto).matchAll(/\[\[([a-z0-9-]+)\]\]/g)].map((m) => m[1]);
}

export function revisarSecretos(texto) {
  const cuerpo = String(texto).replace(/^---[\s\S]*?---/, "");
  return SOSPECHOSO.filter(([patron]) => patron.test(cuerpo)).map(([, aviso]) => aviso);
}

export function cargar() {
  if (!existsSync(CARPETA)) return [];
  return readdirSync(CARPETA)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((fichero) => {
      const texto = readFileSync(join(CARPETA, fichero), "utf8");
      return { fichero, texto, cabecera: leerCabecera(texto) };
    });
}

/** Devuelve la lista de problemas; vacía si todo está bien. */
export function comprobar(recuerdos = cargar()) {
  const problemas = [];
  const vistos = new Set();

  for (const r of recuerdos) {
    const donde = ".agente/memoria/" + r.fichero;
    if (!r.cabecera) { problemas.push(donde + ": no tiene cabecera --- ... ---"); continue; }
    for (const campo of CAMPOS) {
      if (!r.cabecera[campo]) problemas.push(donde + ": le falta «" + campo + "»");
    }
    if (r.cabecera.tipo && !TIPOS.includes(r.cabecera.tipo)) {
      problemas.push(donde + ': tipo "' + r.cabecera.tipo + '" (debe ser ' + TIPOS.join(", ") + ")");
    }
    if (r.cabecera.nombre && r.cabecera.nombre + ".md" !== r.fichero) {
      problemas.push(donde + ': el nombre de dentro es "' + r.cabecera.nombre + '" y no cuadra con el fichero');
    }
    if (r.cabecera.nombre) {
      if (vistos.has(r.cabecera.nombre)) problemas.push(donde + ": hay dos recuerdos con el nombre «" + r.cabecera.nombre + "»");
      vistos.add(r.cabecera.nombre);
    }
    if (r.cabecera.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(r.cabecera.fecha)) {
      problemas.push(donde + ": la fecha debe ser AAAA-MM-DD");
    }
    for (const aviso of revisarSecretos(r.texto)) problemas.push(donde + ": " + aviso);
  }

  // El índice tiene que nombrarlos todos: es lo único que el agente lee entero.
  if (existsSync(INDICE)) {
    const indice = readFileSync(INDICE, "utf8");
    for (const r of recuerdos) {
      if (r.cabecera && r.cabecera.nombre && !indice.includes("(memoria/" + r.cabecera.nombre + ".md)")) {
        problemas.push("MEMORIA.md no menciona «" + r.cabecera.nombre + "» — pasa «npm run memoria -- --indice»");
      }
    }
  } else if (recuerdos.length) {
    problemas.push("falta .agente/MEMORIA.md");
  }

  return problemas;
}

export function construirIndice(recuerdos = cargar()) {
  const porTipo = {};
  for (const r of recuerdos) {
    if (!r.cabecera || !r.cabecera.nombre) continue;
    (porTipo[r.cabecera.tipo] = porTipo[r.cabecera.tipo] || []).push(r.cabecera);
  }
  const titulos = {
    decision: "Decisiones — por qué el proyecto es así",
    incidencia: "Incidencias — lo que ya falló una vez",
    club: "Vuestra asociación",
    pendiente: "Pendiente",
  };
  let salida =
    "# Memoria\n\n" +
    "Índice de lo aprendido en este proyecto. **Léelo entero al empezar** y abre\n" +
    "solo los recuerdos que te hagan falta. Cómo funciona y cómo se escribe:\n" +
    "[LEEME.md](LEEME.md).\n";
  for (const tipo of TIPOS) {
    const lista = porTipo[tipo];
    if (!lista || !lista.length) continue;
    salida += "\n## " + titulos[tipo] + "\n\n";
    for (const c of lista.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))) {
      salida += "- [" + c.nombre + "](memoria/" + c.nombre + ".md) — " + c.descripcion + "\n";
    }
  }
  return salida;
}

function crear(nombre) {
  if (!/^[a-z0-9-]+$/.test(nombre)) {
    console.log("  El nombre va en minúsculas y con guiones: por-ejemplo-asi");
    return 1;
  }
  mkdirSync(CARPETA, { recursive: true });
  const destino = join(CARPETA, nombre + ".md");
  if (existsSync(destino)) {
    console.log("  Ya existe: " + destino);
    console.log("  Actualízalo en vez de crear otro (regla 4 del LEEME).");
    return 1;
  }
  const hoy = new Date().toISOString().slice(0, 10);
  writeFileSync(
    destino,
    `---
nombre: ${nombre}
descripcion: UNA LÍNEA que diga de qué va, para decidir si hace falta abrirlo
tipo: decision
fecha: ${hoy}
---

El hecho, en una o dos frases.

**Por qué:** la razón. Sin esto el recuerdo no sirve.

**Cómo aplicarlo:** qué hacer en la práctica.
`,
    "utf8"
  );
  console.log("  Creado: " + destino);
  console.log("  Rellénalo y pasa «npm run memoria -- --indice».");
  return 0;
}

function principal(argumentos) {
  if (argumentos.includes("--nuevo")) {
    return crear(argumentos[argumentos.indexOf("--nuevo") + 1] || "");
  }

  const recuerdos = cargar();
  if (argumentos.includes("--indice")) {
    writeFileSync(INDICE, construirIndice(recuerdos), "utf8");
    console.log("  Índice reescrito con " + recuerdos.length + " recuerdos.");
    return 0;
  }

  console.log("\n  Memoria del agente — " + recuerdos.length + " recuerdos\n");
  for (const tipo of TIPOS) {
    const lista = recuerdos.filter((r) => r.cabecera && r.cabecera.tipo === tipo);
    if (!lista.length) continue;
    console.log("  " + tipo);
    for (const r of lista) console.log("    · " + r.cabecera.nombre + " — " + r.cabecera.descripcion);
  }

  const problemas = comprobar(recuerdos);
  if (!problemas.length) {
    console.log("\n  Todo en orden.\n");
    return 0;
  }
  console.log("\n  Problemas:\n");
  for (const p of problemas) console.log("    ✗ " + p);
  console.log("");
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(principal(process.argv.slice(2)));
}
