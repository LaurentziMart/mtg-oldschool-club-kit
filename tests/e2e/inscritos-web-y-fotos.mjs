// Apuntados en la web, contacto y foto subida por el propio jugador, de extremo
// a extremo contra el servidor local.
//
// Verifica:
//   - La lista de apuntados sale del evento de la web enlazado, sin rechazados.
//   - Traer a alguien de esa lista lo inscribe una sola vez, guarda su email y
//     puede hacerse sin darle acceso todavia.
//   - La solicitud de la web exige telefono; al traer a alguien su ficha ya lo
//     tiene.
//   - El telefono se guarda normalizado, se valida y viaja con su QR nuevo.
//   - El jugador sube su foto solo con consentimiento, la ve, y al borrarla se
//     elimina y se retira el consentimiento.
//
// A diferencia de las otras pruebas e2e, NO archiva los eventos que haya en la
// base local: crea el suyo, lo archiva al final y borra las solicitudes de
// prueba que crea en la web. Se puede lanzar con un evento de prueba a medias.
//
// Uso:  node tests/e2e/inscritos-web-y-fotos.mjs [url]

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
  console.log(`\nApuntados en la web, contacto y fotos contra ${BASE}\n`);
  const vars = leerDevVars();
  const admin = crearCliente();
  const publico = crearCliente();
  const login = await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD } });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  // Un evento de la web con inscripciones abiertas, y otro para las pruebas cruzadas.
  const eventosWeb = (await admin.pedir("/api/events?all=1")).datos.events.filter((e) => e.published && !e.closed);
  if (!comprobar(eventosWeb.length >= 2, "hay al menos dos eventos de la web abiertos en local")) process.exit(1);
  const [web, otraWeb] = eventosWeb;

  const sufijo = Date.now().toString(36);
  const solicitudes = [];
  const cuerpoSolicitud = (nombre, phone) => ({ name: nombre, email: `${nombre.split(" ")[0].toLowerCase()}.${sufijo}@example.com`, phone });
  // Un telefono distinto por solicitud: el mismo evento ya no admite dos veces
  // el mismo telefono ni el mismo email.
  let telefonos = 44;
  const solicitar = async (evento, nombre) => {
    const r = await publico.pedir(`/api/events/${evento}/signups`, { metodo: "POST", cuerpo: cuerpoSolicitud(nombre, `+34 611 22 33 ${telefonos++}`) });
    solicitudes.push(r.datos.id);
    return r.datos.id;
  };
  const confirmada = await solicitar(web.id, `Ana Web ${sufijo}`);
  const pendiente = await solicitar(web.id, `Bruno Web ${sufijo}`);
  const rechazada = await solicitar(web.id, `Carla Web ${sufijo}`);
  const deOtroEvento = await solicitar(otraWeb.id, `Dario Web ${sufijo}`);
  await admin.pedir(`/api/signups/${confirmada}`, { metodo: "PUT", cuerpo: { status: "confirmed" } });
  await admin.pedir(`/api/signups/${rechazada}`, { metodo: "PUT", cuerpo: { status: "rejected" } });

  let eventoId = null;
  try {
    // --- 0. Solicitud con telefono ----------------------------------------------
    console.log("0. Solicitud en la web con telefono");
    const sinTelefono = await publico.pedir(`/api/events/${web.id}/signups`, { metodo: "POST", cuerpo: cuerpoSolicitud(`Sin Tel ${sufijo}`, "") });
    comprobar(sinTelefono.estado === 400, "sin telefono no se admite la solicitud");
    const telMalo = await publico.pedir(`/api/events/${web.id}/signups`, { metodo: "POST", cuerpo: cuerpoSolicitud(`Tel Malo ${sufijo}`, "12ab") });
    comprobar(telMalo.estado === 400, "un telefono sin sentido tampoco");
    const sinPrefijo = await publico.pedir(`/api/events/${web.id}/signups`, { metodo: "POST", cuerpo: cuerpoSolicitud(`Sin Prefijo ${sufijo}`, "611 22 33 44") });
    comprobar(sinPrefijo.estado === 400 && /prefijo/.test(sinPrefijo.datos.error || ""), "sin prefijo de pais tampoco");
    const enPanel = (await admin.pedir(`/api/events/${web.id}/signups`)).datos.signups.find((s) => s.id === confirmada);
    comprobar(enPanel && enPanel.phone === "34611223344", "el panel de la web ve el telefono normalizado");

    // --- 1. Enlace con la web ---------------------------------------------------
    console.log("1. Lista de apuntados en la web");
    const evento = await admin.pedir("/api/evento/admin/eventos", { metodo: "POST", cuerpo: { nombre: `Prueba apuntados web ${sufijo}`, evento_web_id: web.id } });
    eventoId = evento.datos.id;
    let lista = (await admin.pedir(`/api/evento/admin/inscritos-web?evento_id=${eventoId}`)).datos;
    const nuestros = () => lista.inscritos.filter((s) => s.nombre.endsWith(sufijo));
    comprobar(lista.evento_web && lista.evento_web.id === web.id, "el evento del torneo muestra el evento de la web enlazado");
    comprobar(nuestros().length === 2 && !nuestros().some((s) => s.signup_id === rechazada), "salen la confirmada y la pendiente, no la rechazada");
    comprobar(nuestros()[0].estado === "confirmada", "las confirmadas van primero");

    // --- 2. Traer a alguien de la lista -----------------------------------------
    console.log("\n2. Traer a alguien de la lista");
    const alta = await admin.pedir("/api/evento/admin/participantes", {
      metodo: "POST",
      cuerpo: { evento_id: eventoId, nombre: `Ana Web ${sufijo}`, signup_id: confirmada, sin_acceso: true },
    });
    comprobar(alta.estado === 201 && alta.datos.enlace === null, "se inscribe sin darle acceso todavia");
    const repetida = await admin.pedir("/api/evento/admin/participantes", {
      metodo: "POST",
      cuerpo: { evento_id: eventoId, nombre: `Ana Web Otra ${sufijo}`, signup_id: confirmada, sin_acceso: true },
    });
    comprobar(repetida.estado === 409, "la misma solicitud no se puede traer dos veces");
    const conRechazada = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre: `Carla Web ${sufijo}`, signup_id: rechazada } });
    comprobar(conRechazada.estado === 409, "una solicitud rechazada no se puede traer");
    const ajena = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre: `Dario Web ${sufijo}`, signup_id: deOtroEvento } });
    comprobar(ajena.estado === 409, "tampoco una de otro evento de la web");
    lista = (await admin.pedir(`/api/evento/admin/inscritos-web?evento_id=${eventoId}`)).datos;
    const ana = nuestros().find((s) => s.signup_id === confirmada);
    comprobar(ana && ana.enlazado === true && ana.participante_id === alta.datos.id, "en la lista queda marcada como inscrita");

    let participantes = (await admin.pedir(`/api/evento/admin/participantes?evento_id=${eventoId}`)).datos.participantes;
    let ficha = participantes.find((p) => p.id === alta.datos.id);
    comprobar(ficha && ficha.email === `ana.${sufijo}@example.com` && ficha.signup_id === confirmada, "su ficha guarda el email de la solicitud");
    comprobar(ficha && Number(ficha.tiene_acceso) === 0, "y figura sin acceso");
    comprobar(ficha && ficha.telefono === "34611223344", "y ya tiene el telefono que dejo en la web");
    comprobar(ana && ana.telefono === "34611223344", "la lista de apuntados muestra su telefono");

    // --- 3. Telefono ---------------------------------------------------------------
    console.log("\n3. Telefono de contacto");
    const mal = await admin.pedir(`/api/evento/admin/participantes/${alta.datos.id}`, { metodo: "PATCH", cuerpo: { telefono: "12ab" } });
    comprobar(mal.estado === 400, "un telefono sin sentido se rechaza");
    await admin.pedir(`/api/evento/admin/participantes/${alta.datos.id}`, { metodo: "PATCH", cuerpo: { telefono: "600 11 22 33" } });
    participantes = (await admin.pedir(`/api/evento/admin/participantes?evento_id=${eventoId}`)).datos.participantes;
    ficha = participantes.find((p) => p.id === alta.datos.id);
    comprobar(ficha.telefono === "34600112233", "se guarda normalizado para WhatsApp (34600112233)");
    const qr = await admin.pedir(`/api/evento/admin/participantes/${alta.datos.id}/token`, { metodo: "POST", cuerpo: {} });
    comprobar(qr.estado === 200 && qr.datos.telefono === "34600112233" && tokenDeEnlace(qr.datos.enlace), "al darle acceso, el QR llega con su telefono");
    const conTelefono = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre: `Elena Mostrador ${sufijo}`, telefono: "+33 6 12 34 56 78" } });
    comprobar(conTelefono.estado === 201 && conTelefono.datos.telefono === "33612345678" && conTelefono.datos.enlace, "inscribir en el mostrador con telefono lo guarda y da acceso");

    // --- 4. Foto subida por el jugador ------------------------------------------------
    console.log("\n4. Foto subida por el propio jugador");
    const jugador = crearCliente(tokenDeEnlace(qr.datos.enlace));
    let estado = (await jugador.pedir("/api/evento/mi-estado")).datos;
    comprobar(estado.foto === null, "al principio no tiene foto");
    const sinConsentir = await jugador.pedir("/api/evento/mi-foto", { metodo: "POST", binario: FOTO });
    comprobar(sinConsentir.estado === 400, "sin aceptar el consentimiento no se sube");
    const noJpeg = await jugador.pedir("/api/evento/mi-foto?consiento=1", { metodo: "POST", binario: FOTO, tipo: "image/png" });
    comprobar(noJpeg.estado === 415, "solo se acepta JPEG");
    const basura = await jugador.pedir("/api/evento/mi-foto?consiento=1", { metodo: "POST", binario: new Uint8Array([1, 2, 3, 4]) });
    comprobar(basura.estado === 400, "unos bytes que no son una foto se rechazan");
    const subida = await jugador.pedir("/api/evento/mi-foto?consiento=1", { metodo: "POST", binario: FOTO });
    comprobar(subida.estado === 201, "con consentimiento, la foto se sube");
    estado = (await jugador.pedir("/api/evento/mi-estado")).datos;
    comprobar(estado.foto === "pendiente_validacion", "su pantalla la ve pendiente de revisar");
    const vista = await jugador.pedir("/api/evento/mi-foto");
    comprobar(vista.estado === 200 && vista.bytes && Buffer.from(vista.bytes).equals(FOTO), "puede ver su propia foto, byte a byte la que subio");
    const sinToken = await crearCliente().pedir("/api/evento/mi-foto");
    comprobar(sinToken.estado === 401, "sin su token nadie puede verla");
    participantes = (await admin.pedir(`/api/evento/admin/participantes?evento_id=${eventoId}`)).datos.participantes;
    ficha = participantes.find((p) => p.id === alta.datos.id);
    comprobar(ficha.foto_estado === "pendiente_validacion" && ficha.consiente_foto === 1, "la mesa de control ve la foto y el consentimiento");
    const deAdmin = await admin.pedir(`/api/evento/admin/participantes/${alta.datos.id}/foto`);
    comprobar(deAdmin.estado === 200 && deAdmin.bytes && Buffer.from(deAdmin.bytes).equals(FOTO), "y al organizador se le sirve la misma imagen, no un texto");

    const borrado = await jugador.pedir("/api/evento/mi-foto", { metodo: "DELETE" });
    comprobar(borrado.estado === 200 && borrado.datos.borradas === 1, "el jugador puede borrar su foto");
    estado = (await jugador.pedir("/api/evento/mi-estado")).datos;
    comprobar(estado.foto === null && (await jugador.pedir("/api/evento/mi-foto")).estado === 404, "tras borrarla ya no existe");
    participantes = (await admin.pedir(`/api/evento/admin/participantes?evento_id=${eventoId}`)).datos.participantes;
    ficha = participantes.find((p) => p.id === alta.datos.id);
    comprobar(ficha.consiente_foto === 0 && !ficha.foto_id, "y se retira su consentimiento");

    // --- 5. La web del club ---------------------------------------------------------------
    console.log("\n5. La web del club");
    for (const ruta of ["/api/posts", "/api/events", "/api/galleries"]) {
      comprobar((await crearCliente().pedir(ruta)).estado === 200, `${ruta} responde 200`);
    }
  } finally {
    if (eventoId) await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
    for (const id of solicitudes) await admin.pedir(`/api/signups/${id}`, { metodo: "DELETE" });
  }

  console.log(`\n${fallos === 0 ? "TODO CORRECTO" : "HAY FALLOS"}: ${pasos - fallos}/${pasos} comprobaciones\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("Error:", e);
  process.exit(1);
});
