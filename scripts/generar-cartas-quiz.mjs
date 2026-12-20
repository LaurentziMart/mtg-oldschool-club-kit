// Genera functions/_lib/quiz/cartas.js: las cartas con las que se construyen
// los enigmas del quiz.
//
// Origen: los datos de Scryfall que acompanan a s30, el remake libre de
// Shandalar (github.com/benprew/s30, assets/card_info/scryfall_cards.json.zst).
// Es el repertorio del juego: Unlimited, Fourth Edition, Arabian Nights,
// Antiquities y The Dark. Se quedan fuera las cartas astrales y promocionales
// (casi nadie las conoce) y las tierras (ningun enigma pregunta por ellas).
//
// Solo se guardan datos de juego (coste, fuerza, resistencia y habilidades), el
// artista, la ruta de la ilustracion en Scryfall (sin el prefijo comun, para
// que el modulo pese menos: ver PREFIJO_ARTE), la rareza y el nivel de poder de
// la carta en Old School 93/94 segun assets/configs/card_tiers.toml de s30
// (s, a, b, c, d; f = casi no se juega). Con los dos ultimos se mide lo oscura
// que es una carta para los enigmas dificiles.
//
// Uso:  npm.cmd run quiz:cartas [-- ruta/a/s30]
//       (por defecto, ../s30 junto a este repositorio)

import { readFileSync, writeFileSync } from "node:fs";
import { zstdDecompressSync } from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = new URL("../", import.meta.url);
const S30_POR_DEFECTO = new URL("../s30/", RAIZ);
const DESTINO = new URL("functions/_lib/quiz/cartas.js", RAIZ);

/** Nivel de poder por nombre de carta, leido del TOML de s30 (s = [ "Carta", ... ]). */
export function leerNiveles(toml) {
  const niveles = new Map();
  let actual = null;
  for (const linea of String(toml).split(/\r?\n/)) {
    const inicio = /^([a-z0-9_]+)\s*=\s*\[/.exec(linea);
    if (inicio) {
      actual = inicio[1];
      continue;
    }
    const carta = /^\s*"(.+)",?\s*$/.exec(linea);
    if (carta && actual) niveles.set(carta[1], actual);
    if (/^\]/.test(linea)) actual = null;
  }
  return niveles;
}

export const COLECCIONES = ["2ed", "4ed", "arn", "atq", "drk"];
export const PREFIJO_ARTE = "https://cards.scryfall.io/art_crop/front/";

// Las diez habilidades por las que preguntaba el enigma de Shandalar, con el
// nombre que llevan impreso las cartas.
export const HABILIDADES = [
  "Flying",
  "First strike",
  "Trample",
  "Banding",
  "Regeneration",
  "Swampwalk",
  "Islandwalk",
  "Forestwalk",
  "Mountainwalk",
  "Plainswalk",
];

const CLAVES = {
  flying: "Flying",
  "first strike": "First strike",
  trample: "Trample",
  banding: "Banding",
  swampwalk: "Swampwalk",
  islandwalk: "Islandwalk",
  forestwalk: "Forestwalk",
  mountainwalk: "Mountainwalk",
  plainswalk: "Plainswalk",
};
// Otras palabras clave que pueden compartir linea con las anteriores.
const OTRAS_CLAVES = ["vigilance", "defender", "haste", "reach", "desertwalk", "landwalk"];

/**
 * Habilidades que la carta tiene ELLA MISMA. Una carta que da Flying a otra
 * ("Target creature gains flying") no cuenta: solo las lineas que son
 * exclusivamente palabras clave, sin el texto recordatorio entre parentesis.
 */
export function habilidadesDe(texto) {
  const tiene = new Set();
  for (const linea of String(texto || "").split("\n")) {
    const limpia = linea.replace(/\([^)]*\)/g, "").trim();
    if (!limpia) continue;
    const partes = limpia
      .split(/[;,]/)
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);
    const soloClaves = partes.every((p) => p in CLAVES || OTRAS_CLAVES.includes(p) || p.startsWith("protection from"));
    if (soloClaves) for (const p of partes) if (CLAVES[p]) tiene.add(CLAVES[p]);
    if (linea.includes("Regenerate this creature")) tiene.add("Regeneration");
  }
  return HABILIDADES.filter((h) => tiene.has(h));
}

const MENCION = {
  Flying: "flying",
  "First strike": "first strike",
  Trample: "trample",
  Banding: "banding",
  Regeneration: "regenerat",
  Swampwalk: "swampwalk",
  Islandwalk: "islandwalk",
  Forestwalk: "forestwalk",
  Mountainwalk: "mountainwalk",
  Plainswalk: "plainswalk",
};

