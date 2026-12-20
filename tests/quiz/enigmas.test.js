// Pruebas de los enigmas del quiz: cada enigma se vuelve a comprobar contra los
// datos de las cartas, en cientos de quizzes distintos.

import test from "node:test";
import assert from "node:assert/strict";

import {
  generarQuiz,
  valorDeMana,
  nombreDelata,
  oscuridad,
  cartaDelEnigma,
  HABILIDADES,
  TOTAL,
  NIVELES_POR_POSICION,
  NOMBRE_DE_NIVEL,
  EDICIONES,
  urlArte,
  textoSinNombre,
  textoDelata,
} from "../../functions/_lib/quiz/enigmas.js";
import { CARTAS } from "../../functions/_lib/quiz/cartas.js";
import { habilidadesDe, leerNiveles, fuerzaVariable, mencionesDe, HABILIDADES as HABILIDADES_DEL_SCRIPT } from "../../scripts/generar-cartas-quiz.mjs";

const porNombre = new Map(CARTAS.map((c) => [c.nombre, c]));
const firma = (coste) => [...String(coste).matchAll(/\{([^}]+)\}/g)].map((m) => m[1]).sort().join("|");
const QUIZZES = 400;
const quizzes = Array.from({ length: QUIZZES }, (_, i) => generarQuiz(`prueba-${i}`));

// Vuelve a calcular que opciones cumplen el enunciado, sin mirar la marca.
function opcionesQueCumplen(e) {
  const cartaDe = (texto) => porNombre.get(texto);
  switch (e.plantilla) {
    case "fuerza":
    case "resistencia": {
      const carta = porNombre.get(e.carta.nombre);
      return e.opciones.filter((o) => Number(o.texto) === carta[e.plantilla]);
    }
    case "coste": {
      const carta = porNombre.get(e.carta.nombre);
      return e.opciones.filter((o) => Number(o.texto) === valorDeMana(carta.coste));
    }
    case "habilidad": {
      const carta = porNombre.get(e.carta.nombre);
      return e.opciones.filter((o) => carta.habilidades.includes(o.texto));
    }
    case "cual_fuerza":
    case "cual_resistencia": {
      const valor = Number(/(\d+)\?$/.exec(e.enunciado)[1]);
      const campo = e.plantilla === "cual_fuerza" ? "fuerza" : "resistencia";
      return e.opciones.filter((o) => cartaDe(o.texto)[campo] === valor);
    }
    case "cual_coste": {
      const coste = /cuesta (.+)\?$/.exec(e.enunciado)[1];
      return e.opciones.filter((o) => firma(cartaDe(o.texto).coste) === firma(coste));
    }
    case "cual_habilidad": {
      const habilidad = /regenerarse/.test(e.enunciado) ? "Regeneration" : /tiene (.+)\?$/.exec(e.enunciado)[1];
      return e.opciones.filter((o) => cartaDe(o.texto).habilidades.includes(habilidad));
    }
    case "texto":
      return e.opciones.filter((o) => textoSinNombre(cartaDe(o.texto)) === e.cita);
    case "cita":
      return e.opciones.filter((o) => cartaDe(o.texto).cita === e.cita);
    case "ilustracion":
      return e.opciones.filter((o) => urlArte(cartaDe(o.texto)) === e.carta.arte);
    case "artista": {
      const carta = porNombre.get(e.carta.nombre);
      return e.opciones.filter((o) => o.texto === carta.artista);
    }
    default:
      throw new Error(`plantilla desconocida ${e.plantilla}`);
  }
}

test("cada quiz trae 10 enigmas con 4 opciones distintas y una sola correcta", () => {
  for (const quiz of quizzes) {
    assert.equal(quiz.length, TOTAL);
    for (const e of quiz) {
      assert.equal(e.opciones.length, 4, e.enunciado);
      assert.equal(new Set(e.opciones.map((o) => o.texto)).size, 4, `opciones repetidas: ${e.enunciado}`);
      assert.equal(e.opciones.filter((o) => o.correcta).length, 1, e.enunciado);
      assert.ok(e.enunciado.startsWith("¿") && e.enunciado.endsWith("?"));
      assert.ok(e.dificultad >= 1 && e.dificultad <= 3);
    }
  }
});

