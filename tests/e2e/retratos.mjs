// Cronica del quiz y retratos de Shandalar de extremo a extremo, contra un
// servidor real: el jugador termina el quiz, sale su cronica en la cola de
// WhatsApp, se pide su retrato, un generador falso lo reclama, descarga la foto,
// entrega el JPEG y el retrato llega al movil y a la cola como imagen. Tambien
// los consentimientos, los fallos, la revision del organizador, el borrado y
// quien puede ver que.
//
// OJO: archiva los eventos ACTIVOS de la base contra la que se lanza. Usala con
// el servidor aislado:
//   npx.cmd wrangler pages dev public --port 8798 --persist-to .wrangler/estado-e2e
//   node tests/e2e/retratos.mjs http://127.0.0.1:8798

import { readFileSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:8798";
const FOTO = new Uint8Array(readFileSync(new URL("../fixtures/foto-prueba.jpg", import.meta.url)));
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

function crearCliente(token = null) {
  const cookies = new Map();
  return {
    token,
    async pedir(ruta, { metodo = "GET", cuerpo = null, binario = null, cabeceras: extra = {} } = {}) {
      const cabeceras = { ...extra };
      if (cuerpo) cabeceras["Content-Type"] = "application/json";
      if (binario) cabeceras["Content-Type"] = cabeceras["Content-Type"] || "image/jpeg";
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
      const tipo = r.headers.get("Content-Type") || "";
      if (tipo.startsWith("image/")) return { estado: r.status, bytes: new Uint8Array(await r.arrayBuffer()), tipo };
      const texto = await r.text();
      let datos;
      try {
        datos = JSON.parse(texto);
      } catch {
        datos = { _texto: texto.slice(0, 200) };
      }
      return { estado: r.status, datos, tipo };
    },
  };
}

const iguales = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);
const tokenDeEnlace = (enlace) => enlace.slice(enlace.indexOf("#t=") + 3);

async function terminarQuiz(cliente) {
  await cliente.pedir("/api/evento/quiz/empezar", { metodo: "POST", cuerpo: {} });
  let q = (await cliente.pedir("/api/evento/quiz")).datos;
  for (let i = 0; i < 12 && q.estado === "en_curso"; i++) {
    q = (await cliente.pedir("/api/evento/quiz/responder", { metodo: "POST", cuerpo: { enigma_id: q.enigma.id, opcion_id: q.enigma.opciones[0].id } })).datos;
  }
  return q;
}

