// Pruebas del tope de jugadores de un evento (ajuste max_jugadores).
//
// Se fijaba al crear el evento y no habia forma de cambiarlo: cuando se
// apuntaba mas gente de la prevista, la inscripcion se quedaba bloqueada con
// "El evento esta al maximo de 30 participantes" y no habia salida desde la
// mesa de control.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const PANEL = readFileSync(new URL("../../public/admin/evento/index.html", import.meta.url), "utf8");
const FUENTE = readFileSync(new URL("../../public/admin/evento/inscripcion.js", import.meta.url), "utf8");
const SERVIDOR = readFileSync(new URL("../../functions/api/evento/admin/participantes.js", import.meta.url), "utf8");

// ---------------------------------------------------------------------
//  DOM minimo: cualquier id existe, para que el modulo entero se cargue
// ---------------------------------------------------------------------

function elemento(id) {
  const el = {
    id: id || "",
    className: "",
    textContent: "",
    value: "",
    disabled: false,
    title: "",
    style: {},
    files: null,
    hijos: [],
    escuchas: {},
    appendChild(h) { el.hijos.push(h); return h; },
    insertBefore(h) { el.hijos.push(h); return h; },
    addEventListener(tipo, fn) { (el.escuchas[tipo] = el.escuchas[tipo] || []).push(fn); },
    removeEventListener() {},
    remove() {},
    reset() {},
    click() {},
    focus() {},
    querySelector: () => elemento(""),
    querySelectorAll: () => [],
    closest: () => null,
    getAttribute: () => null,
    setAttribute() {},
  };
  el.classList = {
    add(c) { if (!el.className.split(" ").includes(c)) el.className = (el.className + " " + c).trim(); },
    remove(c) { el.className = el.className.split(" ").filter((x) => x && x !== c).join(" "); },
    contains: (c) => el.className.split(" ").includes(c),
    toggle() {},
  };
  Object.defineProperty(el, "innerHTML", { get: () => "", set: (v) => { if (String(v) === "") el.hijos.length = 0; } });
  el.parentNode = null;
  el.pulsar = function () { (el.escuchas.click || []).forEach((fn) => fn({ currentTarget: el, target: el, preventDefault() {} })); };
  return el;
}

function montar(opciones = {}) {
  const elementos = new Map();
  const dame = (id) => {
    if (!elementos.has(id)) elementos.set(id, elemento(id));
    return elementos.get(id);
  };
  const llamadas = [];
  const avisos = [];
  let recargado = 0;

  const documento = {
    getElementById: dame,
    createElement: (etiqueta) => elemento(etiqueta),
    addEventListener() {},
    querySelector: () => elemento(""),
    querySelectorAll: () => [],
    body: elemento("body"),
    head: { appendChild() {} },
  };
  const M = {
    estado: { datos: opciones.datos === undefined ? null : opciones.datos },
    api(ruta, cfg) {
      llamadas.push({ ruta, metodo: (cfg && cfg.method) || "GET", cuerpo: cfg && cfg.body ? JSON.parse(cfg.body) : null });
      const respuesta = opciones.respuesta || { ok: true, datos: { ok: true } };
      return Promise.resolve(respuesta);
    },
    avisar(texto, malo) { avisos.push({ texto, malo: malo === true }); },
    cargar() { recargado++; return Promise.resolve(); },
    gestionarEvento() {},
    irAEventos() {},
  };
  const ventana = { MesaControl: M, Idioma: { actual: "es" } };
  const contexto = {
    window: ventana,
    globalThis: ventana,
    document: documento,
    navigator: { userAgent: "node", clipboard: null },
    localStorage: { getItem: () => null, setItem() {} },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval() {},
    prompt: () => (opciones.respondePrompt === undefined ? null : opciones.respondePrompt),
    confirm: () => true,
    alert() {},
    location: { href: "", origin: "https://oraculo-del-norte.pages.dev", pathname: "/admin/evento/" },
    URL,
    Blob: function () {},
    FileReader: function () {},
    Image: function () { return elemento("img"); },
    QRCode: { toCanvas() {}, toDataURL: () => Promise.resolve("") },
  };
  vm.runInNewContext(FUENTE, contexto);
  return { dame, llamadas, avisos, recargado: () => recargado };
}

const EVENTO = (max) => ({
  evento: { id: "ev-1", nombre: "III Mundial de Overprinted", ajustes: max === null ? {} : { max_jugadores: max } },
});

// ---------------------------------------------------------------------
//  El panel
// ---------------------------------------------------------------------

