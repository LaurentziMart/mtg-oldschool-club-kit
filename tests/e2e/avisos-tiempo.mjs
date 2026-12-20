// Avisos automaticos de tiempo de ronda, de extremo a extremo, con un AGENTE
// FALSO en lugar de la extension de Chrome. No toca WhatsApp real.
//
// Verifica lo que importa en pleno torneo:
//   - Nada mas empezar la ronda no se avisa (ya lo dice el inicio de ronda).
//   - Al llegar a los 10 minutos, el latido encola el aviso y la extension lo
//     recibe ANTES que el resto de la cola, sin la pausa normal.
//   - Un aviso no se duplica aunque lleguen varios latidos.
//   - Un aviso que se queda viejo se descarta en vez de enviarse tarde.
//   - En pausa no se programa nada; con todas las mesas terminadas, tampoco.
//   - Al acabarse el tiempo, aviso de fin.
//   - Ampliar la ronda y los ajustes del panel se respetan.
//
// El paso del tiempo se simula moviendo la hora de inicio de la ronda en la
// base de datos LOCAL de desarrollo. Nunca toca la de produccion.
//
// OJO: como las demas pruebas e2e, archiva los eventos que haya en local.
//
// Uso:  node tests/e2e/avisos-tiempo.mjs [url]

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

function conBaseLocal(fn) {
  // ESTADO_WRANGLER permite probar contra un servidor con su propia base local
  // (wrangler pages dev --persist-to ...), sin tocar la de desarrollo.
  const estado = process.env.ESTADO_WRANGLER || fileURLToPath(new URL("../../.wrangler/state", import.meta.url));
  const dir = `${estado}/v3/d1/miniflare-D1DatabaseObject/`;
  for (const nombre of readdirSync(dir).filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")) {
    const db = new DatabaseSync(dir + nombre);
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      const tabla = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'evt_rondas'").get();
      if (tabla) return fn(db);
    } finally {
      db.close();
    }
  }
  throw new Error("No encuentro la base local con evt_rondas");
}

// Deja el reloj de la ronda con estos segundos restantes, moviendo su hora de
// inicio. Tiene en cuenta minutos extra y pausas, igual que estadoDelReloj.
function moverReloj(rondaId, segundosRestantes) {
  conBaseLocal((db) => {
    const r = db.prepare("SELECT minutos, pausa_acumulada_seg, pausada_en FROM evt_rondas WHERE id = ?").get(rondaId);
    const ext = db
      .prepare("SELECT COALESCE(SUM(minutos), 0) AS m FROM evt_extensiones WHERE ronda_id = ? AND emparejamiento_id IS NULL")
      .get(rondaId).m;
    const total = (r.minutos + ext) * 60;
    const referencia = r.pausada_en ? Date.parse(r.pausada_en.replace(" ", "T") + "Z") : Date.now();
    const inicio = new Date(referencia - (r.pausa_acumulada_seg || 0) * 1000 - (total - segundosRestantes) * 1000);
    db.prepare("UPDATE evt_rondas SET iniciada_en = ? WHERE id = ?").run(inicio.toISOString().replace("T", " ").slice(0, 19), rondaId);
  });
}

