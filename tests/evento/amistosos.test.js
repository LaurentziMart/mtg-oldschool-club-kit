// Mesas amistosas: con quien juega el que se queda sin rival.
//
// Del 18-12-2026: hay gente que se apunta a mediodia y no juega las primeras
// rondas. Su rival ganaba 2-0 y se quedaba sentado mirando toda la ronda.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const MODULO = readFileSync(new URL("../../functions/_lib/evento/amistosos.js", import.meta.url), "utf8");
const ENDPOINT = readFileSync(new URL("../../functions/api/evento/admin/rondas/[id]/ausente.js", import.meta.url), "utf8");
const MIGRACION = readFileSync(new URL("../../migrations/010_amistosos.sql", import.meta.url), "utf8");
const PANEL = readFileSync(new URL("../../public/admin/evento/index.html", import.meta.url), "utf8");
const JUGADOR = readFileSync(new URL("../../public/evento/index.html", import.meta.url), "utf8");
const VISTA = readFileSync(new URL("../../functions/_lib/evento/vista-jugador.js", import.meta.url), "utf8");
const PAQUETE = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));

// ---------------------------------------------------------------------
//  Base de datos falsa: guarda las filas y responde a las consultas que
//  usa el modulo, para poder probar el emparejado de verdad.
// ---------------------------------------------------------------------

function baseFalsa({ amistosos = [], byes = [], nombres = {} } = {}) {
  const filas = amistosos.map((a) => ({ ...a }));
  const db = {
    filas,
    prepare(sql) {
      const texto = sql.replace(/\s+/g, " ");
      let args = [];
      const api = {
        bind(...a) { args = a; return api; },
        async first() {
          if (texto.includes("FROM evt_amistosos a") && texto.includes("a.jugador_a_id = ? OR a.jugador_b_id = ?")) {
            const [ronda, p] = args;
            const f = filas.find((x) => x.ronda_id === ronda && (x.jugador_a_id === p || x.jugador_b_id === p));
            return f ? conNombres(f, nombres) : null;
          }
          if (texto.includes("SELECT id, jugador_a_id, jugador_b_id FROM evt_amistosos")) {
            const [ronda, p] = args;
            const f = filas.find((x) => x.ronda_id === ronda && (x.jugador_a_id === p || x.jugador_b_id === p));
            return f ? { id: f.id, jugador_a_id: f.jugador_a_id, jugador_b_id: f.jugador_b_id } : null;
          }
          if (texto.includes("a.jugador_b_id IS NULL") && texto.includes("ORDER BY a.creado_en")) {
            const f = filas.filter((x) => x.ronda_id === args[0] && !x.jugador_b_id).sort((a, b) => a.creado_en - b.creado_en)[0];
            return f ? { id: f.id, jugador_a_id: f.jugador_a_id, nombre: nombres[f.jugador_a_id], alias: null } : null;
          }
          if (texto.includes("e.es_bye = 1")) {
            const [ronda, p] = args;
            const b = byes.find((x) => x.ronda_id === ronda && x.jugador_id !== p &&
              !filas.some((f) => f.ronda_id === ronda && (f.jugador_a_id === x.jugador_id || f.jugador_b_id === x.jugador_id)));
            return b ? { id: b.jugador_id, nombre: nombres[b.jugador_id], alias: null } : null;
          }
          if (texto.includes("MAX(mesa)")) {
            const m = filas.filter((x) => x.ronda_id === args[0] && x.mesa).map((x) => x.mesa);
            return { m: m.length ? Math.max(...m) : null };
          }
          throw new Error("consulta no prevista: " + texto);
        },
        async run() {
          if (texto.startsWith("INSERT INTO evt_amistosos")) {
            const [id, ronda_id, mesa, jugador_a_id, jugador_b_id, motivo] =
              texto.includes("VALUES (?, ?, NULL, ?, NULL, ?)")
                ? [args[0], args[1], null, args[2], null, args[3]]
                : args;
            filas.push({ id, ronda_id, mesa, jugador_a_id, jugador_b_id, motivo, creado_en: filas.length });
            return { meta: { changes: 1 } };
          }
          if (texto.startsWith("UPDATE evt_amistosos SET jugador_b_id = ?, mesa = ?")) {
            const [b, mesa, id] = args;
            const f = filas.find((x) => x.id === id && !x.jugador_b_id);
            if (f) { f.jugador_b_id = b; f.mesa = mesa; }
            return { meta: { changes: f ? 1 : 0 } };
          }
          if (texto.startsWith("UPDATE evt_amistosos SET jugador_a_id")) {
            const f = filas.find((x) => x.id === args[1]);
            if (f) { f.jugador_a_id = args[0]; f.jugador_b_id = null; f.mesa = null; }
            return { meta: { changes: 1 } };
          }
          if (texto.startsWith("UPDATE evt_amistosos SET jugador_b_id = NULL")) {
            const f = filas.find((x) => x.id === args[0]);
            if (f) { f.jugador_b_id = null; f.mesa = null; }
            return { meta: { changes: 1 } };
          }
          if (texto.startsWith("DELETE FROM evt_amistosos")) {
            const i = filas.findIndex((x) => x.id === args[0]);
            if (i >= 0) filas.splice(i, 1);
            return { meta: { changes: 1 } };
          }
          throw new Error("sentencia no prevista: " + texto);
        },
        async all() { return { results: [] }; },
      };
      return api;
    },
  };
  return db;
}

