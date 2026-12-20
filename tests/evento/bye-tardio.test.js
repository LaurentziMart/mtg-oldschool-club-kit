// Pruebas del bye para el jugador que llega tarde
// (functions/api/evento/admin/rondas/[id]/bye.js y su boton en Inscritos).
//
// El emparejador solo reparte byes al generar la ronda. Cuando alguien aparece
// con la ronda ya emparejada, la unica salida era volver a emparejar, que
// rompe las mesas que ya estan jugandose; de ahi este camino.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSessionCookie } from "../../functions/_lib/auth.js";
import { onRequestPost } from "../../functions/api/evento/admin/rondas/[id]/bye.js";

const PANEL_JS = readFileSync(new URL("../../public/admin/evento/inscripcion.js", import.meta.url), "utf8");
const PANEL_HTML = readFileSync(new URL("../../public/admin/evento/index.html", import.meta.url), "utf8");

const SECRETO = "secreto-solo-de-pruebas";
const RONDA = "ronda-1";
const EVENTO = "ev-1";
const TORNEO = "torneo-1";

// ---------------------------------------------------------------------
//  D1 fingido: responde por el texto de cada consulta y apunta lo escrito
// ---------------------------------------------------------------------

function baseDeDatos(estado) {
  const escrituras = [];
  const db = {
    escrituras,
    prepare(sql) {
      return {
        sql,
        valores: [],
        bind(...valores) { this.valores = valores; return this; },
        first: async () => {
          if (/FROM evt_rondas r JOIN evt_torneos/.test(sql)) return estado.ronda;
          if (/FROM evt_participantes WHERE id/.test(sql)) return estado.jugador;
          if (/FROM evt_emparejamientos\s*\n?\s*WHERE ronda_id/.test(sql)) return estado.mesaPrevia || null;
          return null;
        },
        run: async () => ({}),
        all: async () => ({ results: [] }),
      };
    },
    async batch(sentencias) {
      sentencias.forEach((s) => escrituras.push({ sql: s.sql.replace(/\s+/g, " ").trim(), valores: s.valores }));
      return sentencias.map(() => ({}));
    },
  };
  return db;
}

async function llamar(estado, cuerpo, opciones = {}) {
  const env = { DB: baseDeDatos(estado), SESSION_SECRET: SECRETO };
  const cabeceras = { "Content-Type": "application/json" };
  if (opciones.sinSesion !== true) {
    const cookie = await createSessionCookie("admin", env);
    cabeceras.Cookie = String(cookie).split(";")[0];
  }
  const request = new Request("https://ejemplo.test/api/evento/admin/rondas/" + RONDA + "/bye", {
    method: "POST",
    headers: cabeceras,
    body: JSON.stringify(cuerpo),
  });
  const respuesta = await onRequestPost({ request, params: { id: RONDA }, env });
  let datos = {};
  try { datos = await respuesta.json(); } catch { datos = {}; }
  return { status: respuesta.status || 200, datos, escrituras: env.DB.escrituras };
}

const rondaEn = (estadoRonda, fase = "suizo") => ({
  id: RONDA, numero: 1, fase, estado: estadoRonda, torneo_id: TORNEO, evento_id: EVENTO,
});
const JUGADOR = { id: "p-nuria", nombre: "Nuria", alias: null, estado: "activo" };

// ---------------------------------------------------------------------
//  Lo que tiene que hacer
// ---------------------------------------------------------------------

test("ronda en propuesta: crea la mesa de bye y deja el resultado para el publicar", async () => {
  const r = await llamar({ ronda: rondaEn("propuesta"), jugador: JUGADOR }, { participante_id: "p-nuria" });
  assert.equal(r.status, 200);
  assert.equal(r.datos.ok, true);
  assert.equal(r.datos.jugador, "Nuria");
  assert.equal(r.datos.puntuado, false, "al publicar le pondra los 3 puntos el camino de siempre");

  assert.equal(r.escrituras.length, 1, "solo la mesa; el resultado lo pone publicar");
  const mesa = r.escrituras[0];
  assert.match(mesa.sql, /INSERT INTO evt_emparejamientos/);
  assert.match(mesa.sql, /NULL, \?, NULL, 1, 0, NULL, 0/, "sin mesa, sin rival y marcado como bye");
  assert.deepEqual(mesa.valores.slice(1), [RONDA, "p-nuria"]);
});

