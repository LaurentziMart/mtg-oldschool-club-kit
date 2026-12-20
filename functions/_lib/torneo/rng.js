// Aleatoriedad determinista para el motor de torneo.
// Toda decision "al azar" (ronda 1, desempate de coste identico, asignacion de
// personaje) debe ser reproducible a partir de una semilla persistida, para
// poder auditar despues por que salio un emparejamiento concreto.

// FNV-1a de 32 bits. Estable entre ejecuciones, plataformas y runtimes.
export function hash32(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// Combina varias partes en un unico hash estable (el orden importa).
export function hashParts(...parts) {
  return hash32(parts.map((p) => String(p)).join("\u0000"));
}

// mulberry32: PRNG determinista a partir de una semilla de 32 bits.
export function createRng(seed) {
  let a = (typeof seed === "number" ? seed : hash32(seed)) >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Baraja determinista (Fisher-Yates) sin mutar la entrada.
export function shuffle(items, seed) {
  const rng = createRng(seed);
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

// Ruido entero pequeno y determinista para romper empates de coste identico.
// Se mantiene siempre por debajo de JITTER_RANGE, y el resto de costes del
// emparejamiento son multiplos de JITTER_RANGE, de modo que el ruido nunca
// puede alterar el orden de los criterios reales.
export const JITTER_RANGE = 1000;

export function jitter(seed, ...parts) {
  return hashParts(seed, ...parts) % JITTER_RANGE;
}