function conNombres(f, nombres) {
  return { ...f, nombre_a: nombres[f.jugador_a_id], alias_a: null, nombre_b: nombres[f.jugador_b_id], alias_b: null };
}

const { sentarEnAmistoso, levantarDeAmistoso } = await import("../../functions/_lib/evento/amistosos.js");

test("el primero que se queda sin rival espera", async () => {
  const db = baseFalsa({ nombres: { ana: "Ana" } });
  const r = await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "ana", motivo: "su rival no juega" });
  assert.equal(r.estado, "esperando");
  assert.equal(r.mesa, null);
  assert.equal(db.filas.length, 1);
  assert.equal(db.filas[0].jugador_b_id, null);
});

test("el segundo se sienta con el primero y les sale mesa", async () => {
  const db = baseFalsa({ nombres: { ana: "Ana", luis: "Luis" } });
  await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "ana" });
  const r = await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "luis" });
  assert.equal(r.estado, "emparejado");
  assert.equal(r.con, "Ana");
  assert.equal(r.mesa, 1, "la primera mesa amistosa es la A1");
  assert.equal(db.filas.length, 1);
  assert.equal(db.filas[0].jugador_b_id, "luis");
});

test("si la ronda tiene bye, el del bye es el primer candidato", async () => {
  // Es justo el otro que no tiene con quien jugar.
  const db = baseFalsa({ byes: [{ ronda_id: "r1", jugador_id: "zoe" }], nombres: { ana: "Ana", zoe: "Zoe" } });
  const r = await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "ana" });
  assert.equal(r.estado, "emparejado");
  assert.equal(r.con, "Zoe");
  assert.equal(r.mesa, 1);
});

test("el del bye no se sienta consigo mismo ni dos veces", async () => {
  const db = baseFalsa({ byes: [{ ronda_id: "r1", jugador_id: "zoe" }], nombres: { zoe: "Zoe", ana: "Ana", luis: "Luis" } });
  const suyo = await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "zoe" });
  assert.equal(suyo.estado, "esperando", "el del bye no puede emparejarse consigo mismo");
  const r = await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "ana" });
  assert.equal(r.estado, "emparejado");
  assert.equal(r.con, "Zoe");
  // Y un tercero no se cuela en esa mesa: espera.
  const tercero = await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "luis" });
  assert.equal(tercero.estado, "esperando");
});

test("tres sueltos: dos juegan y el tercero espera al cuarto", async () => {
  const db = baseFalsa({ nombres: { a: "A", b: "B", c: "C", d: "D" } });
  for (const p of ["a", "b", "c"]) await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: p });
  const cuarto = await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "d" });
  assert.equal(cuarto.estado, "emparejado");
  assert.equal(cuarto.con, "C");
  assert.equal(cuarto.mesa, 2, "la segunda mesa amistosa es la A2");
  assert.equal(db.filas.length, 2);
  assert.ok(db.filas.every((f) => f.jugador_b_id), "no queda nadie suelto");
});

test("a quien ya esta sentado no se le mueve", async () => {
  const db = baseFalsa({ nombres: { ana: "Ana", luis: "Luis" } });
  await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "ana" });
  await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "luis" });
  const otra = await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "ana" });
  assert.equal(otra.estado, "ya_estaba");
  assert.equal(otra.con, "Luis");
  assert.equal(db.filas.length, 1);
});