test("la mesa de control tiene el boton del tope junto a los inscritos", () => {
  assert.ok(PANEL.includes('id="btn-aforo"'), "falta el boton del tope");
  assert.ok(
    PANEL.indexOf('id="jugadores-cuenta"') < PANEL.indexOf('id="btn-aforo"'),
    "va junto a la cuenta de inscritos"
  );
});

test("el tope nuevo se guarda como ajuste del evento", async () => {
  const { dame, llamadas, avisos, recargado } = montar({ datos: EVENTO(30), respondePrompt: "48" });
  dame("btn-aforo").pulsar();
  await new Promise((r) => setTimeout(r, 0));

  const patch = llamadas.filter((l) => l.metodo === "PATCH");
  assert.equal(patch.length, 1);
  assert.equal(patch[0].ruta, "/api/evento/admin/eventos/ev-1");
  assert.deepEqual(patch[0].cuerpo, { ajustes: { max_jugadores: 48 } });
  assert.match(avisos[avisos.length - 1].texto, /48/);
  assert.equal(recargado(), 1, "el panel se recarga para leer el ajuste nuevo");
});

test("un tope fuera de rango no se manda", async () => {
  for (const respuesta of ["1", "600", "no", "", "-5"]) {
    const { dame, llamadas, avisos } = montar({ datos: EVENTO(30), respondePrompt: respuesta });
    dame("btn-aforo").pulsar();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(llamadas.filter((l) => l.metodo === "PATCH").length, 0, `no debia mandar "${respuesta}"`);
    assert.equal(avisos[avisos.length - 1].malo, true, `tiene que avisar de "${respuesta}"`);
  }
});

test("cancelar el aviso no cambia nada", async () => {
  const { dame, llamadas, avisos } = montar({ datos: EVENTO(30), respondePrompt: null });
  dame("btn-aforo").pulsar();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(llamadas.length, 0);
  assert.equal(avisos.length, 0);
});

test("el mismo tope de siempre no gasta una peticion", async () => {
  const { dame, llamadas } = montar({ datos: EVENTO(30), respondePrompt: "30" });
  dame("btn-aforo").pulsar();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(llamadas.length, 0);
});

test("sin evento elegido avisa en vez de romperse", async () => {
  const { dame, llamadas, avisos } = montar({ datos: null, respondePrompt: "40" });
  dame("btn-aforo").pulsar();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(llamadas.length, 0);
  assert.equal(avisos[0].malo, true);
});

test("si el servidor lo rechaza, se dice y no se recarga", async () => {
  const { dame, avisos, recargado } = montar({
    datos: EVENTO(30),
    respondePrompt: "48",
    respuesta: { ok: false, datos: { error: "No se pudo" } },
  });
  dame("btn-aforo").pulsar();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(avisos[avisos.length - 1].texto, "No se pudo");
  assert.equal(avisos[avisos.length - 1].malo, true);
  assert.equal(recargado(), 0);
});

test("el evento sin ajuste guardado usa 30, el mismo tope que el servidor", async () => {
  const { dame, llamadas } = montar({ datos: EVENTO(null), respondePrompt: "30" });
  dame("btn-aforo").pulsar();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(llamadas.length, 0, "30 es el tope que ya tenia");
  assert.match(SERVIDOR, /Number\(config\.max_jugadores\) \|\| 30/);
});

// ---------------------------------------------------------------------
//  El servidor
// ---------------------------------------------------------------------

test("el error de aforo dice donde subir el tope", () => {
  assert.match(SERVIDOR, /al maximo de \$\{maximo\} participantes/);
  assert.match(SERVIDOR, /sube el tope/i);
  // La lista de apuntados de la web para de insistir mirando esta palabra.
  assert.match(SERVIDOR, /maximo/);
  assert.match(FUENTE, /\/maximo\/i\.test\(error\)/);
});

test("el que dropea libera su plaza: no cuenta para el tope", () => {
  // Un torneo de 30 con cuatro drops tenia cuatro sillas vacias y aun asi
  // rechazaba al siguiente que llegaba.
  assert.match(SERVIDOR, /estado NOT IN \('excluido','retirado'\)/);
  assert.ok(!/estado != 'excluido'/.test(SERVIDOR), "ya no debe contar al retirado");
  // Y el contador del panel ensena las mismas plazas que valida el servidor.
  assert.match(FUENTE, /p\.estado !== "excluido" && p\.estado !== "retirado"/);
});

