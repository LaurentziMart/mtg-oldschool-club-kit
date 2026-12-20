// Cronica epica del resultado del quiz.
//
// Al terminar los enigmas, el jugador lee su "cronica de Shandalar": que tal le
// fue y en que criatura se ha convertido. La misma cronica sale en el grupo de
// WhatsApp del evento.
//
// Texto determinista, como el de sabor de los resultados: no se llama a ningun
// modelo generativo. El mismo intento produce siempre la misma cronica.
// Los nombres de las cartas van en ingles, como en el quiz.

import { hashParts } from "../torneo/rng.js";

// Como se presenta cada criatura por defecto (functions/_lib/quiz/personajes.js).
// Un personaje que el organizador anada sin epiteto sale solo con su nombre.
export const EPITETOS = {
  Ornithopter: "Ornithopter, un pájaro de latón que aletea con más fe que plumas",
  "Goblin Balloon Brigade": "Goblin Balloon Brigade, la brigada que despega sin saber aterrizar",
  "Merfolk of the Pearl Trident": "Merfolk of the Pearl Trident, guardián de las aguas someras",
  "Mons's Goblin Raiders": "Mons's Goblin Raiders, saqueadores con más ganas que colmillos",
  Squire: "Squire, escudero que sueña con una armadura propia",
  "Ironclaw Orcs": "Ironclaw Orcs, garras de hierro y peor carácter",
  "Apprentice Wizard": "Apprentice Wizard, con más maná que prudencia",
  "Llanowar Elves": "Llanowar Elves, hijos del bosque a los que nunca les falta maná",
  "Grizzly Bears": "Grizzly Bears, dos de fuerza y ninguna prisa",
  "Sengir Vampire": "Sengir Vampire, señor de la noche que se crece con cada caído",
  "Serra Angel": "Serra Angel, que vuela, golpea y sigue en guardia",
  "Hypnotic Specter": "Hypnotic Specter, la pesadilla que roba sueños y cartas",
  "Shivan Dragon": "Shivan Dragon, el fuego que no conoce techo",
  "Mahamoti Djinn": "Mahamoti Djinn, el genio azul que gobierna los cielos",
  "Juzám Djinn": "Juzám Djinn, poder prohibido que cobra su precio en sangre",
  "Lord of the Pit": "Lord of the Pit, que exige un sacrificio cada amanecer",
  "Force of Nature": "Force of Nature, la ira del bosque hecha carne",
  "Merfolk Assassin": "Merfolk Assassin, que asoma del agua solo para cobrarse una vida",
  "Ghazbán Ogre": "Ghazbán Ogre, que siempre acaba en manos del más rico de la mesa",
  "Serendib Efreet": "Serendib Efreet, genio de fuego que muerde la mano que lo invoca",
};

