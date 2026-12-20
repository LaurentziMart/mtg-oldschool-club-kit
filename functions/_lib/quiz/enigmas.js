// Enigmas del quiz, como los de Shandalar.
//
// En Shandalar (MicroProse, 1997), cuando una criatura te corta el paso puedes
// "responder a un enigma". No hay una lista de preguntas: el juego elige cartas
// y pregunta por su fuerza, su resistencia, su coste o su habilidad, o ensena
// cuatro cartas y pregunta cual cumple algo. Aqui se hace igual, con los
// enunciados en castellano y los nombres de carta y de habilidad en ingles,
// tal como vienen impresos en las cartas de Old School.
//
// La dificultad sube con cada enigma: uno de calentamiento, cuatro normales y
// una escalada final. El "Muy difícil" puede pedir reconocer una carta por su
// texto de reglas, y los dos legendarios ya no preguntan numeros: reconocer
// una carta oscura por su cita de ambientacion (la de una impresion concreta)
// o por su ilustracion sin nombre, o saber quien la ilustro. Siempre con
// cartas que casi nadie juega hoy en Old School y opciones muy parecidas.
//
// Modulo puro: con la misma semilla sale exactamente el mismo quiz, de modo
// que cualquier intento se puede reconstruir para auditarlo.

import { createRng } from "../torneo/rng.js";
import { CARTAS, PREFIJO_ARTE } from "./cartas.js";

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

// Flying esta en casi la mitad de las criaturas con habilidad: si se eligiera
// la carta primero, "Flying" seria la respuesta demasiadas veces. Se elige
// antes el grupo, y los cinco "walk" cuentan como uno.
const GRUPOS_DE_HABILIDAD = [
  ["Flying"],
  ["First strike"],
  ["Trample"],
  ["Banding"],
  ["Regeneration"],
  ["Swampwalk", "Islandwalk", "Forestwalk", "Mountainwalk", "Plainswalk"],
];

export const PLANTILLAS = [
  "fuerza",
  "resistencia",
  "coste",
  "habilidad",
  "cual_fuerza",
  "cual_resistencia",
  "cual_coste",
  "cual_habilidad",
  "texto",
  "cita",
  "ilustracion",
  "artista",
];

// Las colecciones del repertorio, con el nombre de la impresion de la que sale
// la cita o el texto.
export const EDICIONES = { "2ed": "Unlimited", "4ed": "Fourth Edition", arn: "Arabian Nights", atq: "Antiquities", drk: "The Dark" };

// ---------------------------------------------------------------------
//  Escala de dificultad
// ---------------------------------------------------------------------

// Nivel de cada enigma segun su posicion en el quiz.
export const NIVELES_POR_POSICION = [1, 2, 2, 2, 2, 3, 3, 4, 5, 5];
export const TOTAL = NIVELES_POR_POSICION.length;
export const NOMBRE_DE_NIVEL = { 1: "Sencillo", 2: "Normal", 3: "Difícil", 4: "Muy difícil", 5: "Legendario" };

// La tabla evt_preguntas solo admite dificultad de 1 a 3.
const DIFICULTAD_EN_TABLA = { 1: 1, 2: 1, 3: 2, 4: 3, 5: 3 };

// Tipos de enigma que caben en cada nivel. "Cual de estas criaturas tiene
// Flying" no entra arriba: con cartas oscuras se adivina por el nombre.
const PLANTILLAS_POR_NIVEL = {
  1: ["fuerza", "resistencia", "habilidad", "cual_habilidad"],
  2: ["fuerza", "resistencia", "coste", "habilidad", "cual_fuerza", "cual_resistencia", "cual_habilidad"],
  3: ["fuerza", "resistencia", "coste", "habilidad", "cual_fuerza", "cual_resistencia", "cual_habilidad", "cual_coste"],
  4: ["fuerza", "resistencia", "coste", "cual_fuerza", "cual_resistencia", "cual_coste", "texto"],
  5: ["cita", "ilustracion", "artista"],
};
const MAXIMO_POR_PLANTILLA = 2;