test("mirar un retrato no se interrumpe solo", () => {
  // El sondeo de la pestana Retratos repinta la lista entera cada 30 s, y eso
  // cerraba la galeria desplegada y el visor abierto mientras se miraban.
  const RETRATOS = readFileSync(new URL("../../public/admin/evento/retratos.js", import.meta.url), "utf8");
  assert.match(RETRATOS, /if \(!document\.hidden && !mirando\(\)\) cargar\(\);/);
  assert.match(RETRATOS, /function mirando\(\)/);
  assert.match(RETRATOS, /querySelector\("\.rt-visor"\)/);
  assert.match(RETRATOS, /rt-galeria:not\(\.hidden\)/);
  // Y al cerrar el visor se pone al dia de lo que no se sondeo mientras tanto.
  assert.match(RETRATOS, /fondo\.remove\(\);\s*\n\s*if \(!mirando\(\)\) cargar\(\);/);
});

test("abrir el QR de alguien no corta el que ya tiene", () => {
  // Decia "QR nuevo. El anterior ya no da acceso." y nadie se atrevia a
  // mirarlo: para enseñarselo a un jugador habia que romperle el suyo.
  const SESION = readFileSync(new URL("../../functions/_lib/evento/sesion.js", import.meta.url), "utf8");
  const TOKEN = readFileSync(new URL("../../functions/api/evento/admin/participantes/[id]/token.js", import.meta.url), "utf8");
  assert.match(SESION, /emitirToken\(env, participanteId, \{ revocarAnteriores = false \} = \{\}\)/);
  assert.match(SESION, /if \(revocarAnteriores\) \{/);
  assert.match(SESION, /export async function revocarTokens/);
  // El endpoint solo corta si se lo piden.
  assert.match(TOKEN, /cuerpo\.cortar_anteriores === true/);
  assert.match(TOKEN, /El que ya tuviera sigue valiendo/);
  // Y en el panel hay un boton para cortar de verdad cuando haga falta.
  assert.match(FUENTE, /"Ver QR" : "QR y enlace"/);
  assert.match(FUENTE, /Cortar accesos/);
  assert.match(FUENTE, /cortar_anteriores: true/);
});

test("los retratos de un jugador se pasan con las flechas", () => {
  const RETRATOS = readFileSync(new URL("../../public/admin/evento/retratos.js", import.meta.url), "utf8");
  assert.match(RETRATOS, /function abrirVisor\(entrada, indice\)/);
  assert.match(RETRATOS, /ArrowRight/);
  assert.match(RETRATOS, /ArrowLeft/);
  assert.match(RETRATOS, /touchend/, "y deslizando con el dedo");
  assert.match(RETRATOS, /Siguiente ›/);
  // Da la vuelta al llegar al final en vez de bloquearse.
  assert.match(RETRATOS, /pos = \(pos \+ paso \+ lista\.length\) % lista\.length/);
});

test("el prompt de los retratos pide una sola persona", () => {
  // Caras dobles y brazos de mas: el modelo no da para dos figuras.
  const PROMPTS = readFileSync(new URL("../../functions/_lib/retratos/prompts.js", import.meta.url), "utf8");
  assert.match(PROMPTS, /Exactly one person in the picture/);
  assert.match(PROMPTS, /No duplicated or merged faces, no extra limbs/);
  for (const sobra of ["with another merfolk swimming behind", "with other goblins in a snowy pine forest",
                       "held by a small man in a turban", "beside a big brown grizzly bear",
                       "crammed with other goblins"]) {
    assert.ok(!PROMPTS.includes(sobra), "sigue pidiendo un segundo personaje: " + sobra);
  }
});

test("se pueden repintar los retratos ya hechos", () => {
  // Cambiado el prompt y los pasos, los 204 de antes hay que rehacerlos: el
  // trabajo lleva clave de idempotencia, asi que pedirlo otra vez no bastaba.
  const DB = readFileSync(new URL("../../functions/_lib/retratos/retratos-db.js", import.meta.url), "utf8");
  const API = readFileSync(new URL("../../functions/api/evento/admin/retratos.js", import.meta.url), "utf8");
  const PANEL_RT = readFileSync(new URL("../../public/admin/evento/retratos.js", import.meta.url), "utf8");
  assert.match(DB, /rehacer = false/);
  assert.match(DB, /DELETE FROM evt_trabajos WHERE clave_idempotencia = \?/);
  assert.match(DB, /ON CONFLICT \(id\) DO UPDATE SET estado = 'pendiente'/);
  // Repintar coge las que YA estan hechas; pregenerar, las que faltan.
  assert.match(DB, /i\.estado IN \('lista','fallida'\)/);
  assert.match(API, /accion === "repintar_todo"/);
  assert.match(PANEL, /id="rt-repintar"/);
  assert.match(PANEL_RT, /accion: "repintar_todo"/);
  assert.match(PANEL_RT, /REPINTAR los retratos que ya están hechos/);
});