// Una lista por nivel de la escala (orden 1 = Carne de cañón ... 6 = Leyenda
// del evento). Marcadores: {jugador}, {epiteto}, {aciertos}, {total} y {tiempo}.
// Sin adjetivos con genero referidos al jugador: no sabemos como se nombra.
// Las marcadas como perfecto solo valen si se aciertan todos: el organizador
// puede cambiar los tramos de aciertos de cada nivel.
export const CRONICAS_POR_NIVEL = {
  1: [
    "Los enigmas del sabio derribaron a {jugador} antes del primer torreón. Pero Shandalar no olvida a quien se atreve: renace como {epiteto}, rumbo a la gloria o al suelo, lo que llegue antes.",
    "{jugador} cruzó el laberinto de enigmas con {aciertos} de {total} y el mapa del revés. Los bardos ya cantan su hazaña, entre risas: desde hoy marcha a la batalla como {epiteto}.",
    "Toda leyenda empieza en primera línea, y la de {jugador} empieza hoy: {aciertos} de {total} enigmas en {tiempo}. Shandalar le recibe como {epiteto}.",
  ],
  2: [
    "Con {aciertos} enigmas resueltos, {jugador} deja atrás la aldea y empuña su destino: {epiteto}. Poca cosa hoy; mañana, quién sabe.",
    "{jugador} pagó su peaje al sabio con {aciertos} respuestas certeras en {tiempo}. No es la gesta de un campeón, pero basta para ir a la guerra como {epiteto}.",
    "En las tabernas de Shandalar ya se habla de {jugador}: pocas monedas, mucha tozudez y {aciertos} enigmas en el zurrón. Se une a la contienda como {epiteto}.",
  ],
  3: [
    "{jugador} descifró {aciertos} de {total} enigmas en {tiempo} y el sabio le abrió las puertas del bosque. Ahora recorre Shandalar como {epiteto}, con el maná justo y la espada lista.",
    "Mitad astucia, mitad fortuna: {aciertos} aciertos que convierten a {jugador} en {epiteto}. Los caminos de Shandalar ya guardan sus huellas.",
    "Ni carne de cañón ni leyenda: {jugador} es algo más peligroso, alguien con {aciertos} enigmas a la espalda y ganas de más. Entra en la liza como {epiteto}.",
  ],
  4: [
    "¡Temblad, mesas del Oráculo! {jugador} resolvió {aciertos} de {total} enigmas en {tiempo} y se alza como {epiteto}. Pocos rivales aguantarán su primer ataque.",
    "El sabio guardó silencio ante {jugador}: {aciertos} respuestas certeras sin titubear. De las sombras de Shandalar surge {epiteto}, y el torneo ya no es el mismo.",
    "{aciertos} enigmas cayeron ante {jugador} como murallas de papel. Ahora es {epiteto}, y los demás aspirantes empiezan a contar sus vidas.",
  ],
  5: [
    "{aciertos} de {total} enigmas en {tiempo}: {jugador} ha rozado la perfección. Despierta {epiteto}, y Arzakon ya ha oído su nombre.",
    "Los enigmas ardieron uno tras otro en manos de {jugador}: {aciertos} de {total}. Los cielos de Shandalar se oscurecen, porque llega {epiteto}.",
    "Pocos mortales llegan tan lejos. {jugador} arrancó {aciertos} secretos al sabio en {tiempo} y se une a la élite como {epiteto}.",
  ],
  6: [
    { perfecto: true, texto: "¡{aciertos} de {total}! {jugador} resolvió todos los enigmas en {tiempo} y el sabio se inclina ante su nombre. Que tiemble Shandalar: ha nacido {epiteto}." },
    { perfecto: true, texto: "Ni un solo error. En {tiempo}, {jugador} desentrañó los {total} enigmas y reclamó su sitio entre las leyendas: desde hoy es {epiteto}." },
    "Los bardos tendrán que inventar palabras nuevas: {jugador}, {aciertos} de {total} en {tiempo}, asciende a leyenda del evento como {epiteto}.",
  ],
};

export const TITULO = "Crónica de Shandalar";

/** "48 s", "3 min", "3 min 7 s". */
export function tiempoLegible(ms) {
  const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const minutos = Math.floor(total / 60);
  const segundos = total % 60;
  if (minutos === 0) return `${segundos} s`;
  return segundos === 0 ? `${minutos} min` : `${minutos} min ${segundos} s`;
}

export function epitetoDe(personaje) {
  if (!personaje) return null;
  const nombre = typeof personaje === "string" ? personaje : personaje.nombre;
  return EPITETOS[nombre] || nombre || null;
}

/**
 * @param datos { semilla, jugador, aciertos, total, duracionMs, nivelOrden, personaje }
 *   semilla: el id del intento (misma semilla, misma cronica)
 *   personaje: nombre o { nombre }; sin personaje no hay cronica
 * @returns { titulo, texto } o null
 */
export function cronicaDelQuiz(datos) {
  const epiteto = epitetoDe(datos.personaje);
  if (!epiteto || !datos.jugador) return null;

  const aciertos = Number(datos.aciertos) || 0;
  const total = Number(datos.total) || 0;
  const orden = Math.min(6, Math.max(1, Math.round(Number(datos.nivelOrden) || 1)));
  const perfecto = total > 0 && aciertos === total;
  const variantes = CRONICAS_POR_NIVEL[orden]
    .map((v) => (typeof v === "string" ? { texto: v } : v))
    .filter((v) => !v.perfecto || perfecto);

  const elegida = variantes[hashParts("cronica", datos.semilla || "", orden) % variantes.length];
  const valores = {
    jugador: datos.jugador,
    epiteto,
    aciertos,
    total,
    tiempo: tiempoLegible(datos.duracionMs),
  };
  const texto = elegida.texto.replace(/\{([a-z]+)\}/g, (_, clave) => String(valores[clave] ?? ""));
  return { titulo: TITULO, texto };
}
