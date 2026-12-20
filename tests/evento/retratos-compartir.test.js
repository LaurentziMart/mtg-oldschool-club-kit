// Pruebas del envio en bloque de retratos por la hoja de compartir del movil
// (public/admin/evento/retratos.js).
//
// El modulo es privado (no deja nada en window), asi que se carga con un DOM
// fingido, se le dan unos jugadores y se pulsa el boton de verdad: lo que se
// comprueba es lo que llega a navigator.share, que es lo unico que ve WhatsApp.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const FUENTE = readFileSync(new URL("../../public/admin/evento/retratos.js", import.meta.url), "utf8");

function nodo(etiqueta) {
  const n = {
    etiqueta,
    className: "",
    title: "",
    alt: "",
    src: "",
    type: "",
    value: "",
    href: "",
    download: "",
    checked: false,
    disabled: false,
    style: {},
    hijos: [],
    oyentes: {},
    appendChild(h) { n.hijos.push(h); return h; },
    addEventListener(ev, fn) { (n.oyentes[ev] = n.oyentes[ev] || []).push(fn); },
    removeEventListener() {},
    remove() {},
    scrollIntoView() {},
    querySelector: () => null,
    click() { (n.oyentes.click || []).forEach((f) => f({})); },
  };
  let texto = "";
  Object.defineProperty(n, "textContent", {
    get: () => texto,
    set: (v) => { texto = String(v); if (texto === "") n.hijos.length = 0; },
  });
  Object.defineProperty(n, "childNodes", { get: () => n.hijos });
  const clases = new Set();
  n.classList = {
    add: (c) => clases.add(c),
    remove: (c) => clases.delete(c),
    contains: (c) => clases.has(c),
    toggle: (c, si) => (si ? clases.add(c) : clases.delete(c)),
  };
  return n;
}

// Un jugador con su retrato pintado.
function jugador(nombre, { compartir = true, estado = "lista", personaje = "Juzam Djinn" } = {}) {
  const id = "p-" + nombre.toLowerCase().replace(/\W+/g, "-");
  return {
    id,
    nombre,
    alias: null,
    foto: true,
    compartir,
    personaje,
    pregenerados: { listos: 1, total: 1 },
    retrato: { id: "retrato:" + id + ":f:c:1", estado, personaje, publicacion: null },
  };
}

function montar(jugadores, ajustes) {
  const nodos = {};
  const compartidos = [];
  const avisos = [];
  const oyentes = {};
  let respuestaShare = () => Promise.resolve();
  let aceptaCanShare = () => true;

  const documento = {
    getElementById: (id) => (nodos[id] = nodos[id] || nodo("div")),
    createElement: (etiqueta) => nodo(etiqueta),
    addEventListener: (ev, fn) => { (oyentes[ev] = oyentes[ev] || []).push(fn); },
    querySelector: () => null,
    hidden: false,
    body: nodo("body"),
  };
  const ventana = {
    MesaControl: {
      estado: { datos: { evento: { id: "ev", nombre: "Clandestina Shandalar 2026" } } },
      avisar: (t, err) => avisos.push({ texto: t, error: !!err }),
      api: (ruta) =>
        Promise.resolve(
          ruta.indexOf("/galeria") >= 0
            ? { ok: true, datos: { imagenes: [] } }
            : {
                ok: true,
                datos: {
                  evento: { id: "ev", nombre: "Clandestina Shandalar 2026", estado: "en_curso" },
                  generador: { vinculado: true, conectado: true, comfyui: "listo", version: "0.1.0", faltan: [] },
                  ajustes: Object.assign({ activos: true, revision: false, whatsapp: true, whatsapp_activo: true }, ajustes),
                  trabajos: {},
                  personajes: 17,
                  jugadores,
                },
              }
        ),
    },
  };
  class FileFalso {
    constructor(partes, nombre, opciones) {
      this.partes = partes;
      this.name = nombre;
      this.type = (opciones && opciones.type) || "";
      this.size = 1;
    }
  }
  const sandbox = {
    window: ventana,
    globalThis: ventana,
    document: documento,
    navigator: {
      canShare: (p) => aceptaCanShare(p),
      share: (p) => { compartidos.push(p); return respuestaShare(); },
    },
    File: FileFalso,
    Blob: class {},
    URL: { createObjectURL: () => "blob:x", revokeObjectURL() {} },
    fetch: () => Promise.resolve({ ok: true, blob: () => Promise.resolve({ type: "image/jpeg" }) }),
    setInterval: () => 0,
    clearInterval() {},
    confirm: () => true,
    Promise,
    console,
  };
  vm.runInNewContext(FUENTE, sandbox);
  return {
    nodos,
    compartidos,
    avisos,
    boton: () => nodos["rt-compartir"],
    aviso: () => nodos["rt-compartir-aviso"],
    abrirPestana: () => (oyentes["mesa:pestana"] || []).forEach((f) => f({ detail: "retratos" })),
    cambiarEvento: () => (oyentes["mesa:evento"] || []).forEach((f) => f({})),
    cuandoShare: (fn) => { respuestaShare = fn; },
    cuandoCanShare: (fn) => { aceptaCanShare = fn; },
    sandbox,
  };
}

