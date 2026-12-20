// Notificaciones push, de extremo a extremo contra el servidor local.
//
// Levanta aqui mismo un servicio push falso (un servidor HTTP en 127.0.0.1 que
// apunta lo que recibe) y suscribe a los jugadores con endpoints que apuntan a
// el. Cada jugador tiene su propio par de claves de navegador, asi que la
// prueba DESCIFRA cada notificacion y comprueba su texto.
//
// Verifica:
//   - Sin token no se obtiene la clave ni se suscribe nadie; con un servicio
//     push que no es de un navegador tampoco.
//   - Al publicar los emparejamientos, cada jugador recibe SU mesa y SU rival,
//     en su idioma, cifrado (aes128gcm) y con cabecera VAPID valida (firma ES256
//     verificada con la clave publica, audiencia = origen del servicio push).
//   - Un 410 del servicio push borra la suscripcion.
//   - Iniciar el reloj avisa a los que juegan.
//   - El latido de la extension dispara el aviso de los 10 minutos, una sola
//     vez, aunque WhatsApp este apagado (el paso del tiempo se simula moviendo
//     la hora de inicio de la ronda en la base LOCAL, como avisos-tiempo.mjs).
//   - El aviso libre de la mesa de control llega a todos los suscritos.
//   - Cuando un jugador envia el resultado, a su rival le llega el aviso para
//     confirmarlo, en su idioma (aleman tras cambiarlo).
//   - El jugador puede desactivarlas; sin sesion de organizador no se ve nada.
//
// Necesita en .dev.vars VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY (node
// scripts/generar-vapid.mjs) y la migracion 007 aplicada. Crea su propio evento
// y lo archiva al final.
//
// Uso:  node tests/e2e/notificaciones.mjs [url]
//       (p. ej. con  npx wrangler pages dev public --port 8799 --persist-to .wrangler/estado-push;
//        ESTADO_WRANGLER indica otra carpeta de estado si no es esa)

import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const BASE = process.argv[2] || "http://127.0.0.1:8799";
let fallos = 0;
let pasos = 0;

function comprobar(condicion, mensaje) {
  pasos++;
  if (condicion) console.log(`  ok   ${mensaje}`);
  else {
    fallos++;
    console.log(`  FALLO ${mensaje}`);
  }
  return Boolean(condicion);
}

function leerDevVars() {
  const texto = readFileSync(new URL("../../.dev.vars", import.meta.url), "utf8");
  const salida = {};
  for (const linea of texto.split(/\r?\n/)) {
    const i = linea.indexOf("=");
    if (i > 0 && !linea.trim().startsWith("#")) salida[linea.slice(0, i).trim()] = linea.slice(i + 1).trim();
  }
  return salida;
}

function tokenDeEnlace(enlace) {
  const i = String(enlace || "").indexOf("#t=");
  return i >= 0 ? enlace.slice(i + 3) : null;
}

