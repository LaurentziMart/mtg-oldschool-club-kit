// Contrato de la cola de WhatsApp, con un AGENTE FALSO en lugar de la
// extension de Chrome. No toca WhatsApp real.
//
// Verifica las garantias que importan el dia del evento:
//   - Con WhatsApp desactivado no se encola nada.
//   - Cada resultado confirmado genera UN solo mensaje, aunque se repita la
//     peticion.
//   - Un mensaje reclamado no se entrega dos veces mientras esta en curso.
//   - Un envio incierto no se reintenta solo.
//   - Si la extension muere a mitad, el mensaje vuelve tras vencer el plazo y
//     llega marcado para revisar el chat antes de reenviarlo.
//   - Modo silencioso, avisos manuales, cancelar, reenviar y desvincular.
//   - La extension se descarga desde la mesa de control, solo con sesion.
//   - El torneo sigue funcionando igual pase lo que pase con WhatsApp.
//
// Uso:  node tests/e2e/whatsapp-cola.mjs [url]

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const BASE = process.argv[2] || "http://127.0.0.1:8788";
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
      const cabeceras = { "Content-Type": "application/json" };
      if (token) cabeceras.Authorization = `Bearer ${token}`;
      if (cookies.size > 0) cabeceras.Cookie = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
      const r = await fetch(`${BASE}${ruta}`, {
        method: metodo,
        headers: cabeceras,
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      });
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
    // Descarga binaria con la misma sesion (para el ZIP de la extension).
    async bajar(ruta) {
      const cabeceras = {};
      if (cookies.size > 0) cabeceras.Cookie = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
      const r = await fetch(`${BASE}${ruta}`, { headers: cabeceras });
      return {
        estado: r.status,
        tipo: r.headers.get("content-type") || "",
        disposicion: r.headers.get("content-disposition") || "",
        bytes: Buffer.from(await r.arrayBuffer()),
      };
    },
  };
}

// Solo para la prueba de caducidad del plazo: adelanta el reloj de UN mensaje
// en la base de datos LOCAL de desarrollo, en vez de esperar tres minutos.
// Nunca toca la base de produccion.
function vencerPlazo(id) {
  // ESTADO_WRANGLER permite probar contra un servidor con su propia base local
  // (wrangler pages dev --persist-to ...), sin tocar la de desarrollo.
  const estado = process.env.ESTADO_WRANGLER || fileURLToPath(new URL("../../.wrangler/state", import.meta.url));
  const dir = `${estado}/v3/d1/miniflare-D1DatabaseObject/`;
  for (const nombre of readdirSync(dir).filter((f) => f.endsWith(".sqlite"))) {
    const db = new DatabaseSync(dir + nombre);
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      const tabla = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'evt_outbox'").get();
      if (!tabla) continue;
      const r = db.prepare("UPDATE evt_outbox SET proximo_intento_en = '2000-01-01 00:00:00' WHERE id = ?").run(id);
      if (r.changes > 0) return true;
    } finally {
      db.close();
    }
  }
  return false;
}

