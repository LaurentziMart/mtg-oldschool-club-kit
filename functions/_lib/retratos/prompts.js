// Instrucciones para el modelo que pinta los retratos.
//
// Modulo puro. El servidor decide QUE se pinta (este texto, la semilla y el
// tamano); el agente del portatil solo lo mete en su flujo de ComfyUI. Asi se
// puede cambiar de modelo sin tocar el servidor.
//
// El modelo recibe dos imagenes de referencia: la 1 es la foto del jugador y la
// 2 la ilustracion de la carta de su personaje. Las instrucciones van en ingles,
// que es como mejor las entienden estos modelos.
//
// Lo aprendido en la primera prueba real (FLUX.2 [klein] 4B, Juzam Djinn):
// describir una escena inventada ("a dark djinn in a desert palace") hacia que
// el modelo ignorase la carta y pintase otra cosa, y "dark" le oscurecia la piel
// a la persona. Describiendo lo que HAY en la ilustracion y pidiendo
// "transformar" a la persona en esa criatura, recrea la carta (composicion,
// colores, estilo) con la cara, el pelo, la barba y las gafas del jugador.
// Pero nombrar las gafas hacia que se las pusiera a todos, las llevaran o no:
// ahora se pide no anadir a la cara nada que no este en la foto.
//
// Lo aprendido el 18-12-2026, con los 17 personajes y fotos de verdad: las
// descripciones que pedian un SEGUNDO personaje con cara ("otro merfolk
// detras", "mas goblins", "un hombrecillo con turbante", "junto a un oso")
// salian con caras dobles, cuerpos fundidos y brazos de mas. Con 4 pasos y dos
// imagenes de referencia el modelo no da para dos figuras: en estas
// descripciones va una sola, y el prompt dice cuantas caras y brazos hay.

import { hash32 } from "../torneo/rng.js";

// Lo que se ve en la ilustracion de cada criatura por defecto
// (functions/_lib/quiz/personajes.js), escrito como destino de la
// transformacion. Si la carta no tiene a nadie cuya cara pueda ser la del
// jugador (una maquina, unos osos, un dragon), el jugador entra en la escena.
// Si el organizador rellena evt_personajes.prompt, manda lo suyo.
export const DESCRIPCIONES = {
  "Merfolk Assassin":
    "the merfolk with pale blue skin and pointed fin-like ears, rising from the sea up to the nose with a sinister stare, a sailing ship behind, drawn in ink and watercolour",
  "Ghazbán Ogre": "the dark-skinned ogre with big pointed ears and a gold nose ring, crouching on rocks in a blue stone cave",
  "Serendib Efreet":
    "the muscular crimson-skinned efreet with long claws and wild white hair streaming upwards, conjuring a swirl of blue water, bare-chested with red bracers",
  Ornithopter:
    "the pilot strapped into the wooden flying machine with golden bat-like wings, drawn in ink and faded colours on an old parchment covered in notes",
  "Goblin Balloon Brigade":
    "a single green-skinned goblin alone in the basket of a patched balloon, throwing a spiked ball over a battlefield",
  "Merfolk of the Pearl Trident":
    "the blue-skinned merfolk with pointed ears and long flowing sea-green hair, alone underwater among green weeds",
  "Mons's Goblin Raiders":
    "a single green-skinned goblin raider in a fur vest, holding a spear and a round shield, alone in a snowy pine forest",
  Squire: "the bare-headed squire in a simple tunic, gripping the hilt of a sword, alone with a white horse behind",
  "Ironclaw Orcs": "the grey-green orc with a red helmet, glowing red eyes, tusks and a snarling open mouth",
  "Apprentice Wizard":
    "the startled wizard with a tall blue pointed hat and blue robes, holding a golden wand, against a swirling red marbled background",
  "Llanowar Elves":
    "the elf seen in profile, with pointed ears, an ornate golden helmet and a crest of long red hair, against a yellow and black background",
  "Grizzly Bears":
    "a burly woodsman with a fur cloak and the bear-head hood pushed back, his face large and clearly visible, alone on the rocks of a rushing river, with pine forest behind",
  "Sengir Vampire":
    "the pale yellowish vampire with pointed ears, hollow cheeks and a thin trickle of blood at the lips, in front of branching red veins",
  "Serra Angel":
    "the angel raising a sword to the sky, with great brown feathered wings and white robes, against a pale blue sky",
  "Hypnotic Specter":
    "the rider in heavy grey plate armour holding a long spear, bare-headed with the helmet under one arm so the face is fully visible, the eyes glowing red, painted in greyscale on a black background",
  "Shivan Dragon":
    "the rider on the back of the huge orange-and-green dragon with red bat wings and yellow claws, against a starry blue sky",
  "Mahamoti Djinn":
    "the genie with bare muscular arms crossed, a green vest and a golden armband, rising alone from the smoke of a magic lamp, against a cracked cream wall",
  "Juzám Djinn":
    "a huge green-skinned djinn with big curved horns and a wicked grin, against a red background; the djinn's face is the person's own face from image 1, only tinted green, with the same eyes, nose, mouth, jawline and facial hair, painted in the same style",
  "Lord of the Pit":
    "the same composition as image 2: a towering demon of red sinew and ribs filling the picture, enormous dark bat wings arching overhead, a white glow above, in the loose pen-and-ink and watercolour style of image 2 with a pale blue sky; the demon's head is the person from image 1, with red skin and small horns, clearly recognizable",
  "Force of Nature":
    "the hulking green swamp creature made of mud and moss, with glowing red eyes, wading through a misty swamp",
};

export const WORKFLOW = "retrato_flux2_klein_v2";
export const TAMANO = { ancho: 1024, alto: 1024 };

/**
 * Texto para el modelo.
 * @param personaje { nombre, carta_nombre, prompt } (fila de evt_personajes)
 */
export function promptDelRetrato(personaje) {
  const carta = (personaje && (personaje.carta_nombre || personaje.nombre)) || "a fantasy hero";
  const propio = personaje && personaje.prompt ? String(personaje.prompt).trim() : "";
  const destino = propio || DESCRIPCIONES[carta] || `the main character of the card "${carta}"`;
  return [
    `Transform the person from image 1 into the scene painted in image 2, a 1990s Magic: The Gathering card illustration ("${carta}"): the person becomes ${destino}.`,
    "Keep the person recognizable: same face shape, eyes, nose, mouth, hairline and facial hair as in image 1.",
    "Do not add anything to the face that is not in image 1: no eyewear, jewellery, piercings or face paint unless image 1 shows them.",
    "If the creature is not human (green, blue, grey or crimson skin, mud or scales), give the person that skin; otherwise keep the person's own skin tone.",
    "Copy the painting of image 2: the same traditional medium, brush strokes, colour palette, lighting, composition and background.",
    "The person is the main character. No text, no letters, no card frame, no border, no watermark, no signature.",
    // Un modelo destilado con dos imagenes de referencia tiende a fundir las dos
    // caras o a repetir miembros si no se le dice cuantos hay.
    "Exactly one person in the picture: one single head with one face, two arms, two hands and the right number of fingers. No duplicated or merged faces, no extra limbs, no deformed anatomy.",
  ].join(" ");
}

/**
 * Semilla numerica para el muestreo: estable por trabajo, para que un reintento
 * del mismo trabajo pinte lo mismo y "Regenerar" (trabajo nuevo) pinte otra cosa.
 */
export function semillaDe(texto) {
  return hash32(`retrato:${texto}`);
}