function crearCliente(token = null) {
  const cookies = new Map();
  return {
    async pedir(ruta, { metodo = "GET", cuerpo = null } = {}) {
      const cabeceras = {};
      if (cuerpo) cabeceras["Content-Type"] = "application/json";
      if (token) cabeceras.Authorization = `Bearer ${token}`;
      if (cookies.size > 0) cabeceras.Cookie = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
      const r = await fetch(`${BASE}${ruta}`, { method: metodo, headers: cabeceras, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
      for (const [nombre, valor] of r.headers) {
        if (nombre.toLowerCase() !== "set-cookie") continue;
        for (const trozo of valor.split(/,(?=[^;]+=)/)) {
          const par = trozo.trim().split(";")[0];
          const i = par.indexOf("=");
          if (i > 0) cookies.set(par.slice(0, i), par.slice(i + 1));
        }
      }
      const texto = await r.text();
      let datos;
      try {
        datos = JSON.parse(texto);
      } catch {
        datos = { _texto: texto.slice(0, 200) };
      }
      return { estado: r.status, datos };
    },
  };
}

// ---------------------------------------------------------------------
//  Servicio push falso
// ---------------------------------------------------------------------

function arrancarServicioPush() {
  const recibidas = [];
  const servidor = createServer((req, res) => {
    const trozos = [];
    req.on("data", (t) => trozos.push(t));
    req.on("end", () => {
      recibidas.push({ ruta: req.url, metodo: req.method, cabeceras: req.headers, cuerpo: new Uint8Array(Buffer.concat(trozos)) });
      // /gone/... simula una suscripcion que el navegador ya ha dado de baja.
      res.writeHead(req.url.startsWith("/gone/") ? 410 : 201);
      res.end();
    });
  });
  return new Promise((resolver) => {
    servidor.listen(0, "127.0.0.1", () => resolver({ servidor, recibidas, origen: `http://127.0.0.1:${servidor.address().port}` }));
  });
}

// Deja el reloj de la ronda con estos segundos restantes, moviendo su hora de
// inicio en la base local del servidor de pruebas (nunca la de produccion).
function moverReloj(rondaId, segundosRestantes) {
  const estado = process.env.ESTADO_WRANGLER || fileURLToPath(new URL("../../.wrangler/estado-push", import.meta.url));
  const dir = `${estado}/v3/d1/miniflare-D1DatabaseObject/`;
  for (const nombre of readdirSync(dir).filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")) {
    const db = new DatabaseSync(dir + nombre);
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      if (!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'evt_rondas'").get()) continue;
      const r = db.prepare("SELECT minutos FROM evt_rondas WHERE id = ?").get(rondaId);
      const inicio = new Date(Date.now() - (r.minutos * 60 - segundosRestantes) * 1000);
      db.prepare("UPDATE evt_rondas SET iniciada_en = ? WHERE id = ?").run(inicio.toISOString().replace("T", " ").slice(0, 19), rondaId);
      return;
    } finally {
      db.close();
    }
  }
  throw new Error("No encuentro la base local con evt_rondas (usa ESTADO_WRANGLER)");
}

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

async function esperar(condicion, ms = 10000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (condicion()) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return condicion();
}

// ---------------------------------------------------------------------
//  El navegador: claves, descifrado (RFC 8291) y comprobacion VAPID
// ---------------------------------------------------------------------

const b64u = (bytes) => Buffer.from(bytes).toString("base64url");
const deB64u = (texto) => new Uint8Array(Buffer.from(texto, "base64url"));
const codificador = new TextEncoder();

async function clavesDeNavegador() {
  const par = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publica = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { privada: par.privateKey, publica, auth };
}

async function hkdf(sal, ikm, info, n) {
  const k1 = await crypto.subtle.importKey("raw", sal, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const prk = new Uint8Array(await crypto.subtle.sign("HMAC", k1, ikm));
  const k2 = await crypto.subtle.importKey("raw", prk, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k2, new Uint8Array([...info, 1]))).slice(0, n);
}

async function descifrar(cuerpo, navegador) {
  const sal = cuerpo.slice(0, 16);
  const idlen = cuerpo[20];
  const asPublica = cuerpo.slice(21, 21 + idlen);
  const pubAs = await crypto.subtle.importKey("raw", asPublica, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: pubAs }, navegador.privada, 256));
  const ikm = await hkdf(navegador.auth, ecdh, new Uint8Array([...codificador.encode("WebPush: info\0"), ...navegador.publica, ...asPublica]), 32);
  const cek = await hkdf(sal, ikm, codificador.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(sal, ikm, codificador.encode("Content-Encoding: nonce\0"), 12);
  const k = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["decrypt"]);
  const claro = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, k, cuerpo.slice(21 + idlen)));
  return JSON.parse(new TextDecoder().decode(claro.slice(0, claro.lastIndexOf(2))));
}

