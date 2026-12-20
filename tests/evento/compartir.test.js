// Pruebas de compartir en WhatsApp desde el movil
// (public/admin/evento/compartir.js): los textos que se mandan al grupo, las
// filas de la imagen y que la imagen se dibuja sin romperse.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Modulo de navegador: se carga con un document fingido y se usa lo que deja
// en window. Solo toca el DOM de verdad al abrir la hoja de compartir.
function contextoFalso() {
  const pintado = [];
  const ctx = {
    textos: pintado,
    canvas: null,
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    textAlign: "left",
    textBaseline: "alphabetic",
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
    // Ancho aproximado: basta para probar el recorte de los nombres largos.
    measureText: (t) => ({ width: String(t).length * 16 }),
    fillText: (t, x, y) => pintado.push({ texto: String(t), x, y }),
  };
  const documento = {
    ultimoCanvas: null,
    getElementById: () => null,
    addEventListener() {},
    head: { appendChild() {} },
    createElement(etiqueta) {
      if (etiqueta === "canvas") {
        const c = { width: 0, height: 0, getContext: () => ctx, toBlob() {} };
        documento.ultimoCanvas = c;
        return c;
      }
      return { className: "", style: {}, appendChild() {}, addEventListener() {}, remove() {} };
    },
  };
  return { ctx, documento };
}

function cargar() {
  const codigo = readFileSync(new URL("../../public/admin/evento/compartir.js", import.meta.url), "utf8");
  const { ctx, documento } = contextoFalso();
  const ventana = { MesaControl: { estado: { datos: null }, avisar() {} } };
  vm.runInNewContext(codigo, { window: ventana, globalThis: ventana, document: documento, navigator: {} });
  return { C: ventana.CompartirWA, ctx, documento, ventana };
}

// Lo que sale del vm lleva sus propios Array y Object: se copia para comparar.
function propio(valor) {
  return JSON.parse(JSON.stringify(valor));
}

const { C, ctx, documento } = cargar();

const jugador = (nombre, alias = null) => ({ id: nombre, nombre, alias });

const RONDA_SUIZA = {
  numero: 2,
  fase: "suizo",
  mesas: [
    { mesa: 1, es_bye: false, situacion: "confirmada", jugador_a: jugador("Ana"), jugador_b: jugador("Luis"), resultado: { estado: "confirmado", juegos_a: 2, juegos_b: 1 } },
    { mesa: 2, es_bye: false, situacion: "disputa", jugador_a: jugador("Bea"), jugador_b: jugador("Carlos"), resultado: { estado: "en_disputa", juegos_a: 2, juegos_b: 0 } },
    { mesa: 3, es_bye: false, situacion: "jugando", jugador_a: jugador("Eva", "La Bruja"), jugador_b: jugador("Jon"), resultado: null },
    { mesa: 4, es_bye: false, situacion: "anulada", jugador_a: jugador("Fantasma"), jugador_b: jugador("Nadie"), resultado: { estado: "anulado" } },
    { mesa: 5, es_bye: true, situacion: "bye", jugador_a: jugador("Dani"), jugador_b: null, resultado: null },
  ],
};

const RONDA_CORTE = {
  numero: 6,
  fase: "semifinales",
  plazas: 8,
  mesas: [
    { mesa: 1, es_bye: false, situacion: "jugando", semilla_a: 1, semilla_b: 4, jugador_a: jugador("Ana"), jugador_b: jugador("Luis"), resultado: null },
    { mesa: 2, es_bye: false, situacion: "jugando", semilla_a: 2, semilla_b: 3, jugador_a: jugador("Bea"), jugador_b: jugador("Jon"), resultado: null },
  ],
};

// ---------------------------------------------------------------------
//  Emparejamientos
// ---------------------------------------------------------------------
test("los emparejamientos del suizo salen como los manda el servidor", () => {
  const r = C.emparejamientos(RONDA_SUIZA);
  assert.equal(
    r.texto,
    [
      "Emparejamientos de la ronda 2",
      "Mesa 1: Ana - Luis",
      "Mesa 2: Bea - Carlos",
      "Mesa 3: La Bruja - Jon",
      "Bye: Dani",
    ].join("\n")
  );
  assert.equal(r.titulo, "Ronda 2");
  // La mesa anulada no se manda al grupo.
  assert.equal(r.filas.length, 4);
  assert.deepEqual(propio(r.filas[3]), { marca: "Bye", texto: "Dani descansa", derecha: "2-0" });
});