// Tramo de cartas de cada nivel, ordenadas de la mas conocida (0) a la mas
// oscura (1). Los tramos se solapan un poco para que no haya saltos bruscos.
const TRAMOS = { 1: [0, 0.3], 2: [0.15, 0.55], 3: [0.4, 0.75], 4: [0.6, 0.9], 5: [0.8, 1] };

const PESO_PODER = { s: 0, a: 1, b: 2, c: 3, d: 4, f: 5 };
const PESO_COLECCION = { "2ed": 0, "4ed": 0, atq: 1, arn: 1.5, drk: 1.5 };
const PESO_RAREZA = { common: 0, uncommon: 0.5, rare: 1 };

/**
 * Lo oscura que es una carta hoy en Old School, de 0 (Black Lotus) a 14,5 (una
 * rara de The Dark o de Arabian Nights que nadie juega). Pesa sobre todo lo que
 * se juega (nivel de poder segun s30), y despues la coleccion (las basicas se
 * reimprimieron sin parar) y la rareza (de las raras hubo menos copias).
 */
export function oscuridad(carta) {
  return (PESO_PODER[carta.poder] ?? 5) * 2 + (PESO_COLECCION[carta.coleccion] ?? 1) * 2 + (PESO_RAREZA[carta.rareza] ?? 0.5) * 1.5;
}

// Palabra que delataria la habilidad en el nombre de la carta: preguntar si
// "Flying Men" tiene Flying no es un enigma.
const PISTA_EN_EL_NOMBRE = {
  Flying: "flying",
  "First strike": "strike",
  Trample: "trampl",
  Banding: "band",
  Regeneration: "regenerat",
  Swampwalk: "swamp",
  Islandwalk: "island",
  Forestwalk: "forest",
  Mountainwalk: "mountain",
  Plainswalk: "plains",
};

export function nombreDelata(nombre, habilidad) {
  return String(nombre).toLowerCase().includes(PISTA_EN_EL_NOMBRE[habilidad]);
}

// Palabras de un nombre que no sirven de pista.
const PALABRAS_VACIAS = new Set(["the", "of", "from", "and", "with", "to", "a", "an", "in", "on"]);

/**
 * Raices de las palabras del nombre de una carta ("Granite Gargoyle" ->
 * "granit", "gargoyl"): si salen en su cita o en su texto, el enigma se
 * resolveria leyendo. Se recorta la ultima letra para pillar plurales.
 */