async function vapidValido(cabecera, clavePublica, audiencia) {
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(cabecera || "");
  if (!m || m[4] !== clavePublica) return false;
  const claims = JSON.parse(Buffer.from(m[2], "base64url").toString());
  if (claims.aud !== audiencia || !(claims.exp > Date.now() / 1000) || !claims.sub) return false;
  const clave = await crypto.subtle.importKey("raw", deB64u(clavePublica), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, clave, deB64u(m[3]), codificador.encode(`${m[1]}.${m[2]}`));
}

// ---------------------------------------------------------------------

async function main() {
  console.log(`\nNotificaciones push contra ${BASE}\n`);
  const vars = leerDevVars();
  if (!vars.VAPID_PUBLIC_KEY) {
    console.log("Falta VAPID_PUBLIC_KEY en .dev.vars (node scripts/generar-vapid.mjs).");
    process.exit(1);
  }
  const push = await arrancarServicioPush();
  const admin = crearCliente();
  const publico = crearCliente();
  const login = await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD } });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  const sufijo = Date.now().toString(36);
  let eventoId = null;
  const resumen = async () => (await admin.pedir(`/api/evento/admin/notificaciones?evento_id=${eventoId}`)).datos;
  const de = (ruta) => push.recibidas.filter((r) => r.ruta === ruta);
  try {
    // --- 1. Evento y jugadores ---------------------------------------------
    console.log("1. Evento y jugadores");
    const evento = await admin.pedir("/api/evento/admin/eventos", {
      metodo: "POST",
      cuerpo: { nombre: `Prueba push ${sufijo}`, rondas_suizas: 3, minutos_ronda: 50 },
    });
    eventoId = evento.datos.id || evento.datos.evento?.id;
    if (!comprobar(evento.estado === 201 && eventoId, "se crea el evento")) return;
    const jugadores = [];
    for (const [nombre, idioma] of [["Ana", "es"], ["Bruno", "da"], ["Carla", "en"], ["Dario", "es"]]) {
      const r = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre: `${nombre} ${sufijo}` } });
      jugadores.push({
        id: r.datos.id,
        nombre: `${nombre} ${sufijo}`,
        idioma,
        ruta: `/${nombre === "Dario" ? "gone" : "ok"}/${nombre.toLowerCase()}-${sufijo}`,
        cliente: crearCliente(tokenDeEnlace(r.datos.enlace)),
        navegador: await clavesDeNavegador(),
      });
    }
    await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "inscripcion" } });
    const porId = new Map(jugadores.map((j) => [j.id, j]));
    const [ana, bruno, carla, dario] = jugadores;

    // --- 2. Suscripciones --------------------------------------------------
    console.log("\n2. Suscripciones");
    comprobar((await publico.pedir("/api/evento/notificaciones/clave")).estado === 401, "sin token no se da la clave publica");
    const clave = await ana.cliente.pedir("/api/evento/notificaciones/clave");
    comprobar(clave.estado === 200 && clave.datos.clave_publica === vars.VAPID_PUBLIC_KEY, "con token, la clave publica VAPID");
    const suscripcion = (j, endpoint = `${push.origen}${j.ruta}`) => ({
      suscripcion: { endpoint, expirationTime: null, keys: { p256dh: b64u(j.navegador.publica), auth: b64u(j.navegador.auth) } },
      idioma: j.idioma,
    });
    comprobar(
      (await publico.pedir("/api/evento/notificaciones", { metodo: "POST", cuerpo: suscripcion(ana) })).estado === 401,
      "un jugador no se suscribe sin token"
    );
    comprobar(
      (await crearCliente("A".repeat(22)).pedir("/api/evento/notificaciones", { metodo: "POST", cuerpo: suscripcion(ana) })).estado === 401,
      "ni con un token inventado"
    );
    comprobar(
      (await ana.cliente.pedir("/api/evento/notificaciones", { metodo: "POST", cuerpo: suscripcion(ana, "https://evil.example.com/x") })).estado === 400,
      "no se admite un servicio push que no es de un navegador"
    );
    const mal = suscripcion(ana);
    mal.suscripcion.keys.p256dh = "abc";
    comprobar((await ana.cliente.pedir("/api/evento/notificaciones", { metodo: "POST", cuerpo: mal })).estado === 400, "ni claves rotas");
    let todas = true;
    for (const j of jugadores) {
      const r = await j.cliente.pedir("/api/evento/notificaciones", { metodo: "POST", cuerpo: suscripcion(j) });
      todas = todas && r.estado === 200 && r.datos.idioma === j.idioma;
    }
    comprobar(todas, "los cuatro jugadores activan las notificaciones, cada uno en su idioma");
    comprobar(
      (await ana.cliente.pedir("/api/evento/notificaciones", { metodo: "POST", cuerpo: suscripcion(ana) })).estado === 200,
      "suscribirse otra vez desde el mismo navegador no la duplica"
    );
    let panel = await resumen();
    comprobar(panel.configurado === true && panel.suscritos === 4 && panel.dispositivos === 4 && panel.total_jugadores === 4, "la mesa de control ve 4 de 4 jugadores");
    comprobar(panel.jugadores.some((j) => j.nombre === carla.nombre && j.idiomas[0] === "en"), "con su nombre y su idioma");
    comprobar((await publico.pedir(`/api/evento/admin/notificaciones?evento_id=${eventoId}`)).estado === 401, "sin sesion de organizador no se ve");
    comprobar(
      (await publico.pedir("/api/evento/admin/notificaciones", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "enviar", texto: "x" } })).estado === 401,
      "ni se envia nada"
    );

    // --- 3. Emparejamientos ------------------------------------------------
    console.log("\n3. Emparejamientos publicados");
    const r1 = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId } });
    if (r1.estado !== 201 && r1.estado !== 200) console.log("       ronda:", r1.estado, JSON.stringify(r1.datos).slice(0, 300));
    const pub = await admin.pedir(`/api/evento/admin/rondas/${r1.datos.ronda_id}/publicar`, { metodo: "POST", cuerpo: { confirmado: true } });
    comprobar(pub.estado === 200, "se publica la ronda 1");
    const llegaron = await esperar(() => jugadores.every((j) => de(j.ruta).length >= 1));
    if (!comprobar(llegaron, "cada jugador recibe una peticion en su servicio push")) {
      console.log("    (workerd no ha llegado al servidor local: mira el log de wrangler pages dev)");
    }
    const esperado = new Map();
    for (const m of r1.datos.emparejamientos) {
      esperado.set(m.jugadorA, { mesa: m.mesa, rival: porId.get(m.jugadorB)?.nombre });
      esperado.set(m.jugadorB, { mesa: m.mesa, rival: porId.get(m.jugadorA)?.nombre });
    }
    const TEXTO = { es: (e) => `Mesa ${e.mesa} contra ${e.rival}`, en: (e) => `Table ${e.mesa} against ${e.rival}`, da: (e) => `Bord ${e.mesa} mod ${e.rival}` };
    const TITULO = { es: "Ronda 1", en: "Round 1", da: "Runde 1" };
    let cabecerasOk = true;
    let vapidOk = true;
    let textosOk = true;
    for (const j of jugadores) {
      const p = de(j.ruta)[0];
      if (!p) {
        cabecerasOk = vapidOk = textosOk = false;
        continue;
      }
      cabecerasOk =
        cabecerasOk &&
        p.metodo === "POST" &&
        p.cabeceras["content-encoding"] === "aes128gcm" &&
        p.cabeceras.ttl === "3600" &&
        p.cabeceras.urgency === "high";
      vapidOk = vapidOk && (await vapidValido(p.cabeceras.authorization, vars.VAPID_PUBLIC_KEY, push.origen));
      const datos = await descifrar(p.cuerpo, j.navegador).catch(() => null);
      const e = esperado.get(j.id);
      const ok = datos && e && datos.titulo === TITULO[j.idioma] && datos.texto === TEXTO[j.idioma](e) && datos.url === "/evento/";
      if (!ok) console.log(`    ${j.nombre}: ${JSON.stringify(datos)}`);
      textosOk = textosOk && ok;
    }
    comprobar(cabecerasOk, "peticiones cifradas aes128gcm con TTL y Urgency");
    comprobar(vapidOk, "cabecera VAPID con JWT ES256 valido para el origen del servicio push");
    comprobar(textosOk, "cada uno descifra SU mesa y SU rival, en su idioma");

    await dormir(300);
    panel = await resumen();
    comprobar(panel.suscritos === 3 && !panel.jugadores.some((j) => j.nombre === dario.nombre), "el 410 del servicio push borra la suscripcion");

    // --- 4. Inicio de ronda ------------------------------------------------
    console.log("\n4. Inicio de ronda");
    const antes = push.recibidas.length;
    await admin.pedir(`/api/evento/admin/rondas/${r1.datos.ronda_id}/reloj`, { metodo: "POST", cuerpo: { accion: "iniciar" } });
    comprobar(await esperar(() => [ana, bruno, carla].every((j) => de(j.ruta).length >= 2)), "iniciar el reloj avisa a los que juegan");
    const inicio = await descifrar(de(carla.ruta)[1].cuerpo, carla.navegador).catch(() => null);
    comprobar(inicio && inicio.titulo === "Round 1: time to play!" && /50 minutes/.test(inicio.texto), "con los minutos de ronda y su mesa");
    comprobar(push.recibidas.length - antes === 3, "a nadie mas (la suscripcion borrada ya no recibe)");

    // --- 5. Avisos de tiempo -----------------------------------------------
    console.log("\n5. Avisos de tiempo (con WhatsApp apagado)");
    const vinculo = await admin.pedir("/api/evento/admin/whatsapp/vincular", { metodo: "POST", cuerpo: { evento_id: eventoId } });
    const agente = crearCliente(vinculo.datos.codigo);
    const latir = () => agente.pedir("/api/evento/agente/latido", { metodo: "POST", cuerpo: { whatsapp: "listo", grupo: "Pruebas", modo: "automatico", version: "e2e" } });
    moverReloj(r1.datos.ronda_id, 595);
    const previas = push.recibidas.length;
    await latir();
    await latir();
    comprobar(await esperar(() => [ana, bruno, carla].every((j) => de(j.ruta).length >= 3)), "el latido de la extension dispara el aviso de los 10 minutos");
    await dormir(500);
    comprobar(push.recibidas.length - previas === 3, "una sola vez aunque lleguen dos latidos");
    const tiempo = de(bruno.ruta)[2];
    const aviso = tiempo && (await descifrar(tiempo.cuerpo, bruno.navegador).catch(() => null));
    comprobar(aviso && aviso.titulo === "Runde 1" && aviso.texto === "10 minutter tilbage.", "en el idioma de cada jugador");
    comprobar(tiempo && tiempo.cabeceras.topic === "tiempo-1" && Number(tiempo.cabeceras.ttl) <= 300, "caduca pronto y sustituye al aviso anterior (Topic)");

    // --- 6. Aviso libre ----------------------------------------------------
    console.log("\n6. Aviso libre de la mesa de control");
    comprobar(
      (await admin.pedir("/api/evento/admin/notificaciones", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "enviar", texto: "" } })).estado === 400,
      "sin texto no se envia"
    );
    const libre = await admin.pedir("/api/evento/admin/notificaciones", {
      metodo: "POST",
      cuerpo: { evento_id: eventoId, accion: "enviar", titulo: "Pausa", texto: "Diez minutos para comer" },
    });
    comprobar(libre.estado === 200 && libre.datos.resultado?.enviados === 3, "se envia a los 3 dispositivos suscritos");
    const ultimo = await descifrar(de(bruno.ruta).at(-1).cuerpo, bruno.navegador).catch(() => null);
    comprobar(ultimo && ultimo.titulo === "Pausa" && ultimo.texto === "Diez minutos para comer", "con el texto de la organizacion");

    // --- 6b. Resultado enviado por el rival --------------------------------
    console.log("\n6b. Resultado enviado por el rival");
    // La mesa en la que los dos siguen suscritos (Dario perdio la suya con el 410).
    const mesa = r1.datos.emparejamientos.find((m) => m.jugadorB && ![m.jugadorA, m.jugadorB].includes(dario.id));
    const proponente = porId.get(mesa.jugadorA);
    const receptor = porId.get(mesa.jugadorB);
    // El receptor cambia su idioma a aleman: le llega en aleman.
    receptor.idioma = "de";
    const cambio = await receptor.cliente.pedir("/api/evento/notificaciones", { metodo: "POST", cuerpo: suscripcion(receptor) });
    if (!comprobar(cambio.estado === 200 && cambio.datos.idioma === "de", "el rival cambia sus avisos al aleman")) console.log("      ", cambio.estado, JSON.stringify(cambio.datos));
    const yaRecibidas = de(receptor.ruta).length;
    const propias = de(proponente.ruta).length;
    const enviado = await proponente.cliente.pedir("/api/evento/resultado", { metodo: "POST", cuerpo: { juegos_mios: 2, juegos_rival: 1 } });
    comprobar(enviado.estado === 201, "un jugador envia el resultado 2-1");
    comprobar(await esperar(() => de(receptor.ruta).length > yaRecibidas), "a su rival le llega un aviso");
    const pendiente = await descifrar(de(receptor.ruta).at(-1).cuerpo, receptor.navegador).catch(() => null);
    comprobar(
      pendiente &&
        pendiente.titulo === "Runde 1: Ergebnis bestätigen" &&
        pendiente.texto === `${proponente.nombre} hat das Ergebnis gesendet: du 1 - 2 ${proponente.nombre}. Öffne deine Seite, um es zu bestätigen oder abzulehnen.`,
      "en su idioma y con sus juegos primero"
    );
    await dormir(500);
    comprobar(de(proponente.ruta).length === propias, "a quien lo envia no le llega nada");

    // --- 7. Desactivar -----------------------------------------------------
    console.log("\n7. Desactivar");
    const borrada = await ana.cliente.pedir("/api/evento/notificaciones", { metodo: "DELETE", cuerpo: { endpoint: `${push.origen}${bruno.ruta}` } });
    comprobar(borrada.estado === 200 && borrada.datos.borrada === false, "un jugador no puede borrar la suscripcion de otro");
    const propia = await ana.cliente.pedir("/api/evento/notificaciones", { metodo: "DELETE", cuerpo: { endpoint: `${push.origen}${ana.ruta}` } });
    comprobar(propia.estado === 200 && propia.datos.borrada === true, "pero si la suya");
    panel = await resumen();
    comprobar(panel.suscritos === 2, "la mesa de control ve 2 suscritos");

    const apagar = await admin.pedir("/api/evento/admin/notificaciones", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "automaticas", activas: false } });
    comprobar(apagar.estado === 200 && apagar.datos.automaticas === false, "se apagan los avisos automaticos");
    const n = push.recibidas.length;
    await admin.pedir(`/api/evento/admin/rondas/${r1.datos.ronda_id}/reloj`, { metodo: "POST", cuerpo: { accion: "cerrar", forzar: true } });
    const r2 = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId, forzar: true } });
    await admin.pedir(`/api/evento/admin/rondas/${r2.datos.ronda_id}/publicar`, { metodo: "POST", cuerpo: { confirmado: true } });
    await dormir(1500);
    comprobar(push.recibidas.length === n, "apagados, publicar otra ronda no notifica");
  } finally {
    if (eventoId) await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
    push.servidor.close();
  }
  console.log(`\n${pasos - fallos}/${pasos} comprobaciones correctas`);
  if (fallos) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