test("la respuesta marcada es la unica que cumple el enunciado segun los datos de las cartas", () => {
  for (const quiz of quizzes) {
    for (const e of quiz) {
      const cumplen = opcionesQueCumplen(e);
      assert.equal(cumplen.length, 1, `${e.enunciado} -> ${e.opciones.map((o) => o.texto).join(" | ")}`);
      assert.equal(cumplen[0].correcta, true, e.enunciado);
    }
  }
});

test("ninguna carta se repite dentro de un quiz", () => {
  for (const quiz of quizzes) {
    const nombres = [];
    for (const e of quiz) {
      if (e.carta && e.carta.nombre) nombres.push(e.carta.nombre);
      if (e.plantilla.startsWith("cual_") || ["texto", "cita", "ilustracion"].includes(e.plantilla)) nombres.push(...e.opciones.map((o) => o.texto));
    }
    assert.equal(new Set(nombres).size, nombres.length, nombres.join(", "));
  }
});

test("la dificultad sube: uno sencillo, cuatro normales y cinco en escalada hasta dos legendarios", () => {
  assert.deepEqual(NIVELES_POR_POSICION, [1, 2, 2, 2, 2, 3, 3, 4, 5, 5]);
  for (const quiz of quizzes) {
    assert.deepEqual(quiz.map((e) => e.nivel), NIVELES_POR_POSICION);
    assert.deepEqual(quiz.map((e) => e.nivel_nombre), NIVELES_POR_POSICION.map((n) => NOMBRE_DE_NIVEL[n]));
    assert.ok(quiz.every((e) => e.dificultad >= 1 && e.dificultad <= 3), "la tabla solo admite dificultad de 1 a 3");
  }
  assert.equal(NOMBRE_DE_NIVEL[5], "Legendario");
});

test("cuanto mas alto el nivel, mas oscuras son las cartas", () => {
  const media = (nivel) => {
    const cartas = quizzes.flatMap((q) => q.filter((e) => e.nivel === nivel)).map((e) => cartaDelEnigma(e));
    return cartas.reduce((s, c) => s + oscuridad(c), 0) / cartas.length;
  };
  const medias = [1, 2, 3, 4, 5].map(media);
  for (let i = 1; i < medias.length; i++) assert.ok(medias[i] > medias[i - 1], `nivel ${i + 1}: ${medias.map((m) => m.toFixed(1)).join(" < ")}`);
  assert.ok(medias[4] - medias[0] > 5, "entre el primero y los legendarios hay un salto grande");
});

test("los legendarios son de cartas que casi nadie juega hoy en Old School", () => {
  for (const quiz of quizzes) {
    for (const e of quiz.filter((x) => x.nivel === 5)) {
      const carta = cartaDelEnigma(e);
      assert.ok(["d", "f"].includes(carta.poder), `${e.enunciado} -> ${carta.nombre} (${carta.poder})`);
    }
  }
});

test("arriba las opciones no dan pistas: cartas igual de oscuras y numeros seguidos", () => {
  for (const quiz of quizzes) {
    for (const e of quiz.filter((x) => x.nivel >= 4)) {
      if (e.plantilla.startsWith("cual_")) {
        // Si una opcion fuera una carta conocida, se descartaria sin saber la respuesta.
        for (const o of e.opciones) assert.ok(!["s", "a", "b"].includes(porNombre.get(o.texto).poder), `${e.enunciado}: ${o.texto}`);
      } else if (["fuerza", "resistencia", "coste"].includes(e.plantilla)) {
        const numeros = e.opciones.map((o) => Number(o.texto));
        assert.deepEqual(numeros, [numeros[0], numeros[0] + 1, numeros[0] + 2, numeros[0] + 3], e.enunciado);
      }
    }
  }
});

test("ningun tipo de enigma sale mas de dos veces en un quiz", () => {
  for (const quiz of quizzes) {
    const veces = {};
    for (const e of quiz) veces[e.plantilla] = (veces[e.plantilla] || 0) + 1;
    assert.ok(Object.values(veces).every((n) => n <= 2), JSON.stringify(veces));
  }
});

test("las respuestas de habilidad no se reparten casi todas en Flying", () => {
  const correctas = quizzes.flatMap((q) => q.filter((e) => e.plantilla === "habilidad")).map((e) => e.opciones.find((o) => o.correcta).texto);
  const flying = correctas.filter((t) => t === "Flying").length / correctas.length;
  assert.ok(flying < 0.3, `Flying es la respuesta en el ${Math.round(flying * 100)}%`);
});

