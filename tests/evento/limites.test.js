// Pruebas de lo que mantiene la web dentro del plan gratuito de Cloudflare
// (docs/LIMITES-Y-RENDIMIENTO.md): cada cuanto pregunta el movil y la
// clasificacion guardada unos segundos para las pantallas de los jugadores.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { intervaloRecomendado } from "../../functions/_lib/evento/vista-jugador.js";
import { clasificacionCacheada, olvidarClasificacion } from "../../functions/_lib/evento/torneo-db.js";

const enJuego = { ronda: { estado: "en_curso" } };

test("intervalo de sondeo: rapido solo para quien espera la confirmacion de su rival", () => {
  assert.equal(intervaloRecomendado({ ...enJuego, resultado: { estado: "esperando_rival" } }), 10);
  assert.equal(intervaloRecomendado({ ...enJuego, resultado: null, emparejamiento: { bye: false } }), 30);
  assert.equal(intervaloRecomendado({ ...enJuego, resultado: { estado: "confirmar" } }), 30);
  // Mesa cerrada: solo espera la ronda siguiente.
  assert.equal(intervaloRecomendado({ ...enJuego, resultado: { estado: "confirmado" } }), 60);
  assert.equal(intervaloRecomendado({ ...enJuego, emparejamiento: { bye: true } }), 60);
  assert.equal(intervaloRecomendado({ ronda: null }), 60);
});

// D1 falso que cuenta cuantas veces se lee la clasificacion.
function d1Contador() {
  const env = { lecturas: 0 };
  env.DB = {
    prepare(sql) {
      return {
        bind() { return this; },
        async all() {
          env.lecturas++;
          if (/FROM evt_participantes/.test(sql)) return { results: [{ id: "a", nombre: "Ana", estado: "activo" }, { id: "b", nombre: "Bea", estado: "activo" }] };
          return { results: [] };
        },
        async first() { return null; },
      };
    },
  };
  return env;
}

test("la clasificacion de los jugadores se calcula una vez y se reutiliza unos segundos", async () => {
  const env = d1Contador();
  const evento = { id: "ev", semilla: "s" };
  const torneo = { id: "t-cache-" + Date.now() };
  const a = await clasificacionCacheada(env, evento, torneo);
  const lecturas = env.lecturas;
  assert.ok(lecturas > 0 && a.length === 2);
  for (let i = 0; i < 20; i++) await clasificacionCacheada(env, evento, torneo);
  assert.equal(env.lecturas, lecturas, "veinte consultas seguidas no vuelven a leer la base");
  // Al confirmar un resultado se olvida y la siguiente se recalcula.
  await olvidarClasificacion(torneo.id);
  await clasificacionCacheada(env, evento, torneo);
  assert.equal(env.lecturas, lecturas * 2);
});

test("los estaticos no pasan por las Functions y las fuentes se guardan en el movil", () => {
  const rutas = JSON.parse(readFileSync(new URL("../../public/_routes.json", import.meta.url), "utf8"));
  assert.deepEqual(rutas.include.sort(), ["/", "/api/*", "/media-db/*", "/media/*"]);
  // Cada carpeta de functions/ tiene su ruta: si se anade otra, hay que anadirla en _routes.json.
  const carpetas = readdirSync(new URL("../../functions/", import.meta.url), { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
    .map((d) => "/" + d.name + "/*");
  for (const c of carpetas) assert.ok(rutas.include.includes(c), "falta " + c + " en public/_routes.json");
  const cabeceras = readFileSync(new URL("../../public/_headers", import.meta.url), "utf8");
  assert.match(cabeceras, /\/evento-assets\/fuentes\/\*\s+Cache-Control: public, max-age=\d+/);
});