test("ronda ya publicada: crea tambien el 2-0 confirmado", async () => {
  for (const estadoRonda of ["publicada", "en_curso", "pausada", "esperando_resultados"]) {
    const r = await llamar({ ronda: rondaEn(estadoRonda), jugador: JUGADOR }, { participante_id: "p-nuria" });
    assert.equal(r.status, 200, estadoRonda);
    assert.equal(r.datos.puntuado, true, estadoRonda);
    assert.equal(r.escrituras.length, 2, estadoRonda);
    const resultado = r.escrituras[1];
    assert.match(resultado.sql, /INSERT INTO evt_resultados/);
    assert.match(resultado.sql, /1, 2, 0, 0, 'bye', 'confirmado', 1/, "2-0 por bye, igual que el automatico");
    // El resultado cuelga de la mesa recien creada.
    assert.equal(resultado.valores[1], r.escrituras[0].valores[0]);
  }
});

test("el bye vale lo mismo que el que reparte el emparejador", () => {
  // Si cambia el automatico y no este, las clasificaciones dejarian de cuadrar.
  const publicar = readFileSync(new URL("../../functions/api/evento/admin/rondas/[id]/publicar.js", import.meta.url), "utf8");
  const nuestro = readFileSync(new URL("../../functions/api/evento/admin/rondas/[id]/bye.js", import.meta.url), "utf8");
  const marca = /VALUES \(\?, \?, 1, 2, 0, 0, 'bye', 'confirmado', 1\)/;
  assert.match(publicar, marca, "el bye automatico ya no es 2-0 confirmado");
  assert.match(nuestro, marca, "el bye a mano tiene que escribir lo mismo");
});

// ---------------------------------------------------------------------
//  Lo que tiene que rechazar
// ---------------------------------------------------------------------

test("sin sesion de la mesa de control no se puede", async () => {
  const r = await llamar({ ronda: rondaEn("propuesta"), jugador: JUGADOR }, { participante_id: "p-nuria" }, { sinSesion: true });
  assert.equal(r.status, 401);
  assert.equal(r.escrituras.length, 0);
});

test("una ronda cerrada ya no admite byes", async () => {
  for (const estadoRonda of ["cerrada", "anulada"]) {
    const r = await llamar({ ronda: rondaEn(estadoRonda), jugador: JUGADOR }, { participante_id: "p-nuria" });
    assert.equal(r.status, 409, estadoRonda);
    assert.match(r.datos.error, /ya no admite byes/);
    assert.equal(r.escrituras.length, 0);
  }
});

test("en el corte no se dan byes a mano", async () => {
  for (const fase of ["cuartos", "semifinales", "final"]) {
    const r = await llamar({ ronda: rondaEn("publicada", fase), jugador: JUGADOR }, { participante_id: "p-nuria" });
    assert.equal(r.status, 409, fase);
    assert.match(r.datos.error, /corte/);
    assert.equal(r.escrituras.length, 0);
  }
});

test("quien ya tiene mesa en esa ronda no recibe bye", async () => {
  const r = await llamar(
    { ronda: rondaEn("publicada"), jugador: JUGADOR, mesaPrevia: { id: "m-7", mesa: 7, es_bye: 0 } },
    { participante_id: "p-nuria" }
  );
  assert.equal(r.status, 409);
  assert.match(r.datos.error, /ya juega en la mesa 7/);
  assert.equal(r.escrituras.length, 0);
});

test("ni quien ya tiene bye: no se duplica", async () => {
  const r = await llamar(
    { ronda: rondaEn("publicada"), jugador: JUGADOR, mesaPrevia: { id: "m-9", mesa: null, es_bye: 1 } },
    { participante_id: "p-nuria" }
  );
  assert.equal(r.status, 409);
  assert.match(r.datos.error, /ya tiene bye/);
  assert.equal(r.escrituras.length, 0);
});

