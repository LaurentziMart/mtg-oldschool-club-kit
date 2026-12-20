// Pruebas del control de avisos de la pantalla del jugador
// (public/evento-assets/notificaciones.js).
//
// Lo que se comprueba es lo que fallaba: la tarjeta de bienvenida solo salia
// una vez, asi que quien decia "Ahora no" -o bloqueaba el permiso sin querer-
// se quedaba sin avisos de ronda y sin ningun sitio donde volver a activarlos.
// Ahora hay un control permanente al pie de su pantalla.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const FUENTE = readFileSync(new URL("../../public/evento-assets/notificaciones.js", import.meta.url), "utf8");
const PANTALLA = readFileSync(new URL("../../public/evento/index.html", import.meta.url), "utf8");

// ---------------------------------------------------------------------
//  DOM minimo
// ---------------------------------------------------------------------

function elemento(etiqueta) {
  const el = {
    etiqueta,
    id: "",
    className: "",
    textContent: "",
    type: "",
    disabled: false,
    style: {},
    hijos: [],
    escuchas: {},
    appendChild(h) { el.hijos.push(h); return h; },
    addEventListener(tipo, fn) { (el.escuchas[tipo] = el.escuchas[tipo] || []).push(fn); },
    removeEventListener() {},
    remove() {},
    querySelector: () => null,
    closest: () => null,
  };
  el.classList = {
    add(c) { if (!el.className.split(" ").includes(c)) el.className = (el.className + " " + c).trim(); },
    remove(c) { el.className = el.className.split(" ").filter((x) => x && x !== c).join(" "); },
    contains: (c) => el.className.split(" ").includes(c),
  };
  Object.defineProperty(el, "innerHTML", {
    get: () => "",
    set: (v) => { if (String(v) === "") el.hijos.length = 0; },
  });
  // Pulsar un boton como lo haria el jugador.
  el.pulsar = function () {
    (el.escuchas.click || []).forEach((fn) => fn({ currentTarget: el, target: el }));
  };
  return el;
}

/** Textos y botones pintados dentro de una caja, en orden. */
function contenido(caja) {
  const textos = [];
  const botones = [];
  (function recorrer(nodo) {
    (nodo.hijos || []).forEach((h) => {
      if (h.etiqueta === "button") botones.push(h);
      else if (h.textContent) textos.push(h.textContent);
      recorrer(h);
    });
  })(caja);
  return { texto: textos.join(" | "), botones, visible: !caja.classList.contains("hidden") };
}

// ---------------------------------------------------------------------
//  Entorno de navegador fingido
// ---------------------------------------------------------------------

function montar(opciones = {}) {
  const permisoInicial = opciones.permiso || "default";
  const almacen = Object.assign({ oraculo_evento_token: "a".repeat(43) }, opciones.almacen || {});
  const registro = {
    pushManager: {
      suscripcion: opciones.suscripcionPrevia === undefined ? null : opciones.suscripcionPrevia,
      getSubscription() { return Promise.resolve(registro.pushManager.suscripcion); },
      subscribe() {
        registro.pushManager.suscripcion = {
          endpoint: "https://fcm.googleapis.com/fcm/send/abc",
          toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "p", auth: "a" } }),
          unsubscribe: () => { registro.pushManager.suscripcion = null; return Promise.resolve(true); },
        };
        return Promise.resolve(registro.pushManager.suscripcion);
      },
    },
  };

  const cajas = {
    "aviso-notificaciones": elemento("div"),
    "ajuste-notificaciones": elemento("div"),
  };
  cajas["aviso-notificaciones"].className = "card hidden";
  cajas["ajuste-notificaciones"].className = "card hidden";

  const peticiones = [];
  const documento = {
    readyState: "complete",
    head: { appendChild() {} },
    getElementById: (id) => cajas[id] || null,
    createElement: (etiqueta) => elemento(etiqueta),
    addEventListener(tipo, fn) { (documento.escuchas[tipo] = documento.escuchas[tipo] || []).push(fn); },
    removeEventListener() {},
    querySelector: () => ({}), // ya hay manifest y meta: no los anade
    escuchas: {},
  };

  const Notificacion = function () {};
  Notificacion.permission = permisoInicial;
  Notificacion.requestPermission = () => {
    Notificacion.permission = opciones.respuestaPermiso || "granted";
    return Promise.resolve(Notificacion.permission);
  };

  const ventana = {
    Notification: Notificacion,
    PushManager: function () {},
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    Idioma: { actual: opciones.idioma || "es" },
  };

  const contexto = {
    window: ventana,
    globalThis: ventana,
    document: documento,
    localStorage: {
      getItem: (k) => (k in almacen ? almacen[k] : null),
      setItem: (k, v) => { almacen[k] = String(v); },
    },
    navigator: {
      userAgent: opciones.ua || "Mozilla/5.0 (Linux; Android 14) Chrome/120",
      platform: "Linux armv8l",
      maxTouchPoints: 5,
      serviceWorker: { register: () => Promise.resolve(registro), getRegistration: () => Promise.resolve(registro) },
    },
    Notification: Notificacion,
    PushManager: ventana.PushManager,
    fetch: (ruta, cfg) => {
      peticiones.push({ ruta, metodo: (cfg && cfg.method) || "GET", cuerpo: cfg && cfg.body ? JSON.parse(cfg.body) : null });
      if (String(ruta).indexOf("/api/evento/notificaciones/clave") === 0) {
        // 65 bytes en base64url, como una clave VAPID de verdad.
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ clave_publica: "B" + "Q".repeat(86) }) });
      }
      return Promise.resolve({ ok: opciones.servidorOk !== false, json: () => Promise.resolve({ ok: opciones.servidorOk !== false }) });
    },
    atob: (b) => Buffer.from(b, "base64").toString("binary"),
    btoa: (s) => Buffer.from(s, "binary").toString("base64"),
    setTimeout,
    history: { replaceState() {} },
    location: { hash: "", pathname: "/evento/", search: "" },
  };
  // El modulo tambien mira "PushManager" in window y "Notification" in window.
  vm.runInNewContext(FUENTE, contexto);
  return { contexto, cajas, almacen, peticiones, Notificacion, registro, documento };
}