// Busca un nodo por su texto en el arbol fingido.
function buscar(raiz, texto) {
  if (!raiz) return null;
  if (raiz.textContent === texto) return raiz;
  for (const h of raiz.hijos || []) {
    const encontrado = buscar(h, texto);
    if (encontrado) return encontrado;
  }
  return null;
}

// Las promesas del modulo y las de la prueba comparten cola: basta con ceder.
async function reposo(vueltas = 40) {
  for (let i = 0; i < vueltas; i++) await new Promise((r) => setImmediate(r));
}

test("el boton cuenta los retratos que se pueden mandar", async () => {
  const m = montar([jugador("Ana"), jugador("Bruno"), jugador("Carmen", { compartir: false })]);
  m.abrirPestana();
  await reposo();
  assert.match(m.boton().textContent, /^Compartir 2 por WhatsApp$/);
  assert.equal(m.boton().disabled, false);
  assert.match(m.aviso().textContent, /1 se queda fuera/);
});

test("los que no estan pintados no se mandan", async () => {
  const m = montar([jugador("Ana", { estado: "pendiente" }), jugador("Bruno", { estado: "generando" })]);
  m.abrirPestana();
  await reposo();
  assert.match(m.boton().textContent, /^Compartir 0 por WhatsApp$/);
  assert.equal(m.boton().disabled, true);
});

test("primero prepara y despues manda, en dos toques", async () => {
  const m = montar([jugador("Ana"), jugador("Bruno")]);
  m.abrirPestana();
  await reposo();

  m.boton().click();
  await reposo();
  // Preparado, pero todavia no ha salido nada al telefono.
  assert.equal(m.compartidos.length, 0);
  assert.match(m.boton().textContent, /^Mandar 2 a WhatsApp$/);

  m.boton().click();
  await reposo();
  assert.equal(m.compartidos.length, 1);
  assert.equal(m.compartidos[0].files.length, 2);
  assert.match(m.avisos.at(-1).texto, /Compartidos 2 retratos/);
});

test("con varias imagenes no se manda texto, que hay apps que tiran las fotos", async () => {
  const m = montar([jugador("Ana"), jugador("Bruno")]);
  m.abrirPestana();
  await reposo();
  m.boton().click();
  await reposo();
  m.boton().click();
  await reposo();
  assert.equal(m.compartidos[0].text, undefined);
});

test("con una sola imagen si va el pie", async () => {
  const m = montar([jugador("Ana", { personaje: "Sengir Vampire" })]);
  m.abrirPestana();
  await reposo();
  m.boton().click();
  await reposo();
  m.boton().click();
  await reposo();
  assert.equal(m.compartidos[0].text, "Ana como Sengir Vampire");
});

test("cada fichero lleva el nombre del jugador y su personaje", async () => {
  const m = montar([jugador("Søren Dahlø", { personaje: "Hypnotic Specter" })]);
  m.abrirPestana();
  await reposo();
  m.boton().click();
  await reposo();
  m.boton().click();
  await reposo();
  assert.equal(m.compartidos[0].files[0].name, "retrato-soren-dahlo-hypnotic-specter.jpg");
  assert.equal(m.compartidos[0].files[0].type, "image/jpeg");
});

