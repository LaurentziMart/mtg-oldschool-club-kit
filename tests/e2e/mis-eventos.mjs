// Un enlace para todos los eventos del jugador, de extremo a extremo contra
// el servidor local: el menu de eventos, mirar otro evento con la cabecera
// X-Participante, jugar en el con el enlace del otro y el historial de
// partidas, mesas y clasificacion.
//
// El email solo llega de las solicitudes de la web, asi que se pone a mano en
// la base local del servidor de pruebas (nunca en la de produccion):
//
//   npx wrangler pages dev public --port 8799 --persist-to .wrangler/estado-eventos
//   node tests/e2e/mis-eventos.mjs http://127.0.0.1:8799
//
// ESTADO_WRANGLER indica otra carpeta de estado si no es esa. Crea sus
// propios eventos y los archiva al final.

import { readFileSync, readdirSync } from "node:fs";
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
    async pedir(ruta, { metodo = "GET", cuerpo = null, participante = null } = {}) {
      const cabeceras = {};
      if (cuerpo) cabeceras["Content-Type"] = "application/json";
      if (token) cabeceras.Authorization = `Bearer ${token}`;
      if (participante) cabeceras["X-Participante"] = participante;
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

// Pone el email de contacto de unos participantes en la base local.
function ponerEmails(pares) {
  const estado = process.env.ESTADO_WRANGLER || fileURLToPath(new URL("../../.wrangler/estado-eventos", import.meta.url));
  const dir = `${estado}/v3/d1/miniflare-D1DatabaseObject/`;
  for (const nombre of readdirSync(dir).filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")) {
    const db = new DatabaseSync(dir + nombre);
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      if (!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'evt_participantes_contacto'").get()) continue;
      const insertar = db.prepare(
        `INSERT INTO evt_participantes_contacto (participante_id, email) VALUES (?, ?)
           ON CONFLICT (participante_id) DO UPDATE SET email = excluded.email`
      );
      for (const [id, email] of pares) insertar.run(id, email);
      return;
    } finally {
      db.close();
    }
  }
  throw new Error("No encuentro la base local con evt_participantes_contacto (usa ESTADO_WRANGLER)");
}

async function main() {
  console.log(`\nMis eventos con un solo enlace contra ${BASE}\n`);
  const vars = leerDevVars();
  const admin = crearCliente();
  const login = await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD } });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  const sufijo = Date.now().toString(36);
  const eventos = [];
  try {
    // --- 1. Dos eventos con los mismos jugadores ---------------------------------
    console.log("\n1. Viernes y sabado con los mismos jugadores");
    const crear = async (nombre, fecha) => {
      const r = await admin.pedir("/api/evento/admin/eventos", { metodo: "POST", cuerpo: { nombre, fecha, rondas_suizas: 3 } });
      const id = r.datos.id || r.datos.evento?.id;
      eventos.push(id);
      return id;
    };
    const viernes = await crear(`Viernes ${sufijo}`, "2026-12-18");
    const sabado = await crear(`Sabado ${sufijo}`, "2026-12-19");
    comprobar(viernes && sabado, "se crean los dos eventos");

    const alta = async (eventoId, nombre) => {
      const r = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre } });
      return { id: r.datos.id, token: tokenDeEnlace(r.datos.enlace) };
    };
    const lauV = await alta(viernes, `Lau ${sufijo}`);
    const pepV = await alta(viernes, `Pepe ${sufijo}`);
    const anaV = await alta(viernes, `Ana ${sufijo}`);
    const beaV = await alta(viernes, `Bea ${sufijo}`);
    const lauS = await alta(sabado, `Lau ${sufijo}`);
    const otroS = await alta(sabado, `Otro ${sufijo}`);
    ponerEmails([
      [lauV.id, `lau.${sufijo}@example.com`],
      [lauS.id, ` LAU.${sufijo}@Example.com `],
      [pepV.id, `pepe.${sufijo}@example.com`],
      [otroS.id, `otro.${sufijo}@example.com`],
    ]);
    comprobar(lauV.token && lauS.token && otroS.token, "cada uno tiene su enlace en cada evento");

    // Solo tiene el enlace del sabado (el que se mando por WhatsApp).
    const lau = crearCliente(lauS.token);

    // El generador de retratos se vincula una vez y atiende a los dos eventos.
    const codigoGen = (await admin.pedir("/api/evento/admin/retratos/vincular", { metodo: "POST", cuerpo: { evento_id: viernes } })).datos.codigo;
    const latido = await crearCliente(codigoGen).pedir("/api/evento/generador/latido", { metodo: "POST", cuerpo: { comfyui: "listo" } });
    const ids = (latido.datos.eventos || []).map((e) => e.id);
    comprobar(latido.estado === 200 && ids.includes(viernes) && ids.includes(sabado), "un solo codigo del generador sirve para los dos eventos");

    // --- 2. El menu ------------------------------------------------------------
    console.log("\n2. El menu de eventos");
    let menu = await lau.pedir("/api/evento/mis-eventos");
    comprobar(menu.estado === 200 && menu.datos.eventos.length === 2, "con el enlace del sabado ve sus dos eventos (mismo email, aunque cambien mayusculas y espacios)");
    comprobar(menu.datos.eventos.find((e) => e.propio)?.participante_id === lauS.id, "sabe cual es el de su enlace");
    comprobar(menu.datos.sugerido === lauS.id, "sin nada en juego, sugiere el de su enlace");
    const menuOtro = await crearCliente(otroS.token).pedir("/api/evento/mis-eventos");
    comprobar(menuOtro.datos.eventos.length === 1, "quien no esta en el otro evento solo ve el suyo");

    // Alta a mano con el mismo telefono que puso la organizacion en el otro evento.
    await admin.pedir(`/api/evento/admin/participantes/${pepV.id}`, { metodo: "PATCH", cuerpo: { telefono: "+34 600 900 900" } });
    const pepS = (await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: sabado, nombre: `Pepe ${sufijo}`, telefono: "600900900" } })).datos;
    const menuPepe = await crearCliente(tokenDeEnlace(pepS.enlace)).pedir("/api/evento/mis-eventos");
    comprobar(menuPepe.datos.eventos.length === 2, "con el mismo telefono (puesto por la organizacion) tambien ve sus dos eventos");

    // Alta a mano con email, y email anadido despues en la ficha.
    const malEmail = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: sabado, nombre: `Mal ${sufijo}`, email: "no-es-un-email" } });
    comprobar(malEmail.estado === 400, "el alta rechaza un email que no lo es");
    const anaS = (await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: sabado, nombre: `Ana ${sufijo}`, email: `Ana.${sufijo}@example.com` } })).datos;
    const anaCliente = crearCliente(tokenDeEnlace(anaS.enlace));
    comprobar((await anaCliente.pedir("/api/evento/mis-eventos")).datos.eventos.length === 1, "sin email en el otro evento, todavia no se unen");
    await admin.pedir(`/api/evento/admin/participantes/${anaV.id}`, { metodo: "PATCH", cuerpo: { email: ` ana.${sufijo}@EXAMPLE.com` } });
    comprobar((await anaCliente.pedir("/api/evento/mis-eventos")).datos.eventos.length === 2, "al ponerle el email en la ficha del otro evento, ve los dos");

    // Un telefono puesto desde el listado publico no une: cualquiera puede escribirlo.
    const compartido = await admin.pedir("/api/evento/admin/listado", { metodo: "POST", cuerpo: { evento_id: sabado, accion: "compartir" } });
    const puesto = await crearCliente().pedir("/api/evento/listado", { metodo: "POST", cuerpo: { c: compartido.datos.codigo, participante_id: otroS.id, telefono: "+34 600 900 900" } });
    comprobar(puesto.estado === 200, "alguien pone desde el listado el telefono de Pepe en la ficha de Otro");
    comprobar((await crearCliente(otroS.token).pedir("/api/evento/mis-eventos")).datos.eventos.length === 1, "y aun asi Otro no ve los eventos de Pepe");
    await admin.pedir(`/api/evento/admin/participantes/${otroS.id}`, { metodo: "PATCH", cuerpo: { telefono: null } });

    // --- 3. Mirar el viernes con el enlace del sabado ---------------------------
    console.log("\n3. Mirar y jugar el viernes con el enlace del sabado");
    await admin.pedir(`/api/evento/admin/eventos/${viernes}`, { metodo: "PATCH", cuerpo: { estado: "inscripcion" } });
    const ronda = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: viernes } });
    const rondaId = ronda.datos.ronda_id;
    await admin.pedir(`/api/evento/admin/rondas/${rondaId}/publicar`, { metodo: "POST", cuerpo: { confirmado: true } });
    await admin.pedir(`/api/evento/admin/rondas/${rondaId}/reloj`, { metodo: "POST", cuerpo: { accion: "iniciar" } });
    const mesas = ronda.datos.emparejamientos || [];
    comprobar(mesas.length === 2, "se publica la ronda 1 del viernes");
    await admin.pedir(`/api/evento/admin/eventos/${viernes}`, { metodo: "PATCH", cuerpo: { estado: "en_curso" } });

    menu = await lau.pedir("/api/evento/mis-eventos");
    comprobar(menu.datos.sugerido === lauV.id, "con el viernes en juego, sugiere el viernes");

    let estado = await lau.pedir("/api/evento/mi-estado", { participante: lauV.id });
    comprobar(estado.estado === 200 && estado.datos.participante.id === lauV.id && estado.datos.evento.id === viernes, "con X-Participante ve su pagina del viernes");
    estado = await lau.pedir("/api/evento/mi-estado");
    comprobar(estado.datos.evento.id === sabado, "sin la cabecera, la del sabado");
    const intruso = await crearCliente(otroS.token).pedir("/api/evento/mi-estado", { participante: lauV.id });
    comprobar(intruso.datos.participante.id === otroS.id, "otro jugador no puede mirar la pagina de Lau poniendo su id");
    const inventado = await lau.pedir("/api/evento/mi-estado", { participante: "no-existe" });
    comprobar(inventado.datos.participante.id === lauS.id, "un id que no es suyo se ignora");

    const tokens = new Map([[lauV.id, lauV.token], [pepV.id, pepV.token], [anaV.id, anaV.token], [beaV.id, beaV.token]]);
    for (const m of mesas) {
      // Lau comunica desde el enlace del sabado; los demas, con el suyo.
      const quien = m.jugadorA === lauV.id || m.jugadorB === lauV.id ? lauV.id : m.jugadorA;
      const rival = quien === m.jugadorA ? m.jugadorB : m.jugadorA;
      const cliente = quien === lauV.id ? lau : crearCliente(tokens.get(quien));
      const enviado = await cliente.pedir("/api/evento/resultado", {
        metodo: "POST",
        cuerpo: { juegos_mios: 2, juegos_rival: 1, clave_idempotencia: `mis-eventos:${sufijo}:${m.mesa}` },
        participante: quien === lauV.id ? lauV.id : null,
      });
      if (quien === lauV.id) comprobar(enviado.estado === 201, "Lau comunica su resultado del viernes con el enlace del sabado");
      const conf = await crearCliente(tokens.get(rival)).pedir("/api/evento/resultado/confirmar", {
        metodo: "POST",
        cuerpo: { propuesta_id: enviado.datos.propuesta_id, confirmar: true },
      });
      if (quien === lauV.id) comprobar(conf.estado === 200, "y su rival lo confirma");
    }

    // --- 4. Historial ----------------------------------------------------------
    console.log("\n4. Historial del viernes");
    const h = await lau.pedir("/api/evento/historial", { participante: lauV.id });
    comprobar(h.estado === 200 && h.datos.evento.id === viernes, "el historial es del evento elegido");
    const mia = h.datos.mis_partidas[0];
    comprobar(h.datos.mis_partidas.length === 1 && mia.desenlace === "victoria" && mia.mis_juegos === 2 && mia.juegos_rival === 1 && mia.rival, "ve su partida: rival, 2-1 y victoria");
    comprobar(h.datos.rondas.length === 1 && h.datos.rondas[0]?.mesas.length === 2 && h.datos.rondas[0].mesas.filter((x) => x.soy_yo).length === 1, "ve todas las mesas de la ronda, con la suya marcada");
    comprobar((h.datos.rondas[0]?.mesas || []).length > 0 && h.datos.rondas[0].mesas.every((x) => x.resultado && x.resultado.estado === "confirmado"), "con la clasificacion visible, tambien los resultados de las demas mesas");
    const yo = (h.datos.clasificacion || []).find((f) => f.soy_yo);
    comprobar(h.datos.clasificacion?.length === 4 && yo && yo.puntos === 3 && yo.victorias === 1, "y la clasificacion con sus puntos");
    const hSabado = await lau.pedir("/api/evento/historial");
    comprobar(hSabado.datos.evento.id === sabado && hSabado.datos.rondas.length === 0 && hSabado.datos.mis_partidas.length === 0, "el sabado, sin rondas todavia, no tiene historial");

    // --- 5. Evento terminado ------------------------------------------------------
    console.log("\n5. El viernes terminado");
    await admin.pedir(`/api/evento/admin/eventos/${viernes}`, { metodo: "PATCH", cuerpo: { estado: "finalizado" } });
    const fin = await lau.pedir("/api/evento/historial", { participante: lauV.id });
    comprobar(fin.datos.terminado === true && fin.datos.mis_partidas.length === 1 && fin.datos.clasificacion?.length === 4, "terminado, sigue viendo sus partidas y la clasificacion final con puntos");
    menu = await lau.pedir("/api/evento/mis-eventos");
    comprobar(menu.datos.eventos.find((e) => e.evento_id === viernes)?.estado === "finalizado" && menu.datos.sugerido === lauS.id, "el menu lo marca terminado y vuelve a sugerir el sabado");
  } finally {
    for (const id of eventos) if (id) await admin.pedir(`/api/evento/admin/eventos/${id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
  }
  console.log(`\n${pasos - fallos}/${pasos} comprobaciones correctas`);
  if (fallos) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