test("si uno se levanta, el otro se queda esperando en vez de quedarse colgado", async () => {
  const db = baseFalsa({ nombres: { ana: "Ana", luis: "Luis" } });
  await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "ana" });
  await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "luis" });
  assert.equal(await levantarDeAmistoso({ DB: db }, "r1", "ana"), true);
  assert.equal(db.filas.length, 1);
  assert.equal(db.filas[0].jugador_a_id, "luis");
  assert.equal(db.filas[0].jugador_b_id, null);
  assert.equal(db.filas[0].mesa, null);
});

test("cada ronda tiene sus amistosos", async () => {
  const db = baseFalsa({ nombres: { ana: "Ana", luis: "Luis" } });
  await sentarEnAmistoso({ DB: db }, { rondaId: "r1", participanteId: "ana" });
  const otra = await sentarEnAmistoso({ DB: db }, { rondaId: "r2", participanteId: "luis" });
  assert.equal(otra.estado, "esperando", "no se junta con el de otra ronda");
  assert.equal(db.filas.length, 2);
});

// ---------------------------------------------------------------------
//  El endpoint y las pantallas
// ---------------------------------------------------------------------

test("el ausente pierde 0-2 y el rival gana", () => {
  assert.match(ENDPOINT, /const juegosA = soyA \? 0 : 2;/);
  assert.match(ENDPOINT, /const juegosB = soyA \? 2 : 0;/);
  assert.match(ENDPOINT, /'organizador', 'confirmado', 1, \?\)/);
  assert.match(ENDPOINT, /no puede jugar esta ronda/);
  // Y la clasificacion deja de valer.
  assert.match(ENDPOINT, /olvidarClasificacion/);
});

test("el endpoint no pisa una mesa ya resuelta ni una ronda cerrada", () => {
  assert.match(ENDPOINT, /ESTADOS_RONDA = \["publicada", "en_curso", "pausada", "esperando_resultados"\]/);
  assert.match(ENDPOINT, /vigente\.estado === "confirmado"/);
  assert.match(ENDPOINT, /codigo: "ya_confirmado"/);
  // Un bye no es una partida que se pueda dar por perdida.
  assert.match(ENDPOINT, /mesa\.es_bye/);
});

test("al marcar al ausente, su rival pasa a un amistoso", () => {
  assert.match(ENDPOINT, /sentarEnAmistoso\(env, \{/);
  assert.match(ENDPOINT, /participanteId: rivalId/);
});

test("la mesa de control tiene el boton y la lista", () => {
  assert.match(PANEL, /data-falta="/);
  assert.match(PANEL, /no puede jugar esta ronda: pierde 0-2/);
  assert.match(PANEL, /rondas\/" \+ encodeURIComponent\(ronda\.id\) \+ "\/ausente/);
  assert.match(PANEL, /id="card-amistosos"/);
  assert.match(PANEL, /function pintarAmistosos/);
  assert.match(PANEL, /No cuenta para la clasificación/);
});

test("el movil del jugador ensena su mesa amistosa", () => {
  assert.match(JUGADOR, /d\.amistoso && d\.amistoso\.rival/);
  assert.match(JUGADOR, /partida amistosa con/);
  assert.match(JUGADOR, /No cuenta para la clasificación/);
  // Y se le manda en los tres casos: con mesa, con bye y sin mesa.
  assert.equal((VISTA.match(/amistosoDeJugador\(env, ronda\.id, participante\.id\)/g) || []).length, 3);
});

test("la tabla es nueva y no toca nada de lo que ya habia", () => {
  assert.match(MIGRACION, /CREATE TABLE IF NOT EXISTS evt_amistosos/);
  assert.match(MIGRACION, /CREATE UNIQUE INDEX IF NOT EXISTS idx_evt_amistoso_a/);
  assert.ok(!/ALTER TABLE|DROP /i.test(MIGRACION), "una migracion aditiva no altera ni borra nada");
  // Y se aplica con los mismos comandos de siempre.
  assert.match(PAQUETE.scripts["evt:db:local"], /010_amistosos\.sql/);
  assert.match(PAQUETE.scripts["evt:db:remote"], /010_amistosos\.sql/);
});