test("mas de diez van por tandas hasta acabarlas", async () => {
  const muchos = [];
  for (let i = 0; i < 17; i++) muchos.push(jugador("Jugador" + String(i).padStart(2, "0")));
  const m = montar(muchos);
  m.abrirPestana();
  await reposo();
  assert.match(m.aviso().textContent, /tandas de 10/);

  m.boton().click();
  await reposo();
  assert.match(m.boton().textContent, /^Mandar 10 a WhatsApp$/);
  m.boton().click();
  await reposo();
  assert.equal(m.compartidos[0].files.length, 10);
  // Quedan siete: ni se mandan solos ni se pierden.
  assert.match(m.boton().textContent, /^Preparar las 7 siguientes$/);
  assert.match(m.aviso().textContent, /Van 10 de 17/);

  m.boton().click();
  await reposo();
  m.boton().click();
  await reposo();
  assert.equal(m.compartidos.length, 2);
  assert.equal(m.compartidos[1].files.length, 7);
  // Sin repetir ninguno.
  const nombres = m.compartidos.flatMap((c) => c.files.map((f) => f.name));
  assert.equal(new Set(nombres).size, 17);
  assert.match(m.avisos.at(-1).texto, /Compartidos 17 retratos/);
});

test("cerrar la hoja del sistema no avanza la tanda ni avisa de nada", async () => {
  const m = montar([jugador("Ana"), jugador("Bruno")]);
  m.cuandoShare(() => Promise.reject(Object.assign(new Error("cancelado"), { name: "AbortError" })));
  m.abrirPestana();
  await reposo();
  m.boton().click();
  await reposo();
  m.boton().click();
  await reposo();
  assert.match(m.boton().textContent, /^Mandar 2 a WhatsApp$/);
  assert.equal(m.avisos.filter((a) => a.error).length, 0);
});

test("si el telefono falla de verdad se avisa y se puede reintentar", async () => {
  const m = montar([jugador("Ana")]);
  m.cuandoShare(() => Promise.reject(Object.assign(new Error("no se pudo"), { name: "NotAllowedError" })));
  m.abrirPestana();
  await reposo();
  m.boton().click();
  await reposo();
  m.boton().click();
  await reposo();
  assert.equal(m.avisos.filter((a) => a.error).length, 1);
  assert.match(m.avisos.at(-1).texto, /no se pudo/);
  assert.match(m.boton().textContent, /^Mandar 1 a WhatsApp$/);
});

test("sin hoja de compartir el boton sigue a la vista, apagado y explicado", async () => {
  // Escondido no se distingue de inexistente: el organizador no sabe si es que
  // falla o es que no esta.
  const m = montar([jugador("Ana")]);
  m.sandbox.navigator.canShare = undefined;
  m.abrirPestana();
  await reposo();
  assert.equal(m.boton().classList.contains("hidden"), false);
  assert.equal(m.boton().disabled, true);
  assert.match(m.aviso().textContent, /en el móvil/);
});

test("el boton vive con los demas, no en otra tarjeta", () => {
  // Se puso abajo, en la lista de jugadores, y no habia quien lo encontrase.
  const html = readFileSync(new URL("../../public/admin/evento/index.html", import.meta.url), "utf8");
  const fila = html.slice(html.indexOf('id="rt-compartir"'), html.indexOf('id="rt-pedir"'));
  assert.ok(fila.length > 0 && fila.length < 600, "rt-compartir deberia estar justo encima de los demas botones");
});

test("si falta el boton en el HTML no se rompe el resto de la pestana", () => {
  assert.match(FUENTE, /if \(\$\("rt-compartir"\)\) \$\("rt-compartir"\)\.addEventListener/);
});

test("cambiar de evento suelta el lote a medio preparar", async () => {
  const m = montar([jugador("Ana"), jugador("Bruno")]);
  m.abrirPestana();
  await reposo();
  m.boton().click();
  await reposo();
  assert.match(m.boton().textContent, /^Mandar 2 a WhatsApp$/);
  m.cambiarEvento();
  m.abrirPestana();
  await reposo();
  assert.match(m.boton().textContent, /^Compartir 2 por WhatsApp$/);
  assert.equal(m.compartidos.length, 0);
});

test("el fuente no manda texto junto a varias imagenes", () => {
  // La regla que hace que WhatsApp no tire las fotos: el texto solo con una.
  assert.match(FUENTE, /if \(ficheros\.length === 1\) peticion\.text =/);
  assert.match(FUENTE, /var TANDA = 10;/);
});

test("con la cola de WhatsApp encendida, «Enviar al grupo» funciona", async () => {
  const m = montar([jugador("Ana")]);
  m.abrirPestana();
  await reposo();
  const b = buscar(m.nodos["rt-lista"], "Enviar al grupo");
  assert.ok(b, "deberia estar el boton");
  assert.equal(b.disabled, false);
});

