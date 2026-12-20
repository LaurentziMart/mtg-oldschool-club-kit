// Personajes que el quiz asigna segun los aciertos, si el organizador no ha
// configurado otros. Son los ejemplos de la escala del encargo, con cartas del
// repertorio de Shandalar para tener su ilustracion y su artista.
//
// Clave: el "orden" del nivel (1 = Carne de cañón ... 6 = Leyenda del evento).
//
// Para el retrato con IA sirven las ilustraciones con una cara grande y de
// frente: en las de cuerpo entero el modelo copia la carta y no se reconoce al
// jugador. Por eso Merfolk Assassin, Ghazbán Ogre y Serendib Efreet sustituyen
// (dic. 2026) a Merfolk of the Pearl Trident, Ironclaw Orcs y Shivan Dragon.

import { CARTAS, PREFIJO_ARTE } from "./cartas.js";

export const PERSONAJES_POR_NIVEL = {
  1: ["Ornithopter", "Goblin Balloon Brigade", "Merfolk Assassin"],
  2: ["Mons's Goblin Raiders", "Squire", "Ghazbán Ogre"],
  3: ["Apprentice Wizard", "Llanowar Elves", "Grizzly Bears"],
  4: ["Sengir Vampire", "Serra Angel", "Hypnotic Specter"],
  5: ["Serendib Efreet", "Mahamoti Djinn"],
  6: ["Juzám Djinn", "Lord of the Pit", "Force of Nature"],
};

// Cartas que estuvieron en la lista por defecto y se quitaron. En los eventos
// que ya tenian sus personajes guardados se desactivan solas (quiz-db.js); a
// quien ya le toco una la conserva.
export const PERSONAJES_RETIRADOS = ["Merfolk of the Pearl Trident", "Ironclaw Orcs", "Shivan Dragon"];

// Juzám Djinn no esta en el repertorio de Shandalar; sus datos son de Scryfall.
const FUERA_DEL_REPERTORIO = {
  "Juzám Djinn": { coleccion: "arn", artista: "Mark Tedin", arte: "3/1/31bf3f14-b5df-498b-a1bb-965885c82401.jpg?1783948387" },
};

const ANIO_DE_COLECCION = { "2ed": 1993, arn: 1993, atq: 1994, drk: 1994, "4ed": 1995 };

/** Lista plana de personajes por defecto, con los campos de evt_personajes. */
export function personajesPorDefecto() {
  const porNombre = new Map(CARTAS.map((c) => [c.nombre, c]));
  const lista = [];
  for (const [orden, nombres] of Object.entries(PERSONAJES_POR_NIVEL)) {
    for (const nombre of nombres) {
      const carta = porNombre.get(nombre) || FUERA_DEL_REPERTORIO[nombre];
      if (!carta) continue;
      const scryfall = carta.arte ? /([0-9a-f-]{36})\.jpg/.exec(carta.arte) : null;
      lista.push({
        orden: Number(orden),
        nombre,
        carta_nombre: nombre,
        artista: carta.artista || null,
        coleccion: carta.coleccion || null,
        anio: ANIO_DE_COLECCION[carta.coleccion] || null,
        url_original: carta.arte ? PREFIJO_ARTE + carta.arte : null,
        scryfall_id: scryfall ? scryfall[1] : null,
      });
    }
  }
  return lista;
}
