// Listado de inscritos para los jugadores, de extremo a extremo contra el
// servidor local: compartirlo, verlo con el codigo, poner un telefono solo si
// falta, la marca en la mesa de control y cambiar o apagar el enlace.
//
// Crea su propio evento y lo archiva al final.
//
// Uso:  node tests/e2e/listado-jugadores.mjs [url]

import { readFileSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:8788";
const FOTO = readFileSync(new URL("../fixtures/foto-prueba.jpg", import.meta.url));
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
    async pedir(ruta, { metodo = "GET", cuerpo = null, binario = null, tipo = null } = {}) {
      const cabeceras = {};
      if (cuerpo) cabeceras["Content-Type"] = "application/json";
      if (binario) cabeceras["Content-Type"] = tipo || "image/jpeg";
      if (token) cabeceras.Authorization = `Bearer ${token}`;
      if (cookies.size > 0) cabeceras.Cookie = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
      const r = await fetch(`${BASE}${ruta}`, { method: metodo, headers: cabeceras, body: binario || (cuerpo ? JSON.stringify(cuerpo) : undefined) });
      for (const [nombre, valor] of r.headers) {
        if (nombre.toLowerCase() !== "set-cookie") continue;
        for (const trozo of valor.split(/,(?=[^;]+=)/)) {
          const par = trozo.trim().split(";")[0];
          const i = par.indexOf("=");
          if (i > 0) cookies.set(par.slice(0, i), par.slice(i + 1));
        }
      }
      const tipoRespuesta = r.headers.get("Content-Type") || "";
      if (tipoRespuesta.startsWith("image/")) return { estado: r.status, bytes: new Uint8Array(await r.arrayBuffer()), tipo: tipoRespuesta };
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

async function main() {
  console.log(`\nListado para los jugadores contra ${BASE}\n`);
  const vars = leerDevVars();
  const admin = crearCliente();
  const publico = crearCliente();
  const login = await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD } });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  const sufijo = Date.now().toString(36);
  let eventoId = null;
  const listado = (accion) => admin.pedir("/api/evento/admin/listado", { metodo: "POST", cuerpo: { evento_id: eventoId, accion } });
  const ver = (c) => publico.pedir(`/api/evento/listado?c=${encodeURIComponent(c)}`);
  const poner = (c, participante_id, telefono) => publico.pedir("/api/evento/listado", { metodo: "POST", cuerpo: { c, participante_id, telefono } });
  try {
    // --- 1. Evento y jugadores -------------------------------------------------
    console.log("\n1. Evento y jugadores");
    const evento = await admin.pedir("/api/evento/admin/eventos", { metodo: "POST", cuerpo: { nombre: `Prueba listado ${sufijo}` } });
    eventoId = evento.datos.id || evento.datos.evento?.id;
    if (!comprobar(evento.estado === 201 && eventoId, "se crea el evento")) return;
    const alta = async (cuerpo) => (await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, ...cuerpo } })).datos;
    const ana = await alta({ nombre: `Ana Lista ${sufijo}`, telefono: "600111222" });
    const bea = await alta({ nombre: `Bea Lista ${sufijo}`, alias: "Bea la Azul" });
    const cio = await alta({ nombre: `Cio Lista ${sufijo}` });
    const idDe = (a) => a.id || a.participante?.id;
    comprobar(idDe(ana) && idDe(bea) && idDe(cio), "se inscriben tres jugadores, uno con telefono");

    // --- 2. Compartir ----------------------------------------------------------
    console.log("\n2. Compartir el listado");
    let conf = await admin.pedir(`/api/evento/admin/listado?evento_id=${eventoId}`);
    comprobar(conf.estado === 200 && conf.datos.activo === false, "al principio no se comparte");
    comprobar((await publico.pedir(`/api/evento/admin/listado?evento_id=${eventoId}`)).estado === 401, "sin sesion de organizador no se ve la configuracion");
    comprobar((await ver("x".repeat(22))).estado === 404, "un codigo inventado no ve nada");
    conf = await listado("compartir");
    const codigo = conf.datos.codigo;
    comprobar(conf.estado === 200 && conf.datos.activo === true && /^[A-Za-z0-9_-]{22}$/.test(codigo || ""), "se comparte con un codigo aleatorio");
    const otraVez = await listado("compartir");
    comprobar(otraVez.datos.codigo === codigo, "compartir otra vez mantiene el mismo enlace");

    // --- 3. Lo que ve un jugador -----------------------------------------------
    console.log("\n3. Lo que ve un jugador");
    let vista = await ver(codigo);
    comprobar(vista.estado === 200 && vista.datos.participantes.length === 3 && vista.datos.evento.nombre === `Prueba listado ${sufijo}`, "ve los tres inscritos");
    const fila = (v, a) => v.datos.participantes.find((p) => p.id === idDe(a));
    comprobar(fila(vista, ana).tiene_telefono === true && fila(vista, bea).tiene_telefono === false, "sabe a quien le falta el telefono");
    comprobar(fila(vista, bea).nombre === `Bea la Azul (Bea Lista ${sufijo})`, "sale el alias con el nombre");
    comprobar(!/600111222|34600/.test(JSON.stringify(vista.datos)), "nunca se ensena un telefono");

    // --- 4. Poner el telefono --------------------------------------------------
    console.log("\n4. Poner el telefono");
    comprobar((await poner(codigo, idDe(bea), "+34 123")).estado === 400, "rechaza un telefono que no lo parece");
    comprobar((await poner(codigo, idDe(bea), "600 333 444")).estado === 400, "exige el prefijo del pais");
    comprobar((await poner("y".repeat(22), idDe(bea), "+34 600333444")).estado === 404, "con otro codigo no se guarda");
    comprobar((await poner(codigo, "no-existe", "+34 600333444")).estado === 404, "ni para alguien que no esta en la lista");
    const puesto = await poner(codigo, idDe(bea), "+34 600 333 444");
    comprobar(puesto.estado === 200, "el jugador pone su telefono");
    vista = await ver(codigo);
    comprobar(fila(vista, bea).tiene_telefono === true, "el listado lo marca como recibido");
    const cambiado = await poner(codigo, idDe(cio), "0045 12 34 56 78");
    comprobar(cambiado.estado === 200, "admite un numero danes con 00");
    comprobar((await poner(codigo, idDe(cio), "+49 151 2345 6789")).estado === 200, "y el jugador puede cambiarlo despues");

    let panel = await admin.pedir(`/api/evento/admin/participantes?evento_id=${eventoId}`);
    const enPanel = (a) => panel.datos.participantes.find((p) => p.id === idDe(a));
    comprobar(enPanel(bea).telefono === "34600333444" && Number(enPanel(bea).telefono_del_jugador) === 1, "la mesa de control lo ve, marcado como puesto por el jugador");
    comprobar(!Number(enPanel(ana).telefono_del_jugador), "el que puso la organizacion no lleva esa marca");
    comprobar(enPanel(cio).telefono === "4915123456789" && Number(enPanel(cio).telefono_del_jugador) === 1, "el cambiado tambien se marca, con el numero nuevo");
    await admin.pedir(`/api/evento/admin/participantes/${idDe(bea)}`, { metodo: "PATCH", cuerpo: { telefono: "600555666" } });
    panel = await admin.pedir(`/api/evento/admin/participantes?evento_id=${eventoId}`);
    comprobar(enPanel(bea).telefono === "34600555666" && !Number(enPanel(bea).telefono_del_jugador), "si la organizacion lo corrige, deja de estar marcado");

    // --- 5. Cambiar el enlace y dejar de compartir ------------------------------
    console.log("\n5. Cambiar el enlace y dejar de compartir");
    const nuevo = await listado("nuevo_enlace");
    comprobar(nuevo.datos.codigo && nuevo.datos.codigo !== codigo, "se crea un enlace nuevo");
    comprobar((await ver(codigo)).estado === 404 && (await ver(nuevo.datos.codigo)).estado === 200, "el anterior deja de valer y el nuevo funciona");
    await listado("dejar");
    comprobar((await ver(nuevo.datos.codigo)).estado === 404, "al dejar de compartir nadie lo ve");
    comprobar((await poner(nuevo.datos.codigo, idDe(cio), "+34 600777888")).estado === 404, "ni se puede poner un telefono");
  } finally {
    if (eventoId) await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
  }
  console.log(`\n${pasos - fallos}/${pasos} comprobaciones correctas`);
  if (fallos) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
