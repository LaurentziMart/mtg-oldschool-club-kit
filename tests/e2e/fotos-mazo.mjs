// Fotos de los mazos: el jugador las sube y, terminado el evento, la mesa de
// control las pasa a la galeria de la web. De extremo a extremo contra el
// servidor local.
//
// Verifica:
//   - Subir exige consentimiento y un JPEG valido; hay un maximo por jugador.
//   - Cada jugador ve solo sus fotos; puede borrar las que no estan publicadas.
//   - La mesa de control las ve, oculta las que no quiere publicar, y no puede
//     pasarlas a la galeria hasta que el evento termina.
//   - Al publicar se crea la galeria del evento en la web con el pie de cada
//     jugador, la imagen se sirve igual, y repetir no duplica nada.
//
// Como inscritos-web-y-fotos, NO archiva los eventos que haya en la base local:
// crea el suyo, lo archiva al final y borra la galeria que crea en la web.
//
// Uso:  node tests/e2e/fotos-mazo.mjs [url]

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
  console.log(`\nFotos de los mazos contra ${BASE}\n`);
  const vars = leerDevVars();
  const admin = crearCliente();
  const publico = crearCliente();
  const login = await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD } });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  const sufijo = Date.now().toString(36);
  let eventoId = null;
  let galeriaId = null;
  try {
    // --- 1. Evento y dos jugadores con acceso ----------------------------------
    console.log("\n1. Evento y jugadores");
    const evento = await admin.pedir("/api/evento/admin/eventos", { metodo: "POST", cuerpo: { nombre: `Prueba mazos ${sufijo}` } });
    eventoId = evento.datos.id || evento.datos.evento?.id;
    if (!comprobar(evento.estado === 201 && eventoId, "se crea el evento")) return;
    const altaAna = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre: `Ana Mazo ${sufijo}`, alias: "Ana la Roja", telefono: "600112233" } });
    const altaBea = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre: `Bea Mazo ${sufijo}`, telefono: "600445566" } });
    if (!comprobar(altaAna.estado === 201 && altaBea.estado === 201 && altaAna.datos.enlace && altaBea.datos.enlace, "se inscriben dos jugadores con su enlace")) return;
    const ana = crearCliente(tokenDeEnlace(altaAna.datos.enlace));
    const bea = crearCliente(tokenDeEnlace(altaBea.datos.enlace));

    // --- 2. Subir ----------------------------------------------------------------
    console.log("\n2. El jugador sube fotos de su mazo");
    let mias = await ana.pedir("/api/evento/mis-mazos");
    comprobar(mias.estado === 200 && mias.datos.fotos.length === 0 && mias.datos.maximo === 4, "al principio no tiene fotos y el maximo es 4");
    const sinConsentir = await ana.pedir("/api/evento/mis-mazos", { metodo: "POST", binario: FOTO });
    comprobar(sinConsentir.estado === 400, "sin aceptar la publicacion no se sube");
    const noJpeg = await ana.pedir("/api/evento/mis-mazos?consiento=1", { metodo: "POST", binario: FOTO, tipo: "image/png" });
    comprobar(noJpeg.estado === 415, "solo admite image/jpeg");
    const basura = await ana.pedir("/api/evento/mis-mazos?consiento=1", { metodo: "POST", binario: new Uint8Array([1, 2, 3, 4]) });
    comprobar(basura.estado === 400, "rechaza bytes que no son una imagen");
    const sinToken = await publico.pedir("/api/evento/mis-mazos?consiento=1", { metodo: "POST", binario: FOTO });
    comprobar(sinToken.estado === 401, "sin token no se sube nada");

    const ids = [];
    for (const pie of ["Mono Black", "", "Erhnam Geddon", "Zoo"]) {
      const r = await ana.pedir(`/api/evento/mis-mazos?consiento=1&pie=${encodeURIComponent(pie)}`, { metodo: "POST", binario: FOTO });
      if (r.estado === 201) ids.push(r.datos.id);
    }
    comprobar(ids.length === 4, "sube cuatro fotos");
    const quinta = await ana.pedir("/api/evento/mis-mazos?consiento=1", { metodo: "POST", binario: FOTO });
    comprobar(quinta.estado === 409, "la quinta se rechaza");

    const imagen = await ana.pedir(`/api/evento/mis-mazos/${ids[0]}`);
    comprobar(imagen.estado === 200 && mismosBytes(imagen.bytes, new Uint8Array(FOTO)), "ve su foto tal cual la subio");
    const ajena = await bea.pedir(`/api/evento/mis-mazos/${ids[0]}`);
    comprobar(ajena.estado === 404, "otro jugador no puede ver su foto");
    const borrarAjena = await bea.pedir(`/api/evento/mis-mazos/${ids[0]}`, { metodo: "DELETE" });
    comprobar(borrarAjena.estado === 404, "ni borrarla");

    const estado = await ana.pedir("/api/evento/mi-estado");
    comprobar(estado.estado === 200 && estado.datos.fotos_mazo?.length === 4 && estado.datos.fotos_mazo[0].pie === "Mono Black", "su pantalla recibe sus fotos con el pie");

    const borrada = await ana.pedir(`/api/evento/mis-mazos/${ids[3]}`, { metodo: "DELETE" });
    mias = await ana.pedir("/api/evento/mis-mazos");
    comprobar(borrada.estado === 200 && mias.datos.fotos.length === 3, "borra una de las suyas");
    const deBea = await bea.pedir("/api/evento/mis-mazos?consiento=1&pie=Bolas", { metodo: "POST", binario: FOTO });
    comprobar(deBea.estado === 201, "el otro jugador sube la suya");

    // --- 3. Mesa de control ------------------------------------------------------
    console.log("\n3. Mesa de control");
    let panel = await admin.pedir(`/api/evento/admin/mazos?evento_id=${eventoId}`);
    comprobar(panel.estado === 200 && panel.datos.fotos.length === 4 && panel.datos.terminado === false, "ve las cuatro fotos y el evento sin terminar");
    const sinSesion = await publico.pedir(`/api/evento/admin/mazos?evento_id=${eventoId}`);
    comprobar(sinSesion.estado === 401, "sin sesion de organizador no se ven");
    const miniatura = await admin.pedir(`/api/evento/admin/mazos/imagen?evento_id=${eventoId}&id=${ids[0]}`);
    comprobar(miniatura.estado === 200 && miniatura.bytes?.length === FOTO.length, "ve cada imagen");
    const antes = await admin.pedir("/api/evento/admin/mazos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "publicar" } });
    comprobar(antes.estado === 409, "no se publica nada con el evento en marcha");
    const oculta = await admin.pedir("/api/evento/admin/mazos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ocultar", id: ids[1] } });
    comprobar(oculta.estado === 200, "oculta una foto");
    const otraVez = await admin.pedir("/api/evento/admin/mazos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ocultar", id: ids[1] } });
    comprobar(otraVez.estado === 409, "ocultarla dos veces no cambia nada");

    // --- 4. Terminar y publicar --------------------------------------------------
    console.log("\n4. Terminar el evento y publicar");
    for (const destino of ["inscripcion", "en_curso", "finalizado"]) {
      const r = await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: destino } });
      if (!comprobar(r.estado === 200, `el evento pasa a ${destino}`)) console.log("       ", JSON.stringify(r.datos).slice(0, 200));
    }
    const publicar = await admin.pedir("/api/evento/admin/mazos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "publicar" } });
    galeriaId = publicar.datos.galeria?.id || null;
    comprobar(publicar.estado === 200 && publicar.datos.publicadas === 3 && publicar.datos.restantes === 0 && galeriaId, "publica las tres no ocultas y crea la galeria");

    const web = (await publico.pedir("/api/galleries")).datos.galleries || [];
    const galeria = web.find((g) => g.id === galeriaId);
    comprobar(galeria && galeria.title === `Mazos · Prueba mazos ${sufijo}`, "la galeria aparece en la web con el nombre del evento");
    const pies = (galeria?.photos || []).map((p) => p.caption).sort();
    comprobar(
      JSON.stringify(pies) === JSON.stringify([`Mazo de Ana la Roja: Erhnam Geddon`, `Mazo de Ana la Roja: Mono Black`, `Mazo de Bea Mazo ${sufijo}: Bolas`].sort()),
      "cada foto lleva el alias (o el nombre) y el pie"
    );
    const enWeb = galeria?.photos?.[0] ? await publico.pedir(galeria.photos[0].url) : null;
    comprobar(enWeb && enWeb.estado === 200 && enWeb.bytes?.length === FOTO.length, "la imagen se sirve desde la web");

    const repetir = await admin.pedir("/api/evento/admin/mazos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "publicar" } });
    const web2 = (await publico.pedir("/api/galleries")).datos.galleries.find((g) => g.id === galeriaId);
    comprobar(repetir.estado === 200 && repetir.datos.publicadas === 0 && web2.photos.length === 3, "publicar otra vez no duplica nada");

    panel = await admin.pedir(`/api/evento/admin/mazos?evento_id=${eventoId}`);
    comprobar(panel.datos.cuentas.publicada === 3 && panel.datos.cuentas.oculta === 1 && panel.datos.galeria?.id === galeriaId, "la mesa de control ve el resultado");
    const borrarPublicada = await ana.pedir(`/api/evento/mis-mazos/${ids[0]}`, { metodo: "DELETE" });
    comprobar(borrarPublicada.estado === 409, "el jugador ya no puede borrar una foto publicada");

    // Una foto subida despues de publicar va a la misma galeria.
    const tardia = await bea.pedir("/api/evento/mis-mazos?consiento=1&pie=Tarde", { metodo: "POST", binario: FOTO });
    const tardiaPub = await admin.pedir("/api/evento/admin/mazos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "publicar" } });
    comprobar(tardia.estado === 201 && tardiaPub.datos.publicadas === 1 && tardiaPub.datos.galeria?.id === galeriaId, "una foto tardia se anade a la misma galeria");
  } finally {
    if (eventoId) await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
    if (galeriaId) await admin.pedir(`/api/galleries/${galeriaId}`, { metodo: "DELETE" });
  }

  console.log(`\n${pasos - fallos} de ${pasos} comprobaciones correctas\n`);
  process.exit(fallos ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