test("en el corte se dice la fase, el top y el puesto de cada uno", () => {
  const r = C.emparejamientos(RONDA_CORTE);
  assert.equal(r.texto, ["Semifinales del Top 8", "Mesa 1: Ana (1.º) - Luis (4.º)", "Mesa 2: Bea (2.º) - Jon (3.º)"].join("\n"));
  assert.equal(r.titulo, "Semifinales");
  assert.equal(r.subtitulo, "Top 8");
});

// ---------------------------------------------------------------------
//  Resultados
// ---------------------------------------------------------------------
test("los resultados distinguen lo confirmado, lo disputado y lo que falta", () => {
  const r = C.resultados(RONDA_SUIZA);
  assert.equal(
    r.texto,
    [
      "Resultados de ronda 2",
      "Mesa 1: Ana 2-1 Luis",
      "Mesa 2: Bea - Carlos (en disputa)",
      "Mesa 3: La Bruja - Jon (pendiente)",
      "Faltan resultados de 2 mesas.",
    ].join("\n")
  );
  assert.deepEqual(propio(r.filas.map((f) => f.derecha)), ["2-1", "en disputa", "pendiente"]);
});

test("con todo confirmado no se habla de mesas pendientes", () => {
  const ronda = {
    numero: 1,
    fase: "suizo",
    mesas: [{ mesa: 1, es_bye: false, situacion: "confirmada", jugador_a: jugador("Ana"), jugador_b: jugador("Luis"), resultado: { estado: "confirmado", juegos_a: 2, juegos_b: 0 } }],
  };
  assert.equal(C.resultados(ronda).texto, "Resultados de ronda 1\nMesa 1: Ana 2-0 Luis");
});

test("una sola mesa sin resultado se dice en singular", () => {
  const ronda = {
    numero: 3,
    fase: "suizo",
    mesas: [{ mesa: 1, es_bye: false, situacion: "jugando", jugador_a: jugador("Ana"), jugador_b: jugador("Luis"), resultado: null }],
  };
  assert.match(C.resultados(ronda).texto, /Falta el resultado de 1 mesa\.$/);
});

// ---------------------------------------------------------------------
//  Clasificaciones
// ---------------------------------------------------------------------
const DATOS = {
  evento: { id: "e1", nombre: "Clandestina Shandalar 2026", fecha: "2026-12-19" },
  ronda: RONDA_SUIZA,
  clasificacion: [
    { posicion: 1, nombre: "Ana Pi", alias: null, puntos: 6, victorias: 2, empates: 0, derrotas: 0, retirado: false },
    { posicion: 2, nombre: "Eva", alias: "La Bruja", puntos: 1, victorias: 0, empates: 1, derrotas: 1, retirado: false },
    { posicion: 3, nombre: "Jon", alias: null, puntos: 0, victorias: 0, empates: 0, derrotas: 2, retirado: true },
  ],
  clasificacion_final: [
    { posicion: 1, nombre: "Ana Pi", alias: null, fase: "campeon", puntos: 12, retirado: false },
    { posicion: 2, nombre: "Luis", alias: null, fase: "final", puntos: 9, retirado: false },
    { posicion: 3, nombre: "Eva", alias: "La Bruja", fase: "semifinales", puntos: 9, retirado: false },
    { posicion: 4, nombre: "Jon", alias: null, fase: null, puntos: 1, retirado: true },
  ],
};

test("la clasificacion lleva alias, puntos y el balance", () => {
  const r = C.clasificacion(DATOS);
  assert.equal(
    r.texto,
    [
      "Clasificación tras ronda 2",
      "1. Ana Pi · 6 pts (2-0-0)",
      "2. La Bruja · 1 pt (0-1-1)",
      "3. Jon · 0 pts (0-0-2) · baja",
    ].join("\n")
  );
  assert.equal(r.filas[0].derecha, "6 pts  ·  2-0-0");
});