export function raicesDelNombre(nombre) {
  return String(nombre)
    .toLowerCase()
    .split(/[^a-z']+/)
    .map((p) => p.replace(/'s$/, ""))
    .filter((p) => p.length >= 4 && !PALABRAS_VACIAS.has(p))
    .map((p) => p.slice(0, Math.max(4, p.length - 1)));
}

export function textoDelata(textoLibre, nombre) {
  const t = String(textoLibre || "").toLowerCase();
  return raicesDelNombre(nombre).some((r) => t.includes(r));
}

/** El texto de reglas con el nombre de la carta tapado. */
export function textoSinNombre(carta) {
  return String(carta.texto || "").split(carta.nombre).join("esta carta");
}

// ---------------------------------------------------------------------
//  Utilidades
// ---------------------------------------------------------------------

const elegir = (rng, lista) => (lista.length ? lista[Math.floor(rng() * lista.length)] : null);

function barajar(rng, lista) {
  const out = lista.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function simbolos(coste) {
  return [...String(coste || "").matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
}

// El plan gratuito de Cloudflare da 10 ms de CPU por peticion: cada coste se
// analiza una sola vez por instancia.
const COSTES = new Map();
function datosDeCoste(coste) {
  let datos = COSTES.get(coste);
  if (!datos) {
    const s = simbolos(coste);
    datos = {
      valor: s.reduce((total, x) => total + (/^[0-9]+$/.test(x) ? Number(x) : x === "X" ? 0 : 1), 0),
      // Dos costes son el mismo si tienen los mismos simbolos, en cualquier orden.
      firma: s.slice().sort().join("|"),
      colores: new Set(s.filter((x) => x.length === 1 && "WUBRG".includes(x))),
    };
    COSTES.set(coste, datos);
  }
  return datos;
}

/** Coste de mana total ("converted mana cost"): {3}{W}{W} = 5. X cuenta 0. */
export function valorDeMana(coste) {
  return datosDeCoste(coste).valor;
}

const firmaDeCoste = (coste) => datosDeCoste(coste).firma;
const coloresDe = (coste) => datosDeCoste(coste).colores;

export function urlArte(carta) {
  return carta && carta.arte ? PREFIJO_ARTE + carta.arte : null;
}

function vistaCarta(carta) {
  return { nombre: carta.nombre, artista: carta.artista || null, arte: urlArte(carta) };
}

// Una carta de los datos, o una vista ya recortada (sin nombre o sin artista)
// para los enigmas legendarios.
function vistaDe(carta) {
  return "coste" in carta ? vistaCarta(carta) : carta;
}

// Listas de cartas por tipo de enigma, ordenadas de la mas conocida a la mas
// oscura. Se calculan una vez por instancia.
const POOLS = new WeakMap();
function poolDe(cartas) {
  let pool = POOLS.get(cartas);
  if (!pool) {
    const ordenar = (lista) => lista.slice().sort((a, b) => oscuridad(a) - oscuridad(b) || a.nombre.localeCompare(b.nombre, "en"));
    pool = {
      // Sin las que cambian de fuerza solas (Kird Ape): su "fuerza" se discute.
      criaturasPT: ordenar(cartas.filter((c) => c.fuerza !== null && c.resistencia !== null && !c.pt_variable)),
      criaturas: ordenar(cartas.filter((c) => (c.fuerza !== null && c.resistencia !== null) || c.habilidades.length > 0)),
      conHabilidad: ordenar(cartas.filter((c) => c.habilidades.length > 0)),
      conCoste: ordenar(cartas.filter((c) => c.coste && !c.coste.includes("{X}"))),
      // Cita sin pistas: ni el nombre de la carta ni una palabra de el.
      conCita: ordenar(cartas.filter((c) => c.cita && !textoDelata(c.cita, c.nombre))),
      // Texto con algo que leer (no solo "Flying") y que, tapado el nombre, no
      // lo delate.
      conTexto: ordenar(cartas.filter((c) => c.texto && c.texto.length >= 40 && !textoDelata(textoSinNombre(c), c.nombre))),
      conArte: ordenar(cartas.filter((c) => c.arte && c.artista)),
      todas: ordenar(cartas),
    };
    POOLS.set(cartas, pool);
  }
  return pool;
}

function trozo(lista, desde, hasta) {
  return lista.slice(Math.floor(desde * lista.length), Math.ceil(hasta * lista.length));
}

/**
 * Cartas libres del tramo del nivel que cumplen el filtro. Si no queda
 * ninguna, el tramo se abre poco a poco antes de rendirse.
 */
function objetivos(ctx, lista, filtro = () => true) {
  const [desde, hasta] = TRAMOS[ctx.nivel];
  for (const margen of [0, 0.15, 0.3, 1]) {
    const libres = ctx.libres(trozo(lista, Math.max(0, desde - margen), Math.min(1, hasta + margen))).filter(filtro);
    if (libres.length) return libres;
  }
  return [];
}

// Donde se buscan los distractores de "cual de estas": arriba, entre cartas
// igual de oscuras, para que no se pueda acertar descartando las conocidas.
function candidatosADistractor(ctx, lista) {
  const desde = ctx.nivel <= 2 ? 0 : ctx.nivel === 3 ? 0.25 : 0.5;
  return ctx.libres(trozo(lista, desde, 1));
}

/**
 * Cuatro numeros distintos, en orden, uno de ellos el correcto. Cuanto mas
 * alto el nivel, mas juntos: en los niveles 4 y 5 son cuatro seguidos.
 */
function opcionesNumericas(rng, correcto, maximo, nivel) {
  let valores;
  if (nivel >= 4) {
    const primeroMin = Math.max(0, correcto - 3);
    const primeroMax = Math.max(primeroMin, Math.min(correcto, maximo - 3));
    const primero = primeroMin + Math.floor(rng() * (primeroMax - primeroMin + 1));
    valores = [primero, primero + 1, primero + 2, primero + 3];
  } else {
    let radio = nivel === 3 ? 2 : 3;
    let cerca = [];
    do {
      cerca = [];
      for (let v = Math.max(0, correcto - radio); v <= Math.min(maximo, correcto + radio); v++) if (v !== correcto) cerca.push(v);
      radio++;
    } while (cerca.length < 3);
    valores = [correcto, ...barajar(rng, cerca).slice(0, 3)];
  }
  return valores.sort((a, b) => a - b).map((v) => ({ texto: String(v), correcta: v === correcto }));
}

// Tres distractores: se prueba cada criterio de parecido en orden y, si ninguno
// da tres cartas, se usan los candidatos tal cual.
function distractores(rng, candidatos, ...parecidos) {
  for (const parecido of parecidos) {
    const encajan = candidatos.filter(parecido);
    if (encajan.length >= 3) return barajar(rng, encajan).slice(0, 3);
  }
  return barajar(rng, candidatos).slice(0, 3);
}

function opcionesDeCartas(rng, objetivo, otras) {
  return barajar(rng, [objetivo, ...otras]).map((c) => ({ texto: c.nombre, correcta: c === objetivo }));
}

function mismoColor(a, b) {
  const ca = coloresDe(a.coste);
  const cb = coloresDe(b.coste);
  return ca.size === 0 ? cb.size === 0 : [...cb].some((x) => ca.has(x));
}

// ---------------------------------------------------------------------
//  Una plantilla por tipo de enigma
// ---------------------------------------------------------------------

function deUnNumero(ctx, campo) {
  const carta = elegir(ctx.rng, objetivos(ctx, ctx.pool.criaturasPT));
  if (!carta) return null;
  return {
    plantilla: campo,
    enunciado: campo === "fuerza" ? `¿Cuál es la fuerza de ${carta.nombre}?` : `¿Cuál es la resistencia de ${carta.nombre}?`,
    carta,
    opciones: opcionesNumericas(ctx.rng, carta[campo], 15, ctx.nivel),
    usadas: [carta],
  };
}

function cualDeUnNumero(ctx, campo) {
  const objetivo = elegir(ctx.rng, objetivos(ctx, ctx.pool.criaturasPT));
  if (!objetivo) return null;
  const valor = objetivo[campo];
  const cerca = ctx.nivel >= 3 ? 1 : 2;
  const otras = distractores(
    ctx.rng,
    candidatosADistractor(ctx, ctx.pool.criaturasPT).filter((c) => c !== objetivo && c[campo] !== valor),
    (c) => Math.abs(c[campo] - valor) <= cerca && (ctx.nivel < 4 || mismoColor(objetivo, c)),
    (c) => Math.abs(c[campo] - valor) <= cerca,
    (c) => Math.abs(c[campo] - valor) <= 2
  );
  if (otras.length < 3) return null;
  return {
    plantilla: `cual_${campo}`,
    enunciado: campo === "fuerza" ? `¿Cuál de estas criaturas tiene fuerza ${valor}?` : `¿Cuál de estas criaturas tiene resistencia ${valor}?`,
    carta: null,
    opciones: opcionesDeCartas(ctx.rng, objetivo, otras),
    usadas: [objetivo, ...otras],
  };
}

function mismoTipo(a, b) {
  return (a.tipo || "") === (b.tipo || "");
}

// "Cual de estas cartas..." sobre un dato que solo tiene la correcta (su cita,
// su texto, su ilustracion): los distractores, del mismo tipo y color y, si
// puede ser, de la misma coleccion o del mismo artista, para que no se pueda
// descartar ninguno por encima.
function reconocerCarta(ctx, lista, objetivo, ...parecidos) {
  const candidatos = candidatosADistractor(ctx, lista).filter((c) => c !== objetivo && c.nombre !== objetivo.nombre);
  return distractores(ctx.rng, candidatos, ...parecidos, (c) => mismoTipo(objetivo, c) && mismoColor(objetivo, c), (c) => mismoColor(objetivo, c));
}

const GENERADORES = {
  fuerza: (ctx) => deUnNumero(ctx, "fuerza"),
  resistencia: (ctx) => deUnNumero(ctx, "resistencia"),

  coste(ctx) {
    const carta = elegir(ctx.rng, objetivos(ctx, ctx.pool.conCoste));
    if (!carta) return null;
    return {
      plantilla: "coste",
      enunciado: `¿Cuánto maná cuesta en total ${carta.nombre}?`,
      carta,
      opciones: opcionesNumericas(ctx.rng, valorDeMana(carta.coste), 16, ctx.nivel),
      usadas: [carta],
    };
  },

  habilidad(ctx) {
    const libres = objetivos(ctx, ctx.pool.conHabilidad, (c) => !c.habilidades.some((h) => nombreDelata(c.nombre, h)));
    const grupos = GRUPOS_DE_HABILIDAD.filter((g) => libres.some((c) => c.habilidades.some((h) => g.includes(h))));
    const grupo = elegir(ctx.rng, grupos);
    if (!grupo) return null;
    const carta = elegir(ctx.rng, libres.filter((c) => c.habilidades.some((h) => grupo.includes(h))));
    const correcta = elegir(ctx.rng, carta.habilidades.filter((h) => grupo.includes(h)));
    // Ninguna otra habilidad de la carta puede aparecer como opcion, ni una que
    // su texto mencione (la gana a ratos o la da): se podria discutir.
    const otras = barajar(
      ctx.rng,
      HABILIDADES.filter((h) => !carta.habilidades.includes(h) && !(carta.menciona || []).includes(h))
    ).slice(0, 3);
    return {
      plantilla: "habilidad",
      enunciado: `¿Qué habilidad tiene ${carta.nombre}?`,
      carta,
      opciones: barajar(ctx.rng, [correcta, ...otras]).map((h) => ({ texto: h, correcta: h === correcta })),
      usadas: [carta],
    };
  },

  cual_fuerza: (ctx) => cualDeUnNumero(ctx, "fuerza"),
  cual_resistencia: (ctx) => cualDeUnNumero(ctx, "resistencia"),

  cual_coste(ctx) {
    const objetivo = elegir(ctx.rng, objetivos(ctx, ctx.pool.conCoste));
    if (!objetivo) return null;
    const firma = firmaDeCoste(objetivo.coste);
    const total = valorDeMana(objetivo.coste);
    const candidatos = candidatosADistractor(ctx, ctx.pool.conCoste).filter((c) => c !== objetivo && firmaDeCoste(c.coste) !== firma);
    // Arriba, mismo color y mismo coste total: {2}{B}{B} contra {3}{B}.
    const otras = ctx.nivel >= 4
      ? distractores(
          ctx.rng,
          candidatos,
          (c) => mismoColor(objetivo, c) && valorDeMana(c.coste) === total,
          (c) => mismoColor(objetivo, c) && Math.abs(valorDeMana(c.coste) - total) <= 1
        )
      : distractores(ctx.rng, candidatos, (c) => mismoColor(objetivo, c) && Math.abs(valorDeMana(c.coste) - total) <= 1);
    if (otras.length < 3) return null;
    return {
      plantilla: "cual_coste",
      // El movil pinta {3}{W}{W} como simbolos de mana.
      enunciado: `¿Cuál de estas cartas cuesta ${objetivo.coste}?`,
      carta: null,
      opciones: opcionesDeCartas(ctx.rng, objetivo, otras),
      usadas: [objetivo, ...otras],
    };
  },

  // Muy dificil: reconocer una carta por su texto de reglas, sin su nombre.
  texto(ctx) {
    const objetivo = elegir(ctx.rng, objetivos(ctx, ctx.pool.conTexto));
    if (!objetivo) return null;
    const otras = reconocerCarta(
      ctx,
      ctx.pool.conTexto,
      objetivo,
      (c) => mismoTipo(objetivo, c) && mismoColor(objetivo, c) && c.coleccion === objetivo.coleccion
    );
    if (otras.length < 3) return null;
    return {
      plantilla: "texto",
      enunciado: "¿Qué carta tiene este texto de reglas?",
      cita: textoSinNombre(objetivo),
      carta: null,
      opciones: opcionesDeCartas(ctx.rng, objetivo, otras),
      usadas: [objetivo, ...otras],
    };
  },

  // Legendario: la cita de ambientacion de una impresion concreta.
  cita(ctx) {
    const objetivo = elegir(ctx.rng, objetivos(ctx, ctx.pool.conCita));
    if (!objetivo) return null;
    // El enunciado nombra la coleccion: todas las opciones son de ella (si no,
    // se descartarian solas), y mejor si tambien llevan cita.
    const candidatos = candidatosADistractor(ctx, ctx.pool.todas).filter((c) => c !== objetivo && c.coleccion === objetivo.coleccion);
    const otras = distractores(
      ctx.rng,
      candidatos,
      (c) => c.cita && mismoTipo(objetivo, c) && mismoColor(objetivo, c),
      (c) => c.cita && mismoColor(objetivo, c),
      (c) => mismoTipo(objetivo, c) && mismoColor(objetivo, c),
      (c) => c.cita && mismoTipo(objetivo, c),
      (c) => mismoColor(objetivo, c)
    );
    if (otras.length < 3) return null;
    return {
      plantilla: "cita",
      enunciado: `¿Qué carta de ${EDICIONES[objetivo.coleccion] || objetivo.coleccion} lleva esta cita?`,
      cita: objetivo.cita,
      carta: null,
      opciones: opcionesDeCartas(ctx.rng, objetivo, otras),
      usadas: [objetivo, ...otras],
    };
  },

  // Legendario: la ilustracion sola, sin nombre ni artista. Las otras opciones
  // son del mismo artista si puede ser: el estilo no ayuda.
  ilustracion(ctx) {
    const objetivo = elegir(ctx.rng, objetivos(ctx, ctx.pool.conArte));
    if (!objetivo) return null;
    const otras = reconocerCarta(
      ctx,
      ctx.pool.conArte,
      objetivo,
      (c) => c.artista === objetivo.artista && mismoTipo(objetivo, c) && mismoColor(objetivo, c),
      (c) => c.artista === objetivo.artista && mismoColor(objetivo, c),
      (c) => c.artista === objetivo.artista,
      (c) => mismoTipo(objetivo, c) && mismoColor(objetivo, c) && c.coleccion === objetivo.coleccion
    );
    if (otras.length < 3) return null;
    return {
      plantilla: "ilustracion",
      enunciado: "¿De qué carta es esta ilustración?",
      carta: { nombre: null, artista: null, arte: urlArte(objetivo) },
      opciones: opcionesDeCartas(ctx.rng, objetivo, otras),
      usadas: [objetivo, ...otras],
    };
  },

  // Legendario: quien ilustro una carta oscura (sin ensenar la ilustracion).
  // Las otras opciones son artistas que pintaron cartas de su color y su
  // coleccion.
  artista(ctx) {
    const objetivo = elegir(ctx.rng, objetivos(ctx, ctx.pool.conArte));
    if (!objetivo) return null;
    const correcto = objetivo.artista;
    const artistasDe = (filtro) => [...new Set(ctx.pool.conArte.filter(filtro).map((c) => c.artista))].filter((a) => a !== correcto);
    let otros = [];
    for (const filtro of [
      (c) => c.coleccion === objetivo.coleccion && mismoColor(objetivo, c),
      (c) => c.coleccion === objetivo.coleccion,
      () => true,
    ]) {
      otros = artistasDe(filtro);
      if (otros.length >= 3) break;
    }
    if (otros.length < 3) return null;
    const opciones = barajar(ctx.rng, [correcto, ...barajar(ctx.rng, otros).slice(0, 3)]).map((a) => ({ texto: a, correcta: a === correcto }));
    return {
      plantilla: "artista",
      enunciado: `¿Quién ilustró ${objetivo.nombre} en ${EDICIONES[objetivo.coleccion] || objetivo.coleccion}?`,
      carta: { nombre: objetivo.nombre, artista: null, arte: null },
      opciones,
      usadas: [objetivo],
    };
  },

  cual_habilidad(ctx) {
    const conHabilidad = objetivos(ctx, ctx.pool.conHabilidad, (c) => !c.habilidades.some((h) => nombreDelata(c.nombre, h)));
    const grupos = GRUPOS_DE_HABILIDAD.filter((g) => conHabilidad.some((c) => c.habilidades.some((h) => g.includes(h))));
    const grupo = elegir(ctx.rng, grupos);
    if (!grupo) return null;
    const objetivo = elegir(ctx.rng, conHabilidad.filter((c) => c.habilidades.some((h) => grupo.includes(h))));
    const habilidad = elegir(ctx.rng, objetivo.habilidades.filter((h) => grupo.includes(h)));
    // Un distractor tampoco puede mencionar la habilidad en su texto (Zombie
    // Master da Swampwalk) ni llevar la palabra en el nombre: seria una
    // trampa ("Island Fish" en una pregunta de Islandwalk). En el nivel 1 son
    // de cualquier color, que es mas facil.
    const candidatos = candidatosADistractor(ctx, ctx.pool.criaturas).filter(
      (c) =>
        c !== objetivo &&
        !c.habilidades.includes(habilidad) &&
        !(c.menciona || []).includes(habilidad) &&
        !nombreDelata(c.nombre, habilidad)
    );
    const otras = ctx.nivel <= 1 ? distractores(ctx.rng, candidatos) : distractores(ctx.rng, candidatos, (c) => mismoColor(objetivo, c));
    if (otras.length < 3) return null;
    return {
      plantilla: "cual_habilidad",
      enunciado: habilidad === "Regeneration" ? "¿Cuál de estas criaturas puede regenerarse?" : `¿Cuál de estas criaturas tiene ${habilidad}?`,
      carta: null,
      opciones: opcionesDeCartas(ctx.rng, objetivo, otras),
      usadas: [objetivo, ...otras],
    };
  },
};

/**
 * Genera los enigmas de un quiz, del mas facil al mas dificil.
 *
 * Ninguna carta se repite en todo el quiz (ni como pregunta ni como opcion):
 * asi un enigma no da pistas para otro. Ningun tipo de enigma sale mas de dos
 * veces.
 *
 * @returns {Array<{ plantilla, nivel, nivel_nombre, dificultad, enunciado, carta, opciones: Array<{texto, correcta}> }>}
 *   carta: { nombre, artista, arte } en los enigmas sobre una carta; null en
 *   los de "cual de estas". Las opciones van en el orden en que se muestran.
 */
export function generarQuiz(semilla, { cartas = CARTAS, niveles = NIVELES_POR_POSICION } = {}) {
  const rng = createRng(String(semilla));
  const pool = poolDe(cartas);
  const usadas = new Set();
  const veces = {};
  const libres = (lista) => lista.filter((c) => !usadas.has(c.nombre));

  return niveles.map((nivel) => {
    const ctx = { rng, pool, nivel, libres };
    const delNivel = PLANTILLAS_POR_NIVEL[nivel];
    const sinAgotar = delNivel.filter((p) => (veces[p] || 0) < MAXIMO_POR_PLANTILLA);
    let enigma = null;
    for (const plantilla of [...barajar(rng, sinAgotar), ...barajar(rng, PLANTILLAS)]) {
      enigma = GENERADORES[plantilla](ctx);
      if (enigma) break;
    }
    if (!enigma) throw new Error("No hay cartas suficientes para generar el quiz");
    veces[enigma.plantilla] = (veces[enigma.plantilla] || 0) + 1;
    for (const c of enigma.usadas) usadas.add(c.nombre);
    return {
      plantilla: enigma.plantilla,
      nivel,
      nivel_nombre: NOMBRE_DE_NIVEL[nivel],
      dificultad: DIFICULTAD_EN_TABLA[nivel],
      enunciado: enigma.enunciado,
      // Texto citado (una cita de ambientacion o un texto de reglas) que se
      // ensena aparte, debajo del enunciado.
      ...(enigma.cita ? { cita: enigma.cita } : {}),
      carta: enigma.carta ? vistaDe(enigma.carta) : null,
      opciones: enigma.opciones,
    };
  });
}

/** Carta de la que trata un enigma: la del enunciado o la respuesta correcta. */
export function cartaDelEnigma(enigma, cartas = CARTAS) {
  const nombre = enigma.carta && enigma.carta.nombre ? enigma.carta.nombre : (enigma.opciones.find((o) => o.correcta) || {}).texto;
  return cartas.find((c) => c.nombre === nombre) || null;
}