async function main() {
  console.log(`\nCronica del quiz y retratos contra ${BASE}\n`);
  if (/:8788(\/|$)/.test(BASE)) {
    console.log("Esta prueba archiva los eventos activos: lanzala contra el servidor aislado (puerto 8798).");
    process.exit(1);
  }
  const vars = leerDevVars();
  const admin = crearCliente();
  const login = await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD } });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  for (const e of (await admin.pedir("/api/evento/admin/eventos")).datos?.eventos || []) {
    if (["inscripcion", "en_curso", "top_cut"].includes(e.estado)) {
      await admin.pedir(`/api/evento/admin/eventos/${e.id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
    }
  }
  const eventoId = (await admin.pedir("/api/evento/admin/eventos", { metodo: "POST", cuerpo: { nombre: "Prueba retratos" } })).datos.id;
  await admin.pedir("/api/evento/admin/whatsapp", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", activo: true } });

  const alta = async (nombre, cuerpo) => {
    const r = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre, ...cuerpo } });
    return { id: r.datos.id, cliente: crearCliente(tokenDeEnlace(r.datos.enlace)) };
  };
  const ana = await alta("Ana", { consiente_foto: true, consiente_whatsapp: true });
  const bruno = await alta("Bruno", { consiente_foto: true });
  const carla = await alta("Carla", {});
  // El quiz solo se puede hacer con el evento iniciado (y abrir la inscripcion
  // exige algun inscrito).
  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "inscripcion" } });
  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "en_curso" } });

  const colaWhatsApp = async () => (await admin.pedir(`/api/evento/admin/whatsapp?evento_id=${eventoId}`)).datos.mensajes || [];
  const panel = async () => (await admin.pedir(`/api/evento/admin/retratos?evento_id=${eventoId}`)).datos;

  // --- 1. Vincular el generador --------------------------------------------------
  console.log("1. El generador se vincula con su propio codigo");
  const vinculo = await admin.pedir("/api/evento/admin/retratos/vincular", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  comprobar(vinculo.estado === 200 && /^[A-Za-z0-9_-]{43}$/.test(vinculo.datos.codigo), "la mesa de control da un codigo de generador");
  const generador = crearCliente(vinculo.datos.codigo);
  const extension = crearCliente((await admin.pedir("/api/evento/admin/whatsapp/vincular", { metodo: "POST", cuerpo: { evento_id: eventoId } })).datos.codigo);
  comprobar((await crearCliente().pedir("/api/evento/generador/latido", { metodo: "POST", cuerpo: {} })).estado === 401, "sin codigo no hay latido");
  comprobar((await extension.pedir("/api/evento/generador/trabajos/reclamar", { metodo: "POST", cuerpo: {} })).estado === 401, "el codigo de la extension no sirve para el generador");
  comprobar((await generador.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} })).estado === 401, "ni el del generador para la cola de WhatsApp");
  comprobar((await generador.pedir(`/api/evento/admin/retratos?evento_id=${eventoId}`)).estado === 401, "ni para la mesa de control");
  let latido = await generador.pedir("/api/evento/generador/latido", { metodo: "POST", cuerpo: { comfyui: "listo", version: "prueba", faltan: [] } });
  comprobar(latido.estado === 200 && latido.datos.pendientes === 0 && latido.datos.config.activos === true, "latido: nada pendiente y retratos activos");
  comprobar((await generador.pedir("/api/evento/generador/trabajos/reclamar", { metodo: "POST", cuerpo: { agente_id: "msi" } })).datos.trabajo === null, "sin quiz terminado no hay nada que reclamar");
  let p = await panel();
  comprobar(p.generador.vinculado && p.generador.conectado && p.generador.comfyui === "listo", "la mesa de control ve el generador conectado y ComfyUI listo");

  // --- 2. Fotos y consentimientos ------------------------------------------------
  console.log("2. Fotos: sin personaje todavia no se pide retrato");
  for (const j of [ana, bruno]) {
    const r = await admin.pedir(`/api/evento/admin/participantes/${j.id}/foto`, { metodo: "POST", binario: FOTO });
    comprobar(r.estado === 201, `foto de ${j === ana ? "Ana" : "Bruno"} guardada`);
  }
  comprobar((await generador.pedir("/api/evento/generador/latido", { metodo: "POST", cuerpo: { comfyui: "listo" } })).datos.pendientes === 0, "sin quiz terminado no hay trabajos");
  comprobar((await ana.cliente.pedir("/api/evento/mi-estado")).datos.compartir_retrato === true, "Ana acepto compartir su retrato");
  comprobar((await bruno.cliente.pedir("/api/evento/mi-estado")).datos.compartir_retrato === false, "Bruno no");

  // --- 3. Ana termina el quiz --------------------------------------------------------
  console.log("3. Ana termina el quiz: cronica al grupo y retrato pedido");
  const qAna = await terminarQuiz(ana.cliente);
  comprobar(qAna.estado === "terminado", "Ana termina los diez enigmas");
  comprobar(qAna.cronica && qAna.cronica.titulo === "Crónica de Shandalar" && qAna.cronica.texto.includes("Ana") && qAna.cronica.texto.includes(qAna.personaje.nombre), "ve su cronica con su nombre y su criatura");
  comprobar(qAna.retrato && qAna.retrato.estado === "pendiente" && qAna.retrato.compartir === true, "y su retrato en el caballete (pendiente)");
  let cola = await colaWhatsApp();
  const cronicaAna = cola.find((m) => m.referencia && m.referencia.startsWith("intento:"));
  comprobar(cronicaAna && cronicaAna.texto.startsWith("Crónica de Shandalar · ") && cronicaAna.texto.includes(qAna.cronica.texto) && !cronicaAna.con_imagen, "la cronica entra en la cola de WhatsApp como texto");
  const qAna2 = (await ana.cliente.pedir("/api/evento/quiz")).datos;
  comprobar(qAna2.cronica.texto === qAna.cronica.texto, "la cronica no cambia al volver a mirarla");
  comprobar((await ana.cliente.pedir("/api/evento/mi-estado")).datos.quiz.retrato.estado === "pendiente", "la pantalla principal sabe que se esta pintando");

  // --- 4. El generador lo pinta ------------------------------------------------------
  console.log("4. El generador reclama, descarga la foto y entrega el retrato");
  latido = await generador.pedir("/api/evento/generador/latido", { metodo: "POST", cuerpo: { comfyui: "listo" } });
  comprobar(latido.datos.pendientes === 1, "latido: un retrato pendiente");
  const trabajo = (await generador.pedir("/api/evento/generador/trabajos/reclamar", { metodo: "POST", cuerpo: { agente_id: "msi" } })).datos.trabajo;
  comprobar(trabajo && trabajo.tipo === "generar_retrato" && trabajo.intentos === 1, "reclama el trabajo");
  const rt = trabajo ? trabajo.retrato : {};
  comprobar(rt.personaje === qAna.personaje.nombre && /^https:\/\/cards\.scryfall\.io\/art_crop\//.test(rt.arte_url), "con el personaje de Ana y la ilustracion de Scryfall");
  comprobar(/image 1/.test(rt.prompt) && /image 2/.test(rt.prompt) && rt.prompt.includes(rt.carta), "con las instrucciones para el modelo");
  comprobar(Number.isInteger(rt.semilla) && rt.ancho === 1024 && rt.alto === 1024 && rt.jugador === "Ana", "con semilla, tamano y nombre del jugador");
  comprobar((await generador.pedir("/api/evento/generador/trabajos/reclamar", { metodo: "POST", cuerpo: { agente_id: "otro" } })).datos.trabajo === null, "nadie mas puede reclamar el mismo trabajo");
  comprobar((await ana.cliente.pedir("/api/evento/quiz")).datos.retrato.estado === "generando", "Ana ve que se esta pintando");
  const foto = await generador.pedir(rt.foto_url);
  comprobar(foto.estado === 200 && iguales([...foto.bytes], [...FOTO]), "descarga la foto de Ana mientras el trabajo es suyo");
  comprobar((await extension.pedir(rt.foto_url)).estado === 401, "la extension no puede descargar fotos");
  comprobar((await generador.pedir(`/api/evento/generador/trabajos/${trabajo.id}/latido`, { metodo: "POST", cuerpo: {} })).datos.ok === true, "renueva el plazo mientras pinta");
  const noJpeg = await generador.pedir(`/api/evento/generador/trabajos/${trabajo.id}/resultado`, { metodo: "POST", binario: new TextEncoder().encode("<html>"), cabeceras: { "Content-Type": "image/jpeg" } });
  comprobar(noJpeg.estado === 400, "rechaza un resultado que no es un JPEG");
  const informe = Buffer.from(JSON.stringify({ workflow: "retrato_flux2_klein_v1", modelos: ["flux-2-klein-4b-fp8.safetensors"], pasos: 4, duracion_ms: 5400, nombre: "Ana" })).toString("base64url");
  const entrega = await generador.pedir(`/api/evento/generador/trabajos/${trabajo.id}/resultado`, { metodo: "POST", binario: FOTO, cabeceras: { "X-Informe": informe } });
  comprobar(entrega.estado === 201 && entrega.datos.ok && entrega.datos.publicacion.encolado === true, "entrega el retrato y se encola en WhatsApp");
  comprobar((await generador.pedir(`/api/evento/generador/trabajos/${trabajo.id}/resultado`, { metodo: "POST", binario: FOTO })).estado === 409, "no se puede entregar dos veces");
  comprobar((await generador.pedir(rt.foto_url)).estado === 409, "terminado el trabajo, la foto ya no se puede descargar");

  // --- 5. Ana ve su retrato; sale al grupo como imagen --------------------------------
  console.log("5. Ana ve su retrato y sale en la cola de WhatsApp como imagen");
  const qAna3 = (await ana.cliente.pedir("/api/evento/quiz")).datos;
  comprobar(qAna3.retrato.estado === "lista" && /^\/api\/evento\/mi-retrato/.test(qAna3.retrato.url), "el retrato esta listo");
  const miRetrato = await ana.cliente.pedir("/api/evento/mi-retrato");
  comprobar(miRetrato.estado === 200 && miRetrato.tipo.startsWith("image/jpeg") && iguales([...miRetrato.bytes], [...FOTO]), "Ana descarga su retrato");
  comprobar((await bruno.cliente.pedir("/api/evento/mi-retrato")).estado === 404, "Bruno no tiene retrato (y no ve el de Ana)");
  cola = await colaWhatsApp();
  const imagenAna = cola.find((m) => m.con_imagen);
  comprobar(imagenAna && imagenAna.texto === `Retrato de Shandalar: Ana como ${qAna.personaje.nombre}` && imagenAna.estado === "pendiente", "en la cola: imagen con su pie de foto");
  p = await panel();
  const fichaAna = p.jugadores.find((j) => j.id === ana.id);
  comprobar(fichaAna.retrato.estado === "lista" && fichaAna.retrato.publicacion === "pendiente" && fichaAna.retrato.generador.pasos === 4 && !("nombre" in fichaAna.retrato.generador), "la mesa de control lo ve listo, en cola y sin datos personales en el informe");
  const miniatura = await admin.pedir(`/api/evento/admin/retratos/imagen?evento_id=${eventoId}&id=${encodeURIComponent(fichaAna.retrato.id)}`);
  comprobar(miniatura.estado === 200 && miniatura.bytes.length === FOTO.length, "y descarga la imagen");
  comprobar((await ana.cliente.pedir(`/api/evento/admin/retratos/imagen?evento_id=${eventoId}&id=${encodeURIComponent(fichaAna.retrato.id)}`)).estado === 401, "un jugador no puede usar la ruta de la mesa de control");

  // --- 6. La extension ------------------------------------------------------------------
  console.log("6. Solo una extension que sabe enviar imagenes recibe el retrato");
  const viejo1 = (await extension.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} })).datos.mensaje;
  comprobar(viejo1 && viejo1.clave.startsWith("quiz-result:") && viejo1.imagen === null, "una extension antigua recibe la cronica (texto)");
  await extension.pedir(`/api/evento/agente/outbox/${viejo1.id}`, { metodo: "POST", cuerpo: { resultado: "enviado" } });
  comprobar((await extension.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} })).datos.mensaje === null, "pero no el retrato: sin imagen no se manda solo el pie");
  const nuevo = (await extension.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: { capacidades: ["imagen"], version: "0.2.0" } })).datos.mensaje;
  comprobar(nuevo && nuevo.clave.startsWith("portrait:") && nuevo.imagen && nuevo.imagen.url === `/api/evento/agente/outbox/${nuevo.id}/imagen`, "la 0.2.0 recibe el retrato con su imagen");
  const bajada = await extension.pedir(nuevo.imagen.url);
  comprobar(bajada.estado === 200 && iguales([...bajada.bytes], [...FOTO]), "y descarga la imagen del mensaje reclamado");
  comprobar((await generador.pedir(nuevo.imagen.url)).estado === 401, "el generador no puede usar esa ruta");
  await extension.pedir(`/api/evento/agente/outbox/${nuevo.id}`, { metodo: "POST", cuerpo: { resultado: "enviado" } });
  comprobar((await extension.pedir(nuevo.imagen.url)).estado === 404, "enviado el mensaje, su imagen ya no se sirve");
  comprobar((await ana.cliente.pedir("/api/evento/quiz")).datos.retrato.publicacion === "enviado", "Ana ve que ya esta publicado");

  // --- 7. Bruno: sin permiso para compartir ----------------------------------------------
  console.log("7. Bruno no acepto compartir: su retrato no sale hasta que lo acepta");
  await terminarQuiz(bruno.cliente);
  const tBruno = (await generador.pedir("/api/evento/generador/trabajos/reclamar", { metodo: "POST", cuerpo: { agente_id: "msi" } })).datos.trabajo;
  const eBruno = await generador.pedir(`/api/evento/generador/trabajos/${tBruno.id}/resultado`, { metodo: "POST", binario: FOTO });
  comprobar(eBruno.estado === 201 && eBruno.datos.publicacion.encolado === false && eBruno.datos.publicacion.motivo === "sin_permiso_del_jugador", "pintado, pero no se encola");
  comprobar((await bruno.cliente.pedir("/api/evento/quiz")).datos.retrato.estado === "lista", "Bruno lo ve en su movil");
  const acepta = await bruno.cliente.pedir("/api/evento/mi-retrato", { metodo: "POST", cuerpo: { compartir: true } });
  comprobar(acepta.estado === 200 && acepta.datos.publicacion.encolado === true && acepta.datos.retrato.compartir === true, "al aceptar compartir, se encola");
  comprobar((await colaWhatsApp()).some((m) => m.con_imagen && m.texto.startsWith("Retrato de Shandalar: Bruno") && m.estado === "pendiente"), "su retrato espera en la cola");
  const retira = await bruno.cliente.pedir("/api/evento/mi-retrato", { metodo: "POST", cuerpo: { compartir: false } });
  comprobar(retira.estado === 200 && retira.datos.publicacion.canceladas === 1, "al retirarlo, se cancela lo que no ha salido");
  comprobar((await colaWhatsApp()).some((m) => m.con_imagen && m.texto.startsWith("Retrato de Shandalar: Bruno") && m.estado === "cancelado"), "y queda cancelado en la cola");
  const otraVez = await bruno.cliente.pedir("/api/evento/mi-retrato", { metodo: "POST", cuerpo: { compartir: true } });
  comprobar(otraVez.datos.publicacion.encolado === true, "si lo vuelve a aceptar, se encola de nuevo");
  comprobar((await bruno.cliente.pedir("/api/evento/mi-retrato", { metodo: "POST", cuerpo: { compartir: "si" } })).estado === 400, "compartir tiene que ser si o no");
  await bruno.cliente.pedir("/api/evento/mi-retrato", { metodo: "POST", cuerpo: { compartir: false } });

  // --- 8. Carla: sin foto, la sube despues ----------------------------------------------
  console.log("8. Carla termina sin foto y la sube despues");
  const qCarla = await terminarQuiz(carla.cliente);
  comprobar(qCarla.retrato.estado === "sin_foto" && qCarla.cronica, "sin foto: cronica si, retrato no");
  comprobar((await generador.pedir("/api/evento/generador/latido", { metodo: "POST", cuerpo: { comfyui: "listo" } })).datos.pendientes === 0, "no se pide nada");
  const sinConsentir = await carla.cliente.pedir("/api/evento/mi-foto", { metodo: "POST", binario: FOTO });
  comprobar(sinConsentir.estado === 400, "sin marcar el consentimiento no puede subirla");
  const subida = await carla.cliente.pedir("/api/evento/mi-foto?consiento=1&compartir=1", { metodo: "POST", binario: FOTO });
  comprobar(subida.estado === 201 && subida.datos.retrato_pedido === true, "al subirla con consentimiento, se pide su retrato");
  comprobar((await carla.cliente.pedir("/api/evento/mi-estado")).datos.compartir_retrato === true, "y queda anotado que acepta compartirlo");
  const tCarla = (await generador.pedir("/api/evento/generador/trabajos/reclamar", { metodo: "POST", cuerpo: { agente_id: "msi" } })).datos.trabajo;
  const fallo1 = await generador.pedir(`/api/evento/generador/trabajos/${tCarla.id}/fallo`, { metodo: "POST", cuerpo: { error: "ComfyUI sin memoria", reintentable: true } });
  comprobar(fallo1.datos.estado === "encolado" && fallo1.datos.reintento_en_minutos === 1, "un fallo reintentable vuelve a la cola con espera");
  comprobar((await generador.pedir("/api/evento/generador/trabajos/reclamar", { metodo: "POST", cuerpo: { agente_id: "msi" } })).datos.trabajo === null, "y no se reclama antes de la espera");
  comprobar((await carla.cliente.pedir("/api/evento/quiz")).datos.retrato.estado === "pendiente", "Carla lo sigue viendo pendiente");

  // --- 9. La mesa de control: regenerar, fallo definitivo y revision --------------------
  console.log("9. Mesa de control: regenerar, fallos y revision antes de publicar");
  const regen = await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "regenerar", participante_id: carla.id } });
  comprobar(regen.estado === 201 && regen.datos.pedido, "regenerar pide otro retrato");
  const tCarla2 = (await generador.pedir("/api/evento/generador/trabajos/reclamar", { metodo: "POST", cuerpo: { agente_id: "msi" } })).datos.trabajo;
  comprobar(tCarla2 && tCarla2.id !== tCarla.id && tCarla2.retrato.semilla !== tCarla.retrato.semilla, "el nuevo trabajo sustituye al que esperaba y pinta con otra semilla");
  const fallo2 = await generador.pedir(`/api/evento/generador/trabajos/${tCarla2.id}/fallo`, { metodo: "POST", cuerpo: { error: "Falta el modelo", reintentable: false } });
  comprobar(fallo2.datos.estado === "fallido", "un fallo no reintentable queda fallido");
  comprobar((await carla.cliente.pedir("/api/evento/quiz")).datos.retrato.estado === "fallida", "Carla ve que no se pudo pintar");
  p = await panel();
  comprobar(p.jugadores.find((j) => j.id === carla.id).retrato.error === "Falta el modelo", "la mesa de control ve el motivo");
  const sinFoto = await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "regenerar", participante_id: "no-existe" } });
  comprobar(sinFoto.estado === 409, "no se puede pedir el retrato de quien no es del evento");

  await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", revision: true } });
  await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "regenerar", participante_id: carla.id } });
  const tCarla3 = (await generador.pedir("/api/evento/generador/trabajos/reclamar", { metodo: "POST", cuerpo: { agente_id: "msi" } })).datos.trabajo;
  const eCarla = await generador.pedir(`/api/evento/generador/trabajos/${tCarla3.id}/resultado`, { metodo: "POST", binario: FOTO });
  comprobar(eCarla.datos.publicacion.encolado === false && eCarla.datos.publicacion.motivo === "en_revision", "con revision, el retrato no sale solo");
  p = await panel();
  const fichaCarla = p.jugadores.find((j) => j.id === carla.id);
  const publicar = await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "publicar", imagen_id: fichaCarla.retrato.id } });
  comprobar(publicar.estado === 201, "el organizador lo envia al grupo");
  const fichaBruno = p.jugadores.find((j) => j.id === bruno.id);
  const sinPermiso = await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "publicar", imagen_id: fichaBruno.retrato.id } });
  comprobar(sinPermiso.estado === 409 && sinPermiso.datos.codigo === "sin_permiso_del_jugador", "pero no el de quien no acepto compartirlo");
  await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", revision: false } });

  // --- 10. Borrar la foto borra el retrato -----------------------------------------------
  console.log("10. Borrar la foto borra el retrato y cancela lo pendiente");
  const idRetratoCarla = fichaCarla.retrato.id;
  const borrado = await carla.cliente.pedir("/api/evento/mi-foto", { metodo: "DELETE" });
  comprobar(borrado.estado === 200, "Carla borra su foto");
  comprobar((await carla.cliente.pedir("/api/evento/mi-retrato")).estado === 404, "su retrato ya no se puede ver");
  comprobar((await admin.pedir(`/api/evento/admin/retratos/imagen?evento_id=${eventoId}&id=${encodeURIComponent(idRetratoCarla)}`)).estado === 404, "ni desde la mesa de control");
  const deCarla = (await colaWhatsApp()).filter((m) => m.con_imagen && m.texto.includes("Carla"));
  comprobar(deCarla.length > 0 && deCarla.every((m) => m.estado === "cancelado"), "lo que iba a salir al grupo queda cancelado");
  const qCarla2 = (await carla.cliente.pedir("/api/evento/quiz")).datos;
  comprobar(qCarla2.retrato.estado === "sin_foto" && qCarla2.retrato.compartir === false, "vuelve a estar sin foto y sin permiso para compartir");

  // --- 11. Ajustes -------------------------------------------------------------------------
  console.log("11. El organizador puede apagar cronicas y retratos");
  await admin.pedir("/api/evento/admin/whatsapp", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", quiz: false } });
  await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", activos: false } });
  const dario = await alta("Dario", { consiente_foto: true, consiente_whatsapp: true });
  await admin.pedir(`/api/evento/admin/participantes/${dario.id}/foto`, { metodo: "POST", binario: FOTO });
  const antes = (await colaWhatsApp()).length;
  const qDario = await terminarQuiz(dario.cliente);
  comprobar((await colaWhatsApp()).length === antes, "sin cronicas, terminar el quiz no encola nada");
  comprobar(qDario.cronica && qDario.retrato.estado === "desactivado", "el jugador ve su cronica, pero no hay retrato");
  const ajustesWa = (await admin.pedir(`/api/evento/admin/whatsapp?evento_id=${eventoId}`)).datos.ajustes;
  comprobar(ajustesWa.avisar_quiz === false && ajustesWa.avisar_retratos === true, "la pestana WhatsApp refleja los ajustes");
  p = await panel();
  comprobar(p.ajustes.activos === false && p.ajustes.revision === false && p.ajustes.whatsapp === true, "la pestana Retratos tambien");
  const pendientes = await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "pedir_pendientes" } });
  comprobar(pendientes.datos.pedidos === 0, "con los retratos apagados, pedir los que faltan no pide nada");
  await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", activos: true } });
  const pendientes2 = await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "pedir_pendientes" } });
  comprobar(pendientes2.datos.pedidos === 1, "encendidos, pide el de Dario");
  // --- 12. Pregenerar: el retrato ya pintado antes de terminar el quiz ----------------------
  console.log("12. Retratos pedidos por adelantado: al terminar el quiz ya estan");
  const elena = await alta("Elena", { consiente_foto: true, consiente_whatsapp: true });
  await admin.pedir(`/api/evento/admin/participantes/${elena.id}/foto`, { metodo: "POST", binario: FOTO });
  let lotes = 0;
  let pre = { quedan: true };
  while (pre.quedan && lotes < 20) {
    pre = (await admin.pedir("/api/evento/admin/retratos", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "pregenerar" } })).datos;
    lotes++;
  }
  p = await panel();
  const fichaElena = p.jugadores.find((j) => j.id === elena.id);
  comprobar(p.personajes > 0 && fichaElena.pregenerados.total === p.personajes, `se piden los ${p.personajes} personajes de Elena`);
  comprobar(fichaElena.retrato === null, "sin quiz todavia no tiene retrato que ensenar");
  const antesDelQuiz = (await elena.cliente.pedir("/api/evento/quiz")).datos;
  comprobar(antesDelQuiz.estado === "disponible" && !antesDelQuiz.retrato, "el jugador no ve ningun retrato antes de hacerlo");
  comprobar((await elena.cliente.pedir("/api/evento/mi-retrato")).estado === 404, "ni se puede descargar");

  // El generador los pinta todos (en el evento de verdad, mientras nadie mira).
  let pintados = 0;
  for (;;) {
    const t = (await generador.pedir("/api/evento/generador/trabajos/reclamar", { metodo: "POST", cuerpo: { agente_id: "msi" } })).datos.trabajo;
    if (!t) break;
    if (t.retrato.jugador !== "Elena") {
      await generador.pedir(`/api/evento/generador/trabajos/${t.id}/fallo`, { metodo: "POST", cuerpo: { error: "otro jugador", reintentable: false } });
      continue;
    }
    await generador.pedir(`/api/evento/generador/trabajos/${t.id}/resultado`, { metodo: "POST", binario: FOTO });
    pintados++;
  }
  comprobar(pintados === p.personajes, `el generador pinta los ${p.personajes} de Elena (${pintados})`);
  comprobar((await colaWhatsApp()).every((m) => !m.texto.includes("Elena")), "ninguno sale al grupo antes de tiempo");

  const qElena = await terminarQuiz(elena.cliente);
  comprobar(qElena.retrato.estado === "lista" && qElena.retrato.personaje === qElena.personaje.nombre, "al terminar el quiz, su retrato ya esta y es el de su criatura");
  const suyo = await elena.cliente.pedir("/api/evento/mi-retrato");
  comprobar(suyo.estado === 200 && suyo.bytes.length > 0, "lo descarga al momento, sin esperar");
  comprobar((await colaWhatsApp()).some((m) => m.con_imagen && m.texto === `Retrato de Shandalar: Elena como ${qElena.personaje.nombre}`), "y sale al grupo al terminar el quiz");
  comprobar((await generador.pedir("/api/evento/generador/latido", { metodo: "POST", cuerpo: { comfyui: "listo" } })).datos.pendientes === 0, "no se pide nada mas: ya estaba pintado");

  const desvincular = await admin.pedir(`/api/evento/admin/retratos/vincular?evento_id=${eventoId}`, { metodo: "DELETE" });
  comprobar(desvincular.estado === 200 && (await generador.pedir("/api/evento/generador/latido", { metodo: "POST", cuerpo: {} })).estado === 401, "desvincular deja al generador fuera");

  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
  console.log(`\n${pasos - fallos}/${pasos} comprobaciones correctas${fallos ? ` · ${fallos} FALLOS` : ""}\n`);
  process.exit(fallos ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