test("el nombre de la carta nunca delata la habilidad", () => {
  for (const quiz of quizzes) {
    for (const e of quiz) {
      if (e.plantilla === "habilidad") {
        assert.ok(!HABILIDADES.some((h) => nombreDelata(e.carta.nombre, h) && porNombre.get(e.carta.nombre).habilidades.includes(h)), e.enunciado);
      }
      if (e.plantilla === "cual_habilidad") {
        const habilidad = /regenerarse/.test(e.enunciado) ? "Regeneration" : /tiene (.+)\?$/.exec(e.enunciado)[1];
        assert.ok(e.opciones.every((o) => !nombreDelata(o.texto, habilidad)), e.enunciado);
      }
    }
  }
});

test("la misma semilla da el mismo quiz y otra semilla, otro", () => {
  assert.deepEqual(generarQuiz("semilla-fija"), generarQuiz("semilla-fija"));
  assert.notDeepEqual(generarQuiz("semilla-fija"), generarQuiz("otra-semilla"));
});

test("los legendarios no preguntan numeros: cita, ilustracion o artista", () => {
  for (const quiz of quizzes) {
    for (const e of quiz.filter((x) => x.nivel === 5)) assert.ok(["cita", "ilustracion", "artista"].includes(e.plantilla), e.plantilla);
  }
  const vistas = new Set(quizzes.flat().filter((e) => e.nivel === 5).map((e) => e.plantilla));
  assert.deepEqual([...vistas].sort(), ["artista", "cita", "ilustracion"]);
});

test("cita y texto no delatan la carta y las opciones de la cita son de la coleccion que dice el enunciado", () => {
  for (const e of quizzes.flat().filter((x) => x.plantilla === "cita" || x.plantilla === "texto")) {
    const correcta = porNombre.get(e.opciones.find((o) => o.correcta).texto);
    assert.ok(!textoDelata(e.cita, correcta.nombre), `${correcta.nombre}: ${e.cita}`);
    for (const o of e.opciones) assert.ok(!["s", "a", "b"].includes(porNombre.get(o.texto).poder), `${e.enunciado}: ${o.texto}`);
    if (e.plantilla === "cita") {
      const edicion = /de (.+) lleva esta cita/.exec(e.enunciado)[1];
      for (const o of e.opciones) assert.equal(EDICIONES[porNombre.get(o.texto).coleccion], edicion, `${e.enunciado}: ${o.texto}`);
    }
  }
});