async function main() {
  console.log(`\nAvisos de tiempo contra ${BASE} (agente falso, sin WhatsApp real)\n`);
  const vars = leerDevVars();
  const admin = crearCliente();
  const login = await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD } });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  const previos = await admin.pedir("/api/evento/admin/eventos");
  for (const e of previos.datos?.eventos || []) {
    if (e.estado !== "archivado") await admin.pedir(`/api/evento/admin/eventos/${e.id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
  }

  const evento = await admin.pedir("/api/evento/admin/eventos", { metodo: "POST", cuerpo: { nombre: "Prueba avisos de tiempo", rondas_suizas: 3, minutos_ronda: 50 } });
  const eventoId = evento.datos.id;
  const jugadores = [];
  for (const nombre of ["Ana", "Bruno", "Carla", "Dario"]) {
    const r = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre } });
    jugadores.push({ id: r.datos.id, nombre, cliente: crearCliente(tokenDeEnlace(r.datos.enlace)) });
  }
  const porId = new Map(jugadores.map((j) => [j.id, j]));
  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "inscripcion" } });
  await admin.pedir("/api/evento/admin/whatsapp", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", activo: true } });
  const vinculo = await admin.pedir("/api/evento/admin/whatsapp/vincular", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  const agente = crearCliente(vinculo.datos.codigo);

  const latir = async () => (await agente.pedir("/api/evento/agente/latido", { metodo: "POST", cuerpo: { whatsapp: "listo", grupo: "Pruebas", modo: "automatico", version: "e2e" } })).datos;
  const reclamar = async () => (await agente.pedir("/api/evento/agente/outbox/reclamar", { metodo: "POST", cuerpo: {} })).datos.mensaje;
  const informar = (id) => agente.pedir(`/api/evento/agente/outbox/${id}`, { metodo: "POST", cuerpo: { resultado: "enviado" } });
  const cola = async () => (await admin.pedir(`/api/evento/admin/whatsapp?evento_id=${eventoId}`)).datos;
  const avisos = async (ronda) => (await cola()).mensajes.filter((m) => m.texto.startsWith(`Ronda ${ronda}: `));

  // --- 1. Ronda en marcha --------------------------------------------------
  console.log("1. Ronda en marcha");
  const r1 = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  const ronda1 = r1.datos.ronda_id;
  await admin.pedir(`/api/evento/admin/rondas/${ronda1}/publicar`, { metodo: "POST", cuerpo: { confirmado: true } });
  await admin.pedir(`/api/evento/admin/rondas/${ronda1}/reloj`, { metodo: "POST", cuerpo: { accion: "iniciar" } });
  const ajustes = (await cola()).ajustes.avisos_tiempo;
  comprobar(ajustes && ajustes.activo === true && ajustes.cada === 10 && ajustes.ultimos === 5, "por defecto: activos, cada 10 minutos y minuto a minuto en los 5 ultimos");
  let latido = await latir();
  comprobar((await avisos(1)).length === 0, "nada mas empezar no se avisa: ya lo dice el inicio de ronda");
  comprobar(latido.config.urgente === false, "sin avisos esperando, no hay urgencia");

  // --- 2. Aviso de los 10 minutos -------------------------------------------
  console.log("\n2. Aviso de los 10 minutos");
  moverReloj(ronda1, 595);
  latido = await latir();
  await latir();
  let lista = await avisos(1);
  comprobar(lista.length === 1, `un solo aviso aunque lleguen dos latidos (${lista.length})`);
  comprobar(lista[0] && lista[0].texto === "Ronda 1: quedan 10 minutos. Faltan resultados de 2 mesas.", `texto del aviso: ${JSON.stringify(lista[0] && lista[0].texto)}`);
  comprobar(latido.config.urgente === true, "el latido avisa de que hay un aviso de tiempo esperando (urgente)");
  const primero = await reclamar();
  comprobar(primero && primero.texto.startsWith("Ronda 1: quedan 10 minutos"), "la extension recibe el aviso de tiempo antes que los emparejamientos y el inicio de ronda, encolados antes");
  await informar(primero.id);

  // --- 3. Un aviso viejo se descarta -----------------------------------------
  console.log("\n3. Avisos que se quedan viejos");
  moverReloj(ronda1, 230);
  await latir();
  moverReloj(ronda1, 170);
  await latir();
  lista = await avisos(1);
  const de4 = lista.find((m) => m.texto.startsWith("Ronda 1: quedan 4 minutos"));
  const de3 = lista.find((m) => m.texto.startsWith("Ronda 1: quedan 3 minutos"));
  comprobar(de4 && de4.estado === "cancelado" && /ya no es correcto/.test(de4.error || ""), "el aviso de 4 minutos sin enviar se descarta al llegar al minuto 3");
  comprobar(de3 && de3.estado === "pendiente", "y queda en cola el de 3 minutos");

  moverReloj(ronda1, 125);
  const siguiente = await reclamar();
  comprobar(siguiente && !siguiente.clave.startsWith("time:"), "si el aviso caduca antes de reclamarlo, la extension recibe el siguiente mensaje normal");
  if (siguiente) await informar(siguiente.id);
  lista = await avisos(1);
  comprobar(lista.find((m) => m.texto.startsWith("Ronda 1: quedan 3 minutos")).estado === "cancelado", "el aviso de 3 minutos, ya tarde, se descarta en vez de enviarse");

  // --- 4. Pausa ---------------------------------------------------------------
  console.log("\n4. Ronda en pausa");
  await admin.pedir(`/api/evento/admin/rondas/${ronda1}/reloj`, { metodo: "POST", cuerpo: { accion: "pausar" } });
  moverReloj(ronda1, 58);
  await latir();
  comprobar(!(await avisos(1)).some((m) => m.texto.includes("queda 1 minuto")), "con la ronda en pausa no se programa ningun aviso");
  await admin.pedir(`/api/evento/admin/rondas/${ronda1}/reloj`, { metodo: "POST", cuerpo: { accion: "reanudar" } });
  moverReloj(ronda1, 58);
  await latir();
  lista = await avisos(1);
  comprobar(lista.some((m) => m.estado === "pendiente" && m.texto === "Ronda 1: queda 1 minuto. Faltan resultados de 2 mesas."), "al reanudar, aviso de 1 minuto (en singular)");

  // --- 5. Fin del tiempo y mesas terminadas -----------------------------------
  console.log("\n5. Fin del tiempo");
  moverReloj(ronda1, -10);
  await latir();
  lista = await avisos(1);
  comprobar(lista.find((m) => m.texto.startsWith("Ronda 1: queda 1 minuto")).estado === "cancelado", "el aviso de 1 minuto sin enviar se descarta");
  const fin = lista.find((m) => m.texto.startsWith("Ronda 1: ¡se acabó el tiempo!"));
  comprobar(fin && fin.estado === "pendiente" && fin.texto.endsWith("Faltan resultados de 2 mesas."), `aviso de fin: ${JSON.stringify(fin && fin.texto)}`);

  for (const mesa of r1.datos.emparejamientos.filter((m) => !m.bye)) await jugarMesa(porId, mesa, 2, 1);
  await latir();
  lista = await avisos(1);
  comprobar(lista.find((m) => m.texto.startsWith("Ronda 1: ¡se acabó")).estado === "cancelado", "con todas las mesas terminadas, el aviso de fin pendiente se descarta");

  // --- 6. Ampliar la ronda y ajustes del panel ---------------------------------
  console.log("\n6. Ampliar la ronda y ajustes");
  await admin.pedir(`/api/evento/admin/rondas/${ronda1}/reloj`, { metodo: "POST", cuerpo: { accion: "cerrar" } });
  const r2 = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  const ronda2 = r2.datos.ronda_id;
  await admin.pedir(`/api/evento/admin/rondas/${ronda2}/publicar`, { metodo: "POST", cuerpo: { confirmado: true } });
  await admin.pedir(`/api/evento/admin/rondas/${ronda2}/reloj`, { metodo: "POST", cuerpo: { accion: "iniciar" } });

  const cambio = await admin.pedir("/api/evento/admin/whatsapp", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", tiempo_cada_minutos: 15 } });
  comprobar(cambio.estado === 200 && (await cola()).ajustes.avisos_tiempo.cada === 15, "el panel cambia el intervalo a 15 minutos");
  const invalido = await admin.pedir("/api/evento/admin/whatsapp", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", tiempo_ultimos_minutos: 40 } });
  comprobar(invalido.estado === 400, "rechaza minutos finales fuera de rango");
  moverReloj(ronda2, 895);
  await latir();
  lista = await avisos(2);
  comprobar(lista.some((m) => m.estado === "pendiente" && m.texto.startsWith("Ronda 2: quedan 15 minutos")), "con el nuevo intervalo avisa a los 15 minutos");

  await admin.pedir(`/api/evento/admin/rondas/${ronda2}/reloj`, { metodo: "POST", cuerpo: { accion: "extender", minutos: 5 } });
  await latir();
  lista = await avisos(2);
  comprobar(lista.find((m) => m.texto.startsWith("Ronda 2: quedan 15 minutos")).estado === "cancelado", "al ampliar la ronda, el aviso pendiente se descarta");
  moverReloj(ronda2, 895);
  await latir();
  lista = (await avisos(2)).filter((m) => m.texto.startsWith("Ronda 2: quedan 15 minutos"));
  comprobar(lista.length === 2 && lista.some((m) => m.estado === "pendiente"), "con la ronda ampliada, al volver a los 15 minutos se avisa de nuevo");

  await admin.pedir("/api/evento/admin/whatsapp", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", tiempo: false } });
  await latir();
  lista = await avisos(2);
  comprobar(lista.every((m) => m.estado !== "pendiente"), "al desactivar los avisos, los pendientes se descartan");
  moverReloj(ronda2, 290);
  await latir();
  comprobar((await avisos(2)).every((m) => m.estado !== "pendiente"), "y no se programan nuevos");

  // --- 7. La web del club y limpieza ---------------------------------------------
  console.log("\n7. La web del club");
  for (const ruta of ["/api/posts", "/api/events", "/api/galleries"]) {
    comprobar((await crearCliente().pedir(ruta)).estado === 200, `${ruta} responde 200`);
  }
  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });

  console.log(`\n${fallos === 0 ? "TODO CORRECTO" : "HAY FALLOS"}: ${pasos - fallos}/${pasos} comprobaciones\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

async function jugarMesa(porId, mesa, juegosA, juegosB) {
  const a = porId.get(mesa.jugadorA);
  const b = porId.get(mesa.jugadorB);
  const envio = await a.cliente.pedir("/api/evento/resultado", { metodo: "POST", cuerpo: { juegos_mios: juegosA, juegos_rival: juegosB } });
  await b.cliente.pedir("/api/evento/resultado/confirmar", { metodo: "POST", cuerpo: { propuesta_id: envio.datos.propuesta_id, confirmar: true } });
}

main().catch((e) => {
  console.error("Error:", e);
  process.exit(1);
});