test("con la cola apagada el boton se queda apagado y dice que hacer", async () => {
  // Antes se veia igual y solo daba error DESPUES de pulsarlo: parecia roto.
  const m = montar([jugador("Ana")], { whatsapp_activo: false });
  m.abrirPestana();
  await reposo();
  const b = buscar(m.nodos["rt-lista"], "Enviar al grupo");
  assert.ok(b, "el boton sigue a la vista");
  assert.equal(b.disabled, true);
  assert.match(b.title, /apagada/);
  assert.match(b.title, /Compartir por WhatsApp/);
});

test("quien no acepta compartir no tiene boton de grupo", async () => {
  const m = montar([jugador("Ana", { compartir: false })]);
  m.abrirPestana();
  await reposo();
  assert.equal(buscar(m.nodos["rt-lista"], "Enviar al grupo"), null);
});

// Lo que paso de verdad el 19-12: Chrome en Android revienta con «Permission
// denied» si le pasas mas ficheros de los que traga, y el organizador se quedo
// sin poder mandar nada.
test("si el telefono rechaza la tanda entera, se reintenta con la mitad", async () => {
  const muchos = [];
  for (let i = 0; i < 10; i++) muchos.push(jugador("Jugador" + String(i).padStart(2, "0")));
  const m = montar(muchos);
  let rechazos = 0;
  m.cuandoShare(() => {
    // Las diez primeras no, las cinco siguientes si.
    if (m.compartidos.at(-1).files.length > 5) {
      rechazos++;
      return Promise.reject(Object.assign(new Error("Permission denied"), { name: "NotAllowedError" }));
    }
    return Promise.resolve();
  });
  m.abrirPestana();
  await reposo();

  m.boton().click();
  await reposo();
  m.boton().click();
  await reposo();
  assert.equal(rechazos, 1);
  // Ha bajado el tope y ya ha dejado lista la tanda corta: un solo toque mas.
  assert.match(m.boton().textContent, /^Mandar 5 a WhatsApp$/);
  assert.match(m.avisos.at(-1).texto, /no acepta tantas de una vez: voy con 5/);
  // Y nada se ha dado por mandado.
  assert.match(m.aviso().textContent, /Van 0 de 10/);

  m.boton().click();
  await reposo();
  m.boton().click();
  await reposo();
  m.boton().click();
  await reposo();
  const nombres = m.compartidos.filter((c) => c.files.length === 5).flatMap((c) => c.files.map((f) => f.name));
  assert.equal(new Set(nombres).size, 10, "los diez acaban saliendo, sin repetir");
  assert.match(m.avisos.at(-1).texto, /Compartidos 10 retratos/);
});

test("si canShare dice que no antes de mandar, ni se intenta", async () => {
  const muchos = [];
  for (let i = 0; i < 4; i++) muchos.push(jugador("Jugador" + i));
  const m = montar(muchos);
  // Acepta la prueba de un fichero y las tandas de dos, no las de cuatro.
  m.cuandoCanShare((p) => p.files.length !== 4);
  m.abrirPestana();
  await reposo();
  m.boton().click();
  await reposo();
  m.boton().click();
  await reposo();
  assert.equal(m.compartidos.length, 0, "no se llama a share con lo que ya se sabe que no entra");
  assert.match(m.boton().textContent, /^Mandar 2 a WhatsApp$/);
});

test("una descarga rota no deja al retrato siguiente sin su nombre", async () => {
  // trozo y ficheros tienen que ir emparejados: si no, el pie de uno acaba en
  // otro y la cola avanza mal.
  const m = montar([jugador("Ana"), jugador("Bruno")]);
  // El de Ana no se baja nunca; el de Bruno si.
  m.sandbox.fetch = (url) =>
    url.indexOf("p-ana") >= 0
      ? Promise.resolve({ ok: false })
      : Promise.resolve({ ok: true, blob: () => Promise.resolve({ type: "image/jpeg" }) });
  m.abrirPestana();
  await reposo();
  m.boton().click();
  await reposo();
  m.boton().click();
  await reposo();
  assert.equal(m.compartidos.length, 1);
  // Sale solo el que se pudo bajar, con SU nombre, y la cola se vacia igual.
  assert.equal(m.compartidos[0].files.length, 1);
  assert.match(m.compartidos[0].files[0].name, /bruno/);
  assert.match(m.avisos.at(-1).texto, /Compartidos 2 retratos/);
});
