// Mide cuanto gasta cada peticion en D1 y estima el dia de un torneo.
//
// Contra un servidor local con la medicion activada (functions/_lib/medir-d1.js):
//   npx wrangler pages dev public --port 8797 --persist-to .wrangler/estado-medir --binding EVT_MEDIR_D1=1
//   node tests/e2e/medir-consumo.mjs [url] [jugadores] [rondas]
//
// Crea un evento de prueba, juega todas las rondas suizas (todos envian y
// confirman resultados), hace el quiz, sube fotos y va tomando muestras de
// cada endpoint. Al final imprime las filas leidas por peticion y una
// estimacion del dia con el ritmo real de sondeo. Ver
// docs/LIMITES-Y-RENDIMIENTO.md. Archiva el evento al terminar.

import { readFileSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:8797";
const JUGADORES = Number(process.argv[3] || 39);
const RONDAS = Number(process.argv[4] || 6);
const FOTO = readFileSync(new URL("../fixtures/foto-prueba.jpg", import.meta.url));

function leerDevVars() {
  const texto = readFileSync(new URL("../../.dev.vars", import.meta.url), "utf8");
  const salida = {};
  for (const linea of texto.split(/\r?\n/)) {
    const i = linea.indexOf("=");
    if (i > 0 && !linea.trim().startsWith("#")) salida[linea.slice(0, i).trim()] = linea.slice(i + 1).trim();
  }
  return salida;
}

// Muestras por endpoint: { nombre: [filasLeidas...] }
const muestras = {};
function anotar(nombre, r) {
  if (r.leidas == null) return;
  (muestras[nombre] = muestras[nombre] || []).push(r.leidas);
}

function crearCliente(token = null) {
  const cookies = new Map();
  return {
    async pedir(ruta, { metodo = "GET", cuerpo = null, binario = null, medir = null } = {}) {
      const cabeceras = {};
      if (binario) cabeceras["Content-Type"] = "image/jpeg";
      else cabeceras["Content-Type"] = "application/json";
      if (token) cabeceras.Authorization = `Bearer ${token}`;
      if (cookies.size) cabeceras.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
      const r = await fetch(`${BASE}${ruta}`, { method: metodo, headers: cabeceras, body: binario || (cuerpo ? JSON.stringify(cuerpo) : undefined) });
      for (const [n, v] of r.headers) {
        if (n.toLowerCase() !== "set-cookie") continue;
        const par = v.split(";")[0];
        const i = par.indexOf("=");
        if (i > 0) cookies.set(par.slice(0, i), par.slice(i + 1));
      }
      const leidas = r.headers.get("x-d1-filas-leidas");
      let datos = null;
      try { datos = await r.json(); } catch { datos = null; }
      const salida = { estado: r.status, datos, leidas: leidas == null ? null : Number(leidas) };
      if (medir) anotar(medir, salida);
      return salida;
    },
  };
}

const tokenDe = (enlace) => (String(enlace || "").split("#t=")[1] || null);
const media = (a) => (a && a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
const maximo = (a) => (a && a.length ? Math.max(...a) : 0);

async function main() {
  const vars = leerDevVars();
  const admin = crearCliente();
  await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD } });
  const prueba = await admin.pedir("/api/evento/admin/eventos");
  if (prueba.leidas == null) {
    console.log("El servidor no mide: arrancalo con --binding EVT_MEDIR_D1=1");
    process.exit(1);
  }
  for (const e of prueba.datos?.eventos || []) {
    if (["inscripcion", "en_curso", "top_cut"].includes(e.estado)) {
      await admin.pedir(`/api/evento/admin/eventos/${e.id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
    }
  }
  const creado = await admin.pedir("/api/evento/admin/eventos", {
    metodo: "POST",
    cuerpo: { nombre: `Medicion ${new Date().toISOString().slice(0, 16)}`, fecha: "2026-12-19", rondas_suizas: RONDAS, minutos_ronda: 50, plazas_corte: 8, max_jugadores: JUGADORES },
  });
  const eventoId = creado.datos.id;
  console.log(`Evento de medicion con ${JUGADORES} jugadores y ${RONDAS} rondas`);

  const jugadores = [];
  for (let i = 0; i < JUGADORES; i++) {
    const r = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre: `Jugador ${i + 1}`, email: `j${i + 1}@ejemplo.test` }, medir: "admin: alta de jugador" });
    jugadores.push({ id: r.datos.id, cliente: crearCliente(tokenDe(r.datos.enlace)) });
  }
  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "inscripcion" } });
  const porId = new Map(jugadores.map((j) => [j.id, j]));

  // Antes de jugar: mis eventos, foto, quiz
  for (const j of jugadores.slice(0, 5)) {
    await j.cliente.pedir("/api/evento/mis-eventos", { medir: "jugador: mis-eventos (al abrir)" });
    await j.cliente.pedir("/api/evento/mi-foto?consiento=1", { metodo: "POST", binario: FOTO, medir: "jugador: subir foto" });
    await j.cliente.pedir("/api/evento/mis-mazos?consiento=1", { metodo: "POST", binario: FOTO, medir: "jugador: subir foto del mazo" });
  }
  await admin.pedir("/api/evento/admin/quiz", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", abierto: true } });
  for (const j of jugadores.slice(0, 3)) {
    await j.cliente.pedir("/api/evento/quiz", { medir: "jugador: quiz (ver)" });
    let e = (await j.cliente.pedir("/api/evento/quiz/empezar", { metodo: "POST", cuerpo: {}, medir: "jugador: quiz empezar" })).datos;
    for (let k = 0; k < 10 && e && e.enigma; k++) {
      e = (await j.cliente.pedir("/api/evento/quiz/responder", { metodo: "POST", cuerpo: { enigma_id: e.enigma.id, opcion_id: e.enigma.opciones[0].id }, medir: "jugador: quiz responder" })).datos;
    }
  }

  // Rondas
  for (let n = 1; n <= RONDAS; n++) {
    const g = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId }, medir: "admin: generar ronda" });
    const rondaId = g.datos.ronda_id;
    await admin.pedir(`/api/evento/admin/rondas/${rondaId}/publicar`, { metodo: "POST", cuerpo: { confirmado: true }, medir: "admin: publicar ronda" });
    await admin.pedir(`/api/evento/admin/rondas/${rondaId}/reloj`, { metodo: "POST", cuerpo: { accion: "iniciar" } });
    // Sondeo durante la ronda
    for (const j of jugadores.slice(0, 6)) {
      await j.cliente.pedir("/api/evento/mi-estado", { medir: `jugador: mi-estado (ronda ${n})` });
      await j.cliente.pedir("/api/evento/mi-estado", { medir: `jugador: mi-estado (ronda ${n}, repetido)` });
    }
    await admin.pedir(`/api/evento/admin/panel?ronda_id=${rondaId}`, { medir: `admin: panel (ronda ${n})` });
    await j0Historial(jugadores[0], n);
    // Resultados
    for (const m of g.datos.emparejamientos.filter((x) => x.jugadorB)) {
      const a = porId.get(m.jugadorA);
      const b = porId.get(m.jugadorB);
      const env = await a.cliente.pedir("/api/evento/resultado", { metodo: "POST", cuerpo: { juegos_mios: 2, juegos_rival: 1 }, medir: "jugador: enviar resultado" });
      await b.cliente.pedir("/api/evento/mi-estado", { medir: "jugador: mi-estado (tras resultado)" });
      await b.cliente.pedir("/api/evento/resultado/confirmar", { metodo: "POST", cuerpo: { propuesta_id: env.datos.propuesta_id, confirmar: true }, medir: "jugador: confirmar resultado" });
    }
    await admin.pedir(`/api/evento/admin/rondas/${rondaId}/reloj`, { metodo: "POST", cuerpo: { accion: "cerrar", forzar: true } });
  }
  async function j0Historial(j, n) {
    await j.cliente.pedir("/api/evento/historial", { medir: `jugador: historial (ronda ${n})` });
  }

  // Otros sondeos del dia
  await admin.pedir(`/api/evento/admin/participantes?evento_id=${eventoId}`, { medir: "admin: lista de jugadores" });
  await admin.pedir(`/api/evento/admin/quiz?evento_id=${eventoId}`, { medir: "admin: pestana quiz (cada 20 s)" });
  await admin.pedir(`/api/evento/admin/notificaciones?evento_id=${eventoId}`, { medir: "admin: pestana notificaciones (cada 30 s)" });
  await admin.pedir(`/api/evento/admin/retratos?evento_id=${eventoId}`, { medir: "admin: pestana retratos (cada 15 s)" });
  await admin.pedir(`/api/evento/admin/mazos?evento_id=${eventoId}`, { medir: "admin: pestana mazos (cada 30 s)" });
  const vinculo = await admin.pedir("/api/evento/admin/whatsapp/vincular", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  const agente = crearCliente(vinculo.datos?.codigo);
  for (let k = 0; k < 3; k++) await agente.pedir("/api/evento/agente/latido", { metodo: "POST", cuerpo: { whatsapp: "listo", grupo: "x", modo: "manual", version: "medir" }, medir: "extension WhatsApp: latido (cada 30 s)" });
  const gen = await admin.pedir("/api/evento/admin/retratos/vincular", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  const generador = crearCliente(gen.datos?.codigo);
  for (let k = 0; k < 3; k++) await generador.pedir("/api/evento/generador/latido", { metodo: "POST", cuerpo: { comfyui: "listo", version: "medir" }, medir: "generador retratos: latido (cada 20 s)" });
  await jugadores[0].cliente.pedir("/api/evento/clasificacion", { medir: "jugador: clasificacion" });

  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });

  console.log("\nFilas leidas por peticion (media / maximo / muestras):");
  for (const [k, v] of Object.entries(muestras)) console.log(`  ${String(media(v)).padStart(6)} / ${String(maximo(v)).padStart(6)}  (${v.length})  ${k}`);

  // Estimacion del dia: sondeo de los jugadores con la pagina abierta y la
  // mesa sin cerrar (30 s) la mitad de la ronda, y cerrada (60 s) la otra.
  const minutosRonda = 55;
  let lecturasEstado = 0;
  let peticionesEstado = 0;
  for (let n = 1; n <= RONDAS; n++) {
    const porPeticion = media(muestras[`jugador: mi-estado (ronda ${n}, repetido)`]);
    const peticiones = JUGADORES * (minutosRonda / 2) * (2 + 1); // 2/min la primera mitad, 1/min la segunda
    lecturasEstado += porPeticion * peticiones;
    peticionesEstado += peticiones;
  }
  console.log(`\nEstimacion de mi-estado en ${RONDAS} rondas con ${JUGADORES} moviles siempre abiertos:`);
  console.log(`  ${Math.round(peticionesEstado)} peticiones y ${Math.round(lecturasEstado)} filas leidas`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
