// Compara las cartas del quiz (functions/_lib/quiz/cartas.js) con los datos
// actuales de Scryfall: coste, fuerza, resistencia y habilidades. Sirve para
// descartar que un enigma pregunte por un dato equivocado.
//
// Consulta la API publica de Scryfall en bloques de 75 cartas, con pausa entre
// peticiones como piden sus normas.
//
// Uso:  node scripts/verificar-cartas-quiz.mjs

import { CARTAS } from "../functions/_lib/quiz/cartas.js";
import { habilidadesDe, fuerzaVariable, mencionesDe } from "./generar-cartas-quiz.mjs";

const BLOQUE = 75;
const entero = (v) => (typeof v === "string" && /^[0-9]+$/.test(v) ? Number(v) : null);
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function pedirBloque(cartas) {
  const r = await fetch("https://api.scryfall.com/cards/collection", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": "OraculoDelNorte-quiz/1.0" },
    body: JSON.stringify({ identifiers: cartas.map((c) => ({ name: c.nombre, set: c.coleccion })) }),
  });
  if (!r.ok) throw new Error(`Scryfall respondio ${r.status}`);
  return r.json();
}

async function main() {
  const diferencias = [];
  const noEncontradas = [];
  let revisadas = 0;

  for (let i = 0; i < CARTAS.length; i += BLOQUE) {
    const bloque = CARTAS.slice(i, i + BLOQUE);
    const respuesta = await pedirBloque(bloque);
    for (const nf of respuesta.not_found || []) noEncontradas.push(`${nf.name} (${nf.set})`);
    const porNombre = new Map((respuesta.data || []).map((c) => [c.name, c]));

    for (const nuestra of bloque) {
      const suya = porNombre.get(nuestra.nombre);
      if (!suya) continue;
      revisadas++;
      const criatura = /Creature/.test(suya.type_line);
      const habilidades = criatura ? habilidadesDe(suya.oracle_text) : [];
      const esperado = {
        coste: suya.mana_cost || "",
        fuerza: criatura ? entero(suya.power) : null,
        resistencia: criatura ? entero(suya.toughness) : null,
        habilidades,
        pt_variable: criatura && fuerzaVariable(suya.oracle_text) ? true : undefined,
        menciona: criatura && mencionesDe(suya.oracle_text, habilidades).length ? mencionesDe(suya.oracle_text, habilidades) : undefined,
      };
      for (const campo of Object.keys(esperado)) {
        if (JSON.stringify(nuestra[campo]) !== JSON.stringify(esperado[campo])) {
          diferencias.push(`${nuestra.nombre}: ${campo} nuestro ${JSON.stringify(nuestra[campo])}, Scryfall ${JSON.stringify(esperado[campo])}`);
        }
      }
    }
    await espera(150);
  }

  console.log(`${revisadas} de ${CARTAS.length} cartas comparadas con Scryfall`);
  if (noEncontradas.length) console.log(`No encontradas: ${noEncontradas.join(", ")}`);
  if (diferencias.length) {
    console.log(`\n${diferencias.length} diferencias:`);
    for (const d of diferencias) console.log(`  - ${d}`);
    process.exit(1);
  }
  console.log("Sin diferencias: coste, fuerza, resistencia, habilidades y cartas discutibles coinciden.");
}

main().catch((e) => {
  console.error("Error:", e.message);
  process.exit(1);
});
