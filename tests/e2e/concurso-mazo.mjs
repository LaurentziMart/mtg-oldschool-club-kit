// Concurso de mazo original, de extremo a extremo contra el servidor local.
//
// Verifica:
//   - Los enlaces de jugador nuevos son cortos y dan acceso; uno inventado no.
//   - Sin activarlo, el jugador no ve el concurso ni puede apuntarse.
//   - Con el plazo abierto se apunta, sube hasta 4 fotos, las borra y cambia el
//     nombre del mazo; nadie ve las fotos de otro jugador.
//   - La organizacion ve la galeria (solo con sesion) y vota: un voto por
//     nombre, que se puede cambiar o quitar.
//   - Pasada la fecha limite no se admite ningun cambio de los jugadores.
//
// Crea su propio evento y lo archiva al final.
//
// Uso:  node tests/e2e/concurso-mazo.mjs [url]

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

function mismosBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

async function main() {
  console.log(`\nConcurso de mazo original contra ${BASE}\n`);
  const vars = leerDevVars();
  const admin = crearCliente();
  const publico = crearCliente();
  const login = await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD } });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  const sufijo = Date.now().toString(36);
  let eventoId = null;
  const configurar = (activo, limite) =>
    admin.pedir("/api/evento/admin/concurso", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "configurar", activo, limite } });
  const votar = (votante, participante_id) =>
    admin.pedir("/api/evento/admin/concurso", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "votar", votante, participante_id } });
  const votosDe = (datos, id) => datos.mazos.find((m) => m.participante_id === id)?.votos || [];
  try {
    // --- 1. Evento y jugadores -------------------------------------------------
    console.log("\n1. Evento y jugadores");
    const evento = await admin.pedir("/api/evento/admin/eventos", { metodo: "POST", cuerpo: { nombre: `Prueba concurso ${sufijo}` } });
    eventoId = evento.datos.id || evento.datos.evento?.id;
    if (!comprobar(evento.estado === 201 && eventoId, "se crea el evento")) return;
    const alta = async (nombre) =>
      (await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre: `${nombre} ${sufijo}` } })).datos;
    const altaAna = await alta("Ana Concurso");
    const altaBea = await alta("Bea Concurso");
    const altaCio = await alta("Cio Concurso");
    comprobar(
      [altaAna, altaBea, altaCio].every((a) => /\/evento\/#t=[A-Za-z0-9_-]{22}$/.test(a.enlace || "")),
      "los enlaces de jugador son cortos (22 caracteres aleatorios)"
    );
    const ana = crearCliente(tokenDeEnlace(altaAna.enlace));
    const bea = crearCliente(tokenDeEnlace(altaBea.enlace));
    const cio = crearCliente(tokenDeEnlace(altaCio.enlace));
    comprobar((await ana.pedir("/api/evento/mi-estado")).estado === 200, "el enlace corto da acceso a su pantalla");
    comprobar((await crearCliente("A".repeat(22)).pedir("/api/evento/mi-estado")).estado === 401, "un token inventado no entra");

    // --- 2. Sin concurso activo ------------------------------------------------
    console.log("\n2. Sin concurso");
    let estado = await ana.pedir("/api/evento/mi-estado");
    comprobar(estado.datos.concurso === null, "sin activarlo, el jugador no ve el concurso");
    comprobar((await ana.pedir("/api/evento/mi-concurso", { metodo: "POST", cuerpo: { accion: "apuntarme" } })).estado === 409, "y no puede apuntarse");

    // --- 3. Activarlo ----------------------------------------------------------
    console.log("\n3. Activar el concurso");
    const limite = new Date(Date.now() + 3600 * 1000).toISOString();
    const conf = await configurar(true, limite);
    comprobar(conf.estado === 200 && conf.datos.config?.activo === true && conf.datos.abierto === true, "la mesa de control lo activa con fecha limite");
    const sinSesion = await publico.pedir("/api/evento/admin/concurso", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "configurar", activo: false } });
    comprobar(sinSesion.estado === 401, "sin sesion de organizador no se configura");
    estado = await ana.pedir("/api/evento/mi-estado");
    comprobar(
      estado.datos.concurso?.abierto === true && estado.datos.concurso.inscrito === false && estado.datos.concurso.limite === limite,
      "el jugador ve el concurso abierto con su fecha limite"
    );

    // --- 4. Apuntarse y subir fotos --------------------------------------------
    console.log("\n4. Apuntarse y subir fotos");
    comprobar((await ana.pedir("/api/evento/mi-concurso", { metodo: "POST", binario: FOTO })).estado === 409, "sin apuntarse no se suben fotos");
    const apuntada = await ana.pedir("/api/evento/mi-concurso", { metodo: "POST", cuerpo: { accion: "apuntarme", nombre_mazo: "Cuervos de Ith" } });
    comprobar(
      apuntada.estado === 200 && apuntada.datos.concurso?.inscrito === true && apuntada.datos.concurso.nombre_mazo === "Cuervos de Ith",
      "se apunta con el nombre del mazo"
    );
    comprobar((await ana.pedir("/api/evento/mi-concurso", { metodo: "POST", binario: new Uint8Array([1, 2, 3]) })).estado === 400, "rechaza bytes que no son una imagen");
    comprobar((await publico.pedir("/api/evento/mi-concurso", { metodo: "POST", binario: FOTO })).estado === 401, "sin token no se sube nada");
    const ids = [];
    for (let i = 0; i < 4; i++) {
      const r = await ana.pedir("/api/evento/mi-concurso", { metodo: "POST", binario: FOTO });
      if (r.estado === 200 && r.datos.id) ids.push(r.datos.id);
    }
    comprobar(ids.length === 4, "sube cuatro fotos");
    comprobar((await ana.pedir("/api/evento/mi-concurso", { metodo: "POST", binario: FOTO })).estado === 409, "la quinta se rechaza");
    const propia = await ana.pedir(`/api/evento/mi-concurso/${ids[0]}`);
    comprobar(propia.estado === 200 && mismosBytes(propia.bytes, new Uint8Array(FOTO)), "ve su foto");
    comprobar((await bea.pedir(`/api/evento/mi-concurso/${ids[0]}`)).estado === 404, "otro jugador no puede verla");
    comprobar((await bea.pedir(`/api/evento/mi-concurso/${ids[0]}`, { metodo: "DELETE" })).estado === 404, "ni borrarla");
    comprobar((await ana.pedir(`/api/evento/mi-concurso/${ids[3]}`, { metodo: "DELETE" })).estado === 200, "borra una de las suyas");
    estado = await ana.pedir("/api/evento/mi-estado");
    comprobar(estado.datos.concurso.fotos.length === 3, "su pantalla ve sus tres fotos");
    const renombrada = await ana.pedir("/api/evento/mi-concurso", { metodo: "POST", cuerpo: { accion: "apuntarme", nombre_mazo: "Cuervos de Ith II" } });
    comprobar(
      renombrada.datos.concurso?.nombre_mazo === "Cuervos de Ith II" && renombrada.datos.concurso.fotos.length === 3,
      "cambia el nombre sin perder las fotos"
    );
    await bea.pedir("/api/evento/mi-concurso", { metodo: "POST", cuerpo: { accion: "apuntarme", nombre_mazo: "Bolas" } });
    comprobar((await bea.pedir("/api/evento/mi-concurso", { metodo: "POST", binario: FOTO })).estado === 200, "otro jugador se apunta y sube la suya");
    const deBea = await bea.pedir("/api/evento/mi-estado");
    comprobar(JSON.stringify(deBea.datos).indexOf("Cuervos") === -1 && deBea.datos.concurso.fotos.length === 1, "un jugador no ve nada de los demas");

    // --- 5. Galeria y votos de la organizacion ---------------------------------
    console.log("\n5. Galeria y votos");
    let panel = await admin.pedir(`/api/evento/admin/concurso?evento_id=${eventoId}`);
    comprobar(panel.estado === 200 && panel.datos.mazos.length === 2, "la mesa de control ve los dos mazos");
    const mazoAna = panel.datos.mazos.find((m) => m.nombre_mazo === "Cuervos de Ith II");
    const idAna = mazoAna?.participante_id;
    const idBea = panel.datos.mazos.find((m) => m.nombre_mazo === "Bolas")?.participante_id;
    comprobar(mazoAna && mazoAna.fotos.length === 3, "con sus fotos");
    comprobar((await publico.pedir(`/api/evento/admin/concurso?evento_id=${eventoId}`)).estado === 401, "sin sesion de organizador no se ve la galeria");
    const img = await admin.pedir(`/api/evento/admin/concurso/imagen?evento_id=${eventoId}&id=${ids[0]}`);
    comprobar(img.estado === 200 && img.bytes?.length === FOTO.length, "ve cada imagen");
    comprobar((await publico.pedir(`/api/evento/admin/concurso/imagen?evento_id=${eventoId}&id=${ids[0]}`)).estado === 401, "la imagen no se sirve sin sesion");

    comprobar((await votar("", idAna)).estado === 400, "votar exige nombre");
    comprobar((await votar("Org1", "no-existe")).estado === 404, "solo se vota un mazo del concurso");
    await votar("Org1", idAna);
    await votar("Org2", idBea);
    const cambio = await votar("Org2", idAna);
    comprobar(
      cambio.estado === 200 && votosDe(cambio.datos, idAna).length === 2 && votosDe(cambio.datos, idBea).length === 0,
      "un voto por organizador: votar otro mazo lo cambia"
    );
    const quitado = await admin.pedir("/api/evento/admin/concurso", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "quitar_voto", votante: "Org1" } });
    comprobar(JSON.stringify(votosDe(quitado.datos, idAna)) === JSON.stringify(["Org2"]), "un organizador quita su voto");

    // --- 6. Retirarse -----------------------------------------------------------
    console.log("\n6. Retirarse");
    await votar("Org3", idBea);
    const retirada = await bea.pedir("/api/evento/mi-concurso", { metodo: "POST", cuerpo: { accion: "retirarme" } });
    comprobar(
      retirada.estado === 200 && retirada.datos.concurso.inscrito === false && retirada.datos.concurso.fotos.length === 0,
      "el jugador se retira y se borran sus fotos"
    );
    panel = await admin.pedir(`/api/evento/admin/concurso?evento_id=${eventoId}`);
    comprobar(panel.datos.mazos.length === 1 && !panel.datos.votos.some((v) => v.votante === "Org3"), "desaparece de la galeria con sus votos");

    // --- 7. Fin del plazo -------------------------------------------------------
    console.log("\n7. Fin del plazo");
    await configurar(true, new Date(Date.now() - 1000).toISOString());
    estado = await ana.pedir("/api/evento/mi-estado");
    comprobar(estado.datos.concurso?.abierto === false && estado.datos.concurso.fotos.length === 3, "el jugador ve el plazo cerrado y sus fotos");
    comprobar((await ana.pedir("/api/evento/mi-concurso", { metodo: "POST", binario: FOTO })).estado === 409, "ya no se suben fotos");
    comprobar((await ana.pedir(`/api/evento/mi-concurso/${ids[0]}`, { metodo: "DELETE" })).estado === 409, "ni se borran");
    comprobar((await cio.pedir("/api/evento/mi-concurso", { metodo: "POST", cuerpo: { accion: "apuntarme" } })).estado === 409, "ni se apunta nadie");
    comprobar((await ana.pedir("/api/evento/mi-concurso", { metodo: "POST", cuerpo: { accion: "retirarme" } })).estado === 409, "ni se retira");
    panel = await admin.pedir(`/api/evento/admin/concurso?evento_id=${eventoId}`);
    comprobar(panel.datos.abierto === false && panel.datos.mazos[0].fotos.length === 3, "la organizacion sigue viendo las fotos");
    comprobar((await votar("Org1", idAna)).estado === 200, "y puede votar con el plazo cerrado");

    await configurar(false, null);
    estado = await ana.pedir("/api/evento/mi-estado");
    comprobar(estado.datos.concurso === null, "desactivado, el jugador deja de verlo");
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