test("la clasificacion final nombra al campeon y los puestos del cuadro", () => {
  const r = C.clasificacionFinal(DATOS);
  assert.equal(
    r.texto,
    [
      "Clasificación final de Clandestina Shandalar 2026",
      "1. Ana Pi · gana el torneo",
      "2. Luis · finalista",
      "3. La Bruja · semifinalista",
      "4. Jon · 1 pt · baja",
    ].join("\n")
  );
});

// ---------------------------------------------------------------------
//  La imagen
// ---------------------------------------------------------------------
test("la imagen se dibuja con el titulo, las filas y el pie", () => {
  const r = C.emparejamientos(RONDA_SUIZA);
  C.dibujar({ titulo: r.titulo, subtitulo: r.subtitulo, filas: r.filas, club: "Clandestina Shandalar 2026", pie: "Oráculo del Norte" });
  const textos = ctx.textos.map((t) => t.texto);
  assert.ok(textos.includes("Ronda 2"), "falta el titulo");
  assert.ok(textos.includes("Emparejamientos"), "falta el subtitulo");
  assert.ok(textos.includes("Mesa 1"), "falta la marca de la mesa");
  assert.ok(textos.some((t) => t.indexOf("Ana") === 0), "faltan los jugadores");
  assert.ok(textos.includes("Oráculo del Norte"), "falta el pie");
  assert.equal(documento.ultimoCanvas.width, 1080);
});

test("con muchas filas la imagen se corta y lo dice", () => {
  ctx.textos.length = 0;
  const filas = [];
  for (let i = 1; i <= 40; i++) filas.push({ marca: i + ".", texto: "Jugador " + i, derecha: "0 pts" });
  C.dibujar({ titulo: "Clasificación", filas, pie: "pie" });
  const textos = ctx.textos.map((t) => t.texto);
  assert.ok(textos.includes("Jugador 26"), "deberian caber 26");
  assert.ok(!textos.includes("Jugador 27"), "no deberia pintar la 27");
  assert.ok(textos.some((t) => t.indexOf("Y 14 más") === 0), "falta el aviso de las que faltan");
});

test("los nombres larguisimos se recortan en vez de salirse", () => {
  ctx.textos.length = 0;
  C.dibujar({ titulo: "x", filas: [{ marca: "Mesa 1", texto: "A".repeat(300), derecha: "2-1" }], pie: "pie" });
  const largo = ctx.textos.map((t) => t.texto).filter((t) => t.indexOf("AAA") === 0)[0];
  assert.ok(largo.length < 300, "no se ha recortado");
  assert.ok(largo.endsWith("…"), "el recorte deberia acabar en puntos suspensivos");
});

// ---------------------------------------------------------------------
//  Enganche con el panel
// ---------------------------------------------------------------------
test("la mesa de control carga el modulo", () => {
  const html = readFileSync(new URL("../../public/admin/evento/index.html", import.meta.url), "utf8");
  assert.match(html, /<script src="\/admin\/evento\/compartir\.js"><\/script>/);
  // Los contenedores donde se cuelgan los botones tienen que seguir ahi.
  for (const id of ["controles-ronda", "clasif-titulo", "btn-publicar-final", "wa-aviso", "wa-aviso-texto"]) {
    assert.ok(html.includes('id="' + id + '"'), "falta " + id);
  }
});

test("una ronda sin publicar se avisa antes de mandarla al grupo", () => {
  // Compartir no publica: el 18-12-2026 se mandaron las mesas al grupo con la
  // ronda en propuesta y los jugadores no vieron nada en su movil.
  const propuesta = propio(C.emparejamientos({ ...RONDA_SUIZA, estado: "propuesta" }));
  assert.match(propuesta.aviso, /no está publicada/);
  assert.match(propuesta.aviso, /Publicar ronda/);

  for (const estado of ["publicada", "en_curso", "pausada", "esperando_resultados"]) {
    const viva = propio(C.emparejamientos({ ...RONDA_SUIZA, estado }));
    assert.equal(viva.aviso, null, estado);
  }
  // Y el texto que se manda no cambia: el aviso es solo para el organizador.
  const conAviso = propio(C.emparejamientos({ ...RONDA_SUIZA, estado: "propuesta" }));
  const sinAviso = propio(C.emparejamientos({ ...RONDA_SUIZA, estado: "publicada" }));
  assert.equal(conAviso.texto, sinAviso.texto);
});