test("un jugador retirado no puntua sin reactivarlo", async () => {
  const r = await llamar(
    { ronda: rondaEn("propuesta"), jugador: { ...JUGADOR, estado: "retirado" } },
    { participante_id: "p-nuria" }
  );
  assert.equal(r.status, 409);
  assert.match(r.datos.error, /retirado/);
  assert.equal(r.escrituras.length, 0);
});

test("un jugador de otro evento no existe aqui", async () => {
  const r = await llamar({ ronda: rondaEn("propuesta"), jugador: null }, { participante_id: "p-de-otro" });
  assert.equal(r.status, 404);
  assert.match(r.datos.error, /no es de este evento/);
});

test("sin ronda, 404; sin jugador en el cuerpo, 400", async () => {
  const sinRonda = await llamar({ ronda: null, jugador: JUGADOR }, { participante_id: "p-nuria" });
  assert.equal(sinRonda.status, 404);
  const sinJugador = await llamar({ ronda: rondaEn("propuesta"), jugador: JUGADOR }, {});
  assert.equal(sinJugador.status, 400);
  const basura = await llamar({ ronda: rondaEn("propuesta"), jugador: JUGADOR }, { participante_id: "x".repeat(80) });
  assert.equal(basura.status, 400);
});

// ---------------------------------------------------------------------
//  El boton del panel
// ---------------------------------------------------------------------

test("el boton solo sale con la ronda viva, en suizo y para quien no tiene mesa", () => {
  assert.match(PANEL_JS, /function rondaParaBye/);
  assert.match(PANEL_JS, /r\.fase !== "suizo"/);
  assert.match(PANEL_JS, /ESTADOS_BYE = \["propuesta", "publicada", "en_curso", "pausada", "esperando_resultados"\]/);
  assert.match(PANEL_JS, /p\.estado === "activo" && !tieneMesa\(rondaViva, p\.id\)/);
  assert.match(PANEL_JS, /\/bye"/);
});

test("tieneMesa mira las dos sillas de cada mesa", () => {
  const trozo = PANEL_JS.slice(PANEL_JS.indexOf("function tieneMesa"));
  assert.match(trozo, /jugador_a && m\.jugador_a\.id === participanteId/);
  assert.match(trozo, /jugador_b && m\.jugador_b\.id === participanteId/);
});

test("el panel avisa de que una ronda generada sigue sin publicar", () => {
  // Generarla no la hace visible: el 18-12-2026 el Mundial se quedo horas con
  // la ronda 1 en propuesta y nada en la pantalla lo decia.
  const trozo = PANEL_HTML.slice(PANEL_HTML.indexOf("var pista = \"\";"));
  assert.match(trozo, /ultima\.estado === "propuesta"/);
  assert.match(trozo, /SIN PUBLICAR/);
  assert.match(trozo, /no la ven en su móvil ni pueden apuntar resultados/);
  // Y la pista va antes que las demas: es la que corre prisa.
  assert.ok(
    trozo.indexOf('ultima.estado === "propuesta"') < trozo.indexOf("Suizo terminado"),
    "la pista de publicar tiene que ir la primera"
  );
});

test("una mesa sin resultado invita a apuntarlo, no a corregirlo", () => {
  // "Corregir resultado" en una mesa vacia no se lee como el sitio donde la
  // mesa de control apunta el marcador, y es justo lo que hay que hacer
  // cuando los jugadores no lo mandan desde su movil.
  assert.match(PANEL_HTML, /m\.resultado \? "Corregir resultado" : "Apuntar resultado"/);
  assert.match(PANEL_HTML, /m\.resultado \? "ghost" : "primary"/, "sin resultado tiene que destacar");
  assert.ok(!/>Corregir resultado</.test(PANEL_HTML), "ya no debe estar fijo en el marcado");
});