/** Deja que corran las promesas encadenadas del modulo. */
async function asentar(vueltas = 20) {
  for (let i = 0; i < vueltas; i++) await new Promise((r) => setTimeout(r, 0));
}

// ---------------------------------------------------------------------
//  La pantalla tiene el contenedor
// ---------------------------------------------------------------------

test("la pantalla del jugador tiene el control permanente, y antes del pie", () => {
  assert.ok(PANTALLA.includes('id="ajuste-notificaciones"'), "falta el contenedor del control");
  assert.ok(
    PANTALLA.indexOf('id="ajuste-notificaciones"') < PANTALLA.indexOf('class="pie"'),
    "el control tiene que ir antes del pie de la pantalla"
  );
  assert.ok(PANTALLA.includes('id="aviso-notificaciones"'), "la tarjeta de bienvenida sigue haciendo falta");
});

test("ya no se pide el permiso con un toque cualquiera de la pantalla", () => {
  // El dialogo sin venir a cuento se llevaba muchos "Bloquear" sin querer.
  assert.ok(!/alPrimerToque/.test(FUENTE), "sigue el enganche al primer toque");
  assert.ok(!/addEventListener\("click", alPrimerToque/.test(FUENTE));
});

// ---------------------------------------------------------------------
//  Estados del control
// ---------------------------------------------------------------------

test("sin activar: el control ofrece activarlos", async () => {
  const { cajas } = montar({ permiso: "default" });
  await asentar();
  const c = contenido(cajas["ajuste-notificaciones"]);
  assert.equal(c.visible, true, "el control tiene que verse");
  assert.match(c.texto, /Avisos de ronda/);
  assert.match(c.texto, /Están apagados/);
  assert.equal(c.botones.length, 1);
  assert.equal(c.botones[0].textContent, "Activar notificaciones");
});

test("bloqueados en el navegador: explica como desbloquearlos", async () => {
  const { cajas } = montar({ permiso: "denied" });
  await asentar();
  const c = contenido(cajas["ajuste-notificaciones"]);
  assert.equal(c.visible, true);
  assert.match(c.texto, /bloqueados/);
  assert.match(c.texto, /candado/, "tiene que decir donde tocar");
  assert.equal(c.botones[0].textContent, "Comprobar");
  // Y la tarjeta de bienvenida sigue callada: no serviria de nada.
  assert.equal(contenido(cajas["aviso-notificaciones"]).visible, false);
});

test("activados: lo dice y deja apagarlos", async () => {
  const { cajas } = montar({ permiso: "granted" });
  await asentar();
  const c = contenido(cajas["ajuste-notificaciones"]);
  assert.match(c.texto, /Activados en este móvil/);
  assert.equal(c.botones[0].textContent, "Apagar los avisos");
});

test("con el permiso dado, renueva la suscripcion sola", async () => {
  const { peticiones } = montar({ permiso: "granted" });
  await asentar();
  const alta = peticiones.filter((p) => p.ruta === "/api/evento/notificaciones" && p.metodo === "POST");
  assert.equal(alta.length, 1);
  assert.equal(alta[0].cuerpo.idioma, "es");
});

// ---------------------------------------------------------------------
//  Activar y apagar
// ---------------------------------------------------------------------

test("el boton del control activa los avisos y el control pasa a activados", async () => {
  const { cajas, peticiones } = montar({ permiso: "default", respuestaPermiso: "granted" });
  await asentar();
  contenido(cajas["ajuste-notificaciones"]).botones[0].pulsar();
  await asentar();

  const alta = peticiones.filter((p) => p.ruta === "/api/evento/notificaciones" && p.metodo === "POST");
  assert.equal(alta.length, 1, "tiene que darse de alta en el servidor");
  assert.equal(alta[0].cuerpo.suscripcion.endpoint, "https://fcm.googleapis.com/fcm/send/abc");
  assert.match(contenido(cajas["ajuste-notificaciones"]).texto, /Activados en este móvil/);
});

test("si el jugador bloquea el permiso desde el control, el control lo explica", async () => {
  const { cajas } = montar({ permiso: "default", respuestaPermiso: "denied" });
  await asentar();
  contenido(cajas["ajuste-notificaciones"]).botones[0].pulsar();
  await asentar();
  const c = contenido(cajas["ajuste-notificaciones"]);
  assert.match(c.texto, /bloqueados/);
  assert.equal(c.botones[0].textContent, "Comprobar");
});

test("apagar quita la suscripcion aqui y en el servidor, y no vuelve sola", async () => {
  const { cajas, peticiones, almacen, registro } = montar({ permiso: "granted" });
  await asentar();
  const apagar = contenido(cajas["ajuste-notificaciones"]).botones[0];
  assert.equal(apagar.textContent, "Apagar los avisos");
  apagar.pulsar();
  await asentar();

  const baja = peticiones.filter((p) => p.ruta === "/api/evento/notificaciones" && p.metodo === "DELETE");
  assert.equal(baja.length, 1, "tiene que avisar al servidor");
  assert.equal(baja[0].cuerpo.endpoint, "https://fcm.googleapis.com/fcm/send/abc");
  assert.equal(registro.pushManager.suscripcion, null, "el navegador se da de baja");
  assert.equal(almacen.oraculo_evento_notif_apagado, "1", "el apagado tiene que durar");
  assert.match(contenido(cajas["ajuste-notificaciones"]).texto, /Avisos apagados/);
});

test("apagados a mano: la siguiente visita no los vuelve a activar", async () => {
  const { cajas, peticiones } = montar({
    permiso: "granted",
    almacen: { oraculo_evento_notif_apagado: "1" },
    suscripcionPrevia: null,
  });
  await asentar();
  const alta = peticiones.filter((p) => p.ruta === "/api/evento/notificaciones" && p.metodo === "POST");
  assert.equal(alta.length, 0, "no debe resucitar la suscripcion");
  const c = contenido(cajas["ajuste-notificaciones"]);
  assert.match(c.texto, /Avisos apagados/);
  assert.equal(c.botones[0].textContent, "Activar notificaciones", "pero tiene que poder volver a encenderlos");
});

test("quien dijo 'Ahora no' sigue teniendo donde activarlos", async () => {
  const { cajas } = montar({ permiso: "default", almacen: { oraculo_evento_notif_descartado: "1" } });
  await asentar();
  // La tarjeta de bienvenida ya no sale...
  assert.equal(contenido(cajas["aviso-notificaciones"]).visible, false);
  // ...pero el control de abajo si.
  const c = contenido(cajas["ajuste-notificaciones"]);
  assert.equal(c.visible, true);
  assert.equal(c.botones[0].textContent, "Activar notificaciones");
});

// ---------------------------------------------------------------------
//  Idiomas y casos raros
// ---------------------------------------------------------------------

test("el control habla el idioma del jugador", async () => {
  for (const [idioma, aguja] of [["en", /Round alerts/], ["da", /Rundebeskeder/], ["de", /Rundenhinweise/]]) {
    const { cajas } = montar({ permiso: "default", idioma });
    await asentar();
    assert.match(contenido(cajas["ajuste-notificaciones"]).texto, aguja, idioma);
  }
});

test("los cuatro idiomas tienen todos los textos del control", () => {
  const claves = ["ajusteTitulo", "ajusteActivas", "ajusteApagadas", "ajusteBloqueadas", "ajusteApagar", "ajusteApagados", "ajusteComprobar", "ajusteNoApagado"];
  for (const clave of claves) {
    const veces = FUENTE.split("\n").filter((l) => l.trim().indexOf(clave + ":") === 0).length;
    assert.equal(veces, 4, `${clave} tiene que estar en es, en, da y de (hay ${veces})`);
  }
});

test("sin sesion no se pinta nada", async () => {
  const { cajas, peticiones } = montar({ permiso: "default", almacen: { oraculo_evento_token: null } });
  await asentar();
  assert.equal(contenido(cajas["ajuste-notificaciones"]).visible, false);
  assert.equal(peticiones.length, 0, "ni siquiera se pide la clave");
});

test("si el alta falla en el servidor, se puede reintentar", async () => {
  const { cajas } = montar({ permiso: "default", respuestaPermiso: "granted", servidorOk: false });
  await asentar();
  contenido(cajas["ajuste-notificaciones"]).botones[0].pulsar();
  await asentar();
  const c = contenido(cajas["ajuste-notificaciones"]);
  assert.match(c.texto, /No se pudieron activar/);
  assert.equal(c.botones[0].textContent, "Activar notificaciones");
});