test("la ilustracion del legendario va sin nombre ni artista, y la pregunta del artista no lo ensena", () => {
  for (const e of quizzes.flat()) {
    if (e.plantilla === "ilustracion") {
      assert.equal(e.carta.nombre, null);
      assert.equal(e.carta.artista, null);
      assert.match(e.carta.arte, /^https:\/\/cards\.scryfall\.io\/art_crop\//);
    }
    if (e.plantilla === "artista") {
      assert.equal(e.carta.artista, null);
      assert.equal(e.carta.arte, null);
    }
  }
});

test("los enigmas sobre una carta llevan su ilustracion y su artista", () => {
  const conCarta = quizzes.flat().filter((e) => e.carta && !["ilustracion", "artista"].includes(e.plantilla));
  assert.ok(conCarta.length > 0);
  for (const e of conCarta) {
    assert.match(e.carta.arte, /^https:\/\/cards\.scryfall\.io\/art_crop\//);
    assert.ok(e.carta.artista);
  }
});

test("coste de mana total", () => {
  assert.equal(valorDeMana("{3}{W}{W}"), 5);
  assert.equal(valorDeMana("{0}"), 0);
  assert.equal(valorDeMana("{X}{R}"), 1);
  assert.equal(valorDeMana("{G}{G}{G}{G}{2}"), 6);
});

test("deteccion de habilidades en el texto de las cartas", () => {
  assert.deepEqual(habilidadesDe("Flying\nVigilance (Attacking doesn't cause this creature to tap.)"), ["Flying"]);
  assert.deepEqual(habilidadesDe("First strike; banding (Any creatures with banding...)"), ["First strike", "Banding"]);
  assert.deepEqual(habilidadesDe("{B}: Regenerate this creature."), ["Regeneration"]);
  assert.deepEqual(habilidadesDe("Swampwalk (This creature can't be blocked as long as defending player controls a Swamp.)"), ["Swampwalk"]);
  // Dar una habilidad a otras criaturas no es tenerla.
  assert.deepEqual(habilidadesDe('Other Zombie creatures have swampwalk.\nOther Zombies have "{B}: Regenerate this permanent."'), []);
  assert.deepEqual(habilidadesDe("{G}{G}{G}{G}, {T}: Regenerate target creature."), []);
  assert.deepEqual(habilidadesDe("Target creature gains flying until end of turn."), []);
  assert.deepEqual(HABILIDADES_DEL_SCRIPT, HABILIDADES);
});

test("datos de cartas conocidas", () => {
  const serra = porNombre.get("Serra Angel");
  assert.deepEqual([serra.coste, serra.fuerza, serra.resistencia, serra.habilidades], ["{3}{W}{W}", 4, 4, ["Flying"]]);
  assert.deepEqual(porNombre.get("Pikemen").habilidades, ["First strike", "Banding"]);
  assert.deepEqual(porNombre.get("Drudge Skeletons").habilidades, ["Regeneration"]);
  assert.equal(porNombre.get("Black Lotus").coste, "{0}");
  assert.ok(!porNombre.has("Mountain"), "sin tierras");
});

test("oscuridad: Black Lotus es de lo mas conocido y una rara de The Dark que nadie juega, de lo mas oscuro", () => {
  const de = (nombre) => oscuridad(porNombre.get(nombre));
  assert.equal(de("Black Lotus"), 1.5);
  assert.ok(de("Serra Angel") < de("Grizzly Bears"));
  assert.ok(de("Grizzly Bears") < de("Wormwood Treefolk"));
  assert.ok(de("Wormwood Treefolk") >= 14);
  assert.ok(CARTAS.every((c) => ["s", "a", "b", "c", "d", "f"].includes(c.poder) && ["common", "uncommon", "rare"].includes(c.rareza)));
});

test("lectura de los niveles de poder de s30", () => {
  const niveles = leerNiveles('s = [\n  "Black Lotus",\n  "Time Walk",\n]\n\nf = [\n  "Camel",\n]\n');
  assert.equal(niveles.get("Black Lotus"), "s");
  assert.equal(niveles.get("Camel"), "f");
  assert.equal(niveles.get("Serra Angel"), undefined);
});

test("sin respuestas discutibles: ni fuerzas que cambian solas ni habilidades que la carta solo menciona", () => {
  const variables = CARTAS.filter((c) => c.pt_variable).map((c) => c.nombre);
  assert.ok(variables.includes("Kird Ape") && variables.includes("Sedge Troll"));
  assert.deepEqual(porNombre.get("Zombie Master").menciona, ["Regeneration", "Swampwalk"]);
  assert.deepEqual(porNombre.get("Goblin Balloon Brigade").menciona, ["Flying"]);

  for (const quiz of quizzes) {
    for (const e of quiz) {
      if (["fuerza", "resistencia"].includes(e.plantilla)) {
        assert.ok(!porNombre.get(e.carta.nombre).pt_variable, e.enunciado);
      }
      if (["cual_fuerza", "cual_resistencia"].includes(e.plantilla)) {
        for (const o of e.opciones) assert.ok(!porNombre.get(o.texto).pt_variable, `${e.enunciado}: ${o.texto}`);
      }
      if (e.plantilla === "habilidad") {
        const menciona = porNombre.get(e.carta.nombre).menciona || [];
        for (const o of e.opciones) assert.ok(!menciona.includes(o.texto), `${e.enunciado}: ${o.texto}`);
      }
      if (e.plantilla === "cual_habilidad") {
        const habilidad = /regenerarse/.test(e.enunciado) ? "Regeneration" : /tiene (.+)\?$/.exec(e.enunciado)[1];
        for (const o of e.opciones) assert.ok(!(porNombre.get(o.texto).menciona || []).includes(habilidad), `${e.enunciado}: ${o.texto}`);
      }
    }
  }
});

test("deteccion de fuerzas variables y de habilidades mencionadas", () => {
  assert.equal(fuerzaVariable("This creature gets +1/+2 as long as you control a Forest."), true);
  assert.equal(fuerzaVariable("Whenever this creature attacks, it gets +1/-2 until end of turn."), true);
  // Pagar por subir la fuerza no la hace variable: la carta es lo que pone.
  assert.equal(fuerzaVariable("{R}: This creature gets +1/+0 until end of turn."), false);
  assert.deepEqual(mencionesDe("{R}: This creature gains flying until end of turn.", []), ["Flying"]);
  assert.deepEqual(mencionesDe("Flying\n{B}: Regenerate this creature.", ["Flying", "Regeneration"]), []);
});