async function main() {
  console.log(`\nCola de WhatsApp contra ${BASE} (agente falso, sin WhatsApp real)\n`);
  const vars = leerDevVars();
  const admin = crearCliente();
  const login = await admin.pedir("/api/login", {
    metodo: "POST",
    cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD },
  });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  const previos = await admin.pedir("/api/evento/admin/eventos");
  for (const e of previos.datos?.eventos || []) {
    if (e.estado !== "archivado") {
      await admin.pedir(`/api/evento/admin/eventos/${e.id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
    }
  }

  const evento = await admin.pedir("/api/evento/admin/eventos", {
    metodo: "POST",
    cuerpo: { nombre: "Prueba WhatsApp", rondas_suizas: 3, minutos_ronda: 50 },
  });
  const eventoId = evento.datos.id;
  const jugadores = [];
  for (const nombre of ["Ana", "Bruno", "Carla", "Dario"]) {
    const r = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre } });
    const token = tokenDeEnlace(r.datos.enlace);
    jugadores.push({ id: r.datos.id, nombre, cliente: crearCliente(token) });
  }
  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "inscripcion" } });
  const porId = new Map(jugadores.map((j) => [j.id, j]));
  const cola = async () => (await admin.pedir(`/api/evento/admin/whatsapp?evento_id=${eventoId}`)).datos;

  // --- 1. Desactivado por defecto ---------------------------------------
  console.log("1. WhatsApp desactivado por defecto");
  const r1 = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  await admin.pedir(`/api/evento/admin/rondas/${r1.datos.ronda_id}/publicar`, { metodo: "POST", cuerpo: { confirmado: true } });
  await admin.pedir(`/api/evento/admin/rondas/${r1.datos.ronda_id}/reloj`, { metodo: "POST", cuerpo: { accion: "iniciar" } });
  const mesa1 = r1.datos.emparejamientos.find((m) => !m.bye);
  await jugarMesa(porId, mesa1, 2, 0);
  let estado = await cola();
  comprobar(estado.mensajes.length === 0, "sin activar WhatsApp no se encola nada");
  const panelTrasDesactivado = await admin.pedir(`/api/evento/admin/panel?evento_id=${eventoId}`);
  comprobar(
    panelTrasDesactivado.datos.ronda.mesas.find((m) => m.id === mesa1.id).situacion === "confirmada",
    "y el resultado del torneo se confirma igualmente"
  );

  // --- 2. Vincular la extension y autenticacion del agente -------------
  console.log("\n2. Vincular la extension");
  const vinculo = await admin.pedir("/api/evento/admin/whatsapp/vincular", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  comprobar(/^[A-Za-z0-9_-]{43}$/.test(vinculo.datos.codigo || ""), "se genera un codigo de vinculacion de 256 bits");
  const agente = crearCliente(vinculo.datos.codigo);

  const sinToken = await crearCliente().pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} });
  comprobar(sinToken.estado === 401, "sin codigo la extension no puede reclamar mensajes");
  const tokenJugador = await jugadores[0].cliente.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} });
  comprobar(tokenJugador.estado === 401, "el token de un jugador no sirve como codigo de la extension");

  const latido = await agente.pedir("/api/evento/agente/latido", {
    metodo: "POST",
    cuerpo: { whatsapp: "listo", grupo: "Oraculo del Norte", modo: "automatico", version: "0.1.0" },
  });
  comprobar(latido.datos?.ok === true && latido.datos.config.pausa_segundos >= 3 && latido.datos.config.ronda_en_marcha === true, "el latido devuelve la pausa minima y que hay una ronda en marcha");
  estado = await cola();
  comprobar(estado.extension.conectada === true && estado.extension.grupo === "Oraculo del Norte", "el panel ve la extension conectada y su grupo");

  const nada = await agente.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} });
  comprobar(nada.datos.mensaje === null, "con WhatsApp desactivado, la extension no recibe mensajes");

  // --- 3. Activar y generar mensajes ------------------------------------
  console.log("\n3. Mensajes del torneo");
  await admin.pedir("/api/evento/admin/whatsapp", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", activo: true } });
  const mesa2 = r1.datos.emparejamientos.filter((m) => !m.bye)[1];
  const idsResultado = await jugarMesa(porId, mesa2, 1, 2);

  // Confirmar dos veces la misma propuesta no puede duplicar el mensaje.
  const b = porId.get(mesa2.jugadorB);
  const repetida = await b.cliente.pedir("/api/evento/resultado/confirmar", {
    metodo: "POST",
    cuerpo: { propuesta_id: idsResultado.propuestaId, confirmar: true },
  });
  comprobar(repetida.estado === 409, "confirmar otra vez la misma propuesta se rechaza");

  estado = await cola();
  const deResultado = estado.mensajes.filter((m) => /Mesa \d+\n/.test(m.texto));
  comprobar(deResultado.length === 1, "un resultado confirmado genera exactamente UN mensaje");
  comprobar(deResultado[0] && deResultado[0].texto.includes(" 1-2 "), `el mensaje lleva el marcador: ${JSON.stringify(deResultado[0] && deResultado[0].texto)}`);

  await admin.pedir("/api/evento/admin/rondas/" + r1.datos.ronda_id + "/reloj", { metodo: "POST", cuerpo: { accion: "cerrar", forzar: true } });
  const r2 = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId, forzar: true } });
  await admin.pedir(`/api/evento/admin/rondas/${r2.datos.ronda_id}/publicar`, { metodo: "POST", cuerpo: { confirmado: true } });
  await admin.pedir(`/api/evento/admin/rondas/${r2.datos.ronda_id}/reloj`, { metodo: "POST", cuerpo: { accion: "iniciar" } });
  estado = await cola();
  comprobar(estado.mensajes.some((m) => m.texto.startsWith("Emparejamientos de la ronda 2")), "publicar la ronda encola los emparejamientos");
  comprobar(estado.mensajes.some((m) => m.texto.startsWith("Comienza la ronda 2 de 3")), "iniciar el reloj encola el aviso de inicio");

  // --- 4. Reclamar y enviar ---------------------------------------------
  console.log("\n4. La extension reclama y envia en orden");
  const m1 = (await agente.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} })).datos.mensaje;
  comprobar(m1 && m1.texto === deResultado[0].texto, "recibe primero el mensaje mas antiguo");
  comprobar(m1 && m1.revisar_chat_antes === false, "en el primer intento no hace falta revisar el chat");

  const m2 = (await agente.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} })).datos.mensaje;
  comprobar(m2 && m2.id !== m1.id, "un mensaje reclamado no se vuelve a entregar mientras esta en curso");

  const envio1 = await agente.pedir(`/api/evento/agente/outbox/${m1.id}`, { metodo: "POST", cuerpo: { resultado: "enviado" } });
  comprobar(envio1.datos.estado === "enviado", "informar del envio lo marca como enviado");
  const envio1bis = await agente.pedir(`/api/evento/agente/outbox/${m1.id}`, { metodo: "POST", cuerpo: { resultado: "enviado" } });
  comprobar(envio1bis.datos.repetido === true, "informar dos veces del mismo envio es inocuo");

  // --- 5. Envio incierto ---------------------------------------------------
  console.log("\n5. Envio incierto");
  const incierto = await agente.pedir(`/api/evento/agente/outbox/${m2.id}`, {
    metodo: "POST",
    cuerpo: { resultado: "sin_confirmar", error: "No aparecio la marca de enviado" },
  });
  comprobar(incierto.datos.estado === "fallido" && incierto.datos.incierto === true, "un envio sin confirmar queda como fallido incierto");

  // --- 6. La extension muere a mitad --------------------------------------
  console.log("\n6. La extension se cierra a mitad de un envio");
  const m3 = (await agente.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} })).datos.mensaje;
  comprobar(Boolean(m3) && m3.id !== m2.id, "el incierto no vuelve a la cola por su cuenta");
  const mientras = (await agente.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} })).datos.mensaje;
  comprobar(mientras === null, "mientras dura el plazo, nadie mas lo recibe");
  comprobar(vencerPlazo(m3.id), "(se adelanta el plazo del mensaje en la base local)");
  const devuelto = (await agente.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} })).datos.mensaje;
  comprobar(devuelto && devuelto.id === m3.id, "al vencer el plazo, el mensaje vuelve a estar disponible");
  comprobar(devuelto && devuelto.revisar_chat_antes === true, "y llega marcado para revisar el chat antes de reenviar");

  // --- 7. Error con reintento ----------------------------------------------
  console.log("\n7. Error transitorio");
  const err = await agente.pedir(`/api/evento/agente/outbox/${devuelto.id}`, {
    metodo: "POST",
    cuerpo: { resultado: "error", error: "No se encontro la caja de texto" },
  });
  comprobar(err.datos.estado === "pendiente" && err.datos.reintento_en_segundos > 0, "un error deja el mensaje pendiente con espera");
  const trasError = (await agente.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} })).datos.mensaje;
  comprobar(trasError === null, "durante la espera no se reintenta");

  // --- 8. Silencioso, aviso manual y acciones del organizador -------------
  console.log("\n8. Modo silencioso y acciones del organizador");
  await admin.pedir("/api/evento/admin/whatsapp", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", silencioso: true } });
  const aviso = await admin.pedir("/api/evento/admin/whatsapp", {
    metodo: "POST",
    cuerpo: { evento_id: eventoId, accion: "aviso", texto: "Descanso de 10 minutos" },
  });
  comprobar(aviso.estado === 201 && aviso.datos.silenciado === true, "en modo silencioso el aviso se guarda sin enviarse");
  estado = await cola();
  const silenciado = estado.mensajes.find((m) => m.texto === "Descanso de 10 minutos");
  comprobar(silenciado && silenciado.estado === "silenciado", "queda en estado silenciado");
  const reclamoSilencio = (await agente.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} })).datos.mensaje;
  comprobar(!reclamoSilencio || reclamoSilencio.id !== silenciado.id, "la extension no recibe mensajes silenciados");

  const reenviar = await admin.pedir(`/api/evento/admin/whatsapp/${silenciado.id}`, { metodo: "POST", cuerpo: { accion: "reenviar" } });
  comprobar(reenviar.datos.estado === "pendiente", "el organizador puede sacar un mensaje del silencio");
  const cancelar = await admin.pedir(`/api/evento/admin/whatsapp/${silenciado.id}`, { metodo: "POST", cuerpo: { accion: "cancelar" } });
  comprobar(cancelar.datos.estado === "cancelado", "y cancelarlo");
  const aMano = await admin.pedir(`/api/evento/admin/whatsapp/${m2.id}`, { metodo: "POST", cuerpo: { accion: "marcar_enviado" } });
  comprobar(aMano.datos.estado === "enviado", "un mensaje enviado a mano se puede marcar como enviado");

  // --- 9. Desvincular ------------------------------------------------------
  console.log("\n9. Desvincular la extension");
  await admin.pedir(`/api/evento/admin/whatsapp/vincular?evento_id=${eventoId}`, { metodo: "DELETE" });
  const trasDesvincular = await agente.pedir("/api/evento/agente/latido", { metodo: "POST", cuerpo: { whatsapp: "listo" } });
  comprobar(trasDesvincular.estado === 401, "tras desvincular, el codigo antiguo deja de valer");

  // --- 10. Descargar la extension para otro portatil ------------------------
  console.log("\n10. Descargar la extension");
  const manifest = JSON.parse(readFileSync(new URL("../../extension-whatsapp/manifest.json", import.meta.url), "utf8"));
  const sinSesion = await crearCliente().bajar("/api/evento/admin/extension");
  comprobar(sinSesion.estado === 401 && sinSesion.bytes.subarray(0, 2).toString() !== "PK", "sin sesion de organizador no se descarga");
  const descarga = await admin.bajar("/api/evento/admin/extension");
  comprobar(descarga.estado === 200 && descarga.tipo.startsWith("application/zip"), "con sesion se descarga un ZIP");
  comprobar(descarga.bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])), "el fichero empieza como un ZIP");
  comprobar(descarga.disposicion.includes(`oraculo-whatsapp-${manifest.version}.zip`), `se guarda como oraculo-whatsapp-${manifest.version}.zip`);
  comprobar(!descarga.bytes.includes(Buffer.from("oraculo-whatsapp/config")), "no lleva la configuracion local de este portatil");
  const info = (await admin.pedir(`/api/evento/admin/whatsapp?evento_id=${eventoId}`)).datos.descarga;
  comprobar(info && info.version === manifest.version && info.bytes === descarga.bytes.length, "la pestana WhatsApp ofrece la version actual con su tamano");

  // --- 11. La web del club -------------------------------------------------
  console.log("\n11. La web del club");
  for (const ruta of ["/api/posts", "/api/events", "/api/galleries"]) {
    comprobar((await crearCliente().pedir(ruta)).estado === 200, `${ruta} responde 200`);
  }

  console.log(`\n${fallos === 0 ? "TODO CORRECTO" : "HAY FALLOS"}: ${pasos - fallos}/${pasos} comprobaciones\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

async function jugarMesa(porId, mesa, juegosA, juegosB) {
  const a = porId.get(mesa.jugadorA);
  const b = porId.get(mesa.jugadorB);
  const envio = await a.cliente.pedir("/api/evento/resultado", {
    metodo: "POST",
    cuerpo: { juegos_mios: juegosA, juegos_rival: juegosB },
  });
  await b.cliente.pedir("/api/evento/resultado/confirmar", {
    metodo: "POST",
    cuerpo: { propuesta_id: envio.datos.propuesta_id, confirmar: true },
  });
  return { propuestaId: envio.datos.propuesta_id };
}

main().catch((e) => {
  console.error("Error:", e);
  process.exit(1);
});