/**
 * Habilidades que el texto menciona sin que la carta las tenga siempre: las da
 * a otras (Zombie Master), las gana a ratos (Goblin Balloon Brigade) o las
 * quita. Con ellas un jugador podria discutir la respuesta, asi que el quiz no
 * las usa como opcion falsa.
 */
export function mencionesDe(texto, habilidades) {
  const t = String(texto || "").toLowerCase();
  return HABILIDADES.filter((h) => !habilidades.includes(h) && t.includes(MENCION[h]));
}

/**
 * Fuerza o resistencia que cambia sola, sin pagar nada: Kird Ape (+1/+2 con un
 * Forest), Sedge Troll, Giant Tortoise... Un "{R}: +1/+0" no cuenta: la carta
 * sigue siendo lo que pone. Estas criaturas no entran en enigmas de fuerza o
 * resistencia.
 */
export function fuerzaVariable(texto) {
  return String(texto || "")
    .split("\n")
    .some((linea) => {
      const m = /(this creature|it) gets [+-]/i.exec(linea);
      return Boolean(m) && !linea.slice(0, m.index).includes(":");
    });
}

const entero = (v) => (typeof v === "string" && /^[0-9]+$/.test(v) ? Number(v) : null);

export function convertirCartas(scryfall, niveles = new Map()) {
  return scryfall
    .filter((c) => COLECCIONES.includes(c.SetID) && !/Land/.test(c.TypeLine) && c.ManaCost !== undefined)
    .map((c) => {
      const criatura = /Creature/.test(c.TypeLine);
      const habilidades = criatura ? habilidadesDe(c.Text) : [];
      const carta = {
        nombre: c.CardName,
        coste: c.ManaCost || "",
        fuerza: criatura ? entero(c.Power) : null,
        resistencia: criatura ? entero(c.Toughness) : null,
        habilidades,
        coleccion: c.SetID,
        rareza: c.Rarity || null,
        // Sin nivel en la lista de s30 cuenta como carta que casi no se juega.
        poder: niveles.get(c.CardName) || "f",
        artista: c.Artist || null,
        arte: c.ArtURL && c.ArtURL.startsWith(PREFIJO_ARTE) ? c.ArtURL.slice(PREFIJO_ARTE.length) : null,
      };
      // Solo se escriben cuando aplican, para que el modulo no crezca.
      // Tipo sin subtipos ("Creature", "Artifact Creature", "Instant"...), la
      // cita de ambientacion (flavor text) y el texto de reglas de esta
      // impresion: los usan los enigmas legendarios.
      carta.tipo = String(c.TypeLine || "").split(" — ")[0] || null;
      if (c.FlavorText) carta.cita = String(c.FlavorText).replace(/\*/g, "");
      if (c.Text) carta.texto = String(c.Text);
      if (criatura && fuerzaVariable(c.Text)) carta.pt_variable = true;
      const menciona = criatura ? mencionesDe(c.Text, habilidades) : [];
      if (menciona.length) carta.menciona = menciona;
      return carta;
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "en"));
}

function main() {
  const s30 = process.argv[2] ? pathToFileURL(process.argv[2].replace(/[\\/]*$/, "/")) : S30_POR_DEFECTO;
  const scryfall = JSON.parse(zstdDecompressSync(readFileSync(new URL("assets/card_info/scryfall_cards.json.zst", s30))).toString("utf8"));
  const niveles = leerNiveles(readFileSync(new URL("assets/configs/card_tiers.toml", s30), "utf8"));
  const cartas = convertirCartas(scryfall, niveles);
  const criaturas = cartas.filter((c) => c.fuerza !== null && c.resistencia !== null).length;
  const modulo = `// Generado por scripts/generar-cartas-quiz.mjs. No editar a mano.
//
// Cartas del repertorio de Shandalar para los enigmas del quiz: datos de
// Scryfall (scryfall.com) incluidos en s30 (github.com/benprew/s30). "poder" es
// el nivel de la carta en Old School 93/94 segun s30 (s, a, b, c, d, f).
// Magic: The Gathering y sus cartas son de Wizards of the Coast; las
// ilustraciones se enlazan desde Scryfall y se muestran con su artista.

// La ilustracion completa es PREFIJO_ARTE + arte.
export const PREFIJO_ARTE = ${JSON.stringify(PREFIJO_ARTE)};

export const CARTAS = [
${cartas.map((c) => `  ${JSON.stringify(c)},`).join("\n")}
];
`;
  writeFileSync(DESTINO, modulo);
  console.log(`${cartas.length} cartas (${criaturas} criaturas con fuerza y resistencia fijas) -> ${fileURLToPath(DESTINO)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
