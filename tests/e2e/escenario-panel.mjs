// Deja el sistema en un estado realista de "ronda a medias" para revisar el
// panel del organizador con todos los estados de mesa a la vez:
// confirmada, esperando confirmacion, en disputa, jugando y bye.
//
// Uso:  node tests/e2e/escenario-panel.mjs [url] [jugadores]

import { readFileSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:8788";
const JUGADORES = Number(process.argv[3] || 11); // impar: fuerza un bye

const vars = leerDevVars();

function leerDevVars() {
  try {
    const texto = readFileSync(new URL("../../.dev.vars", import.meta.url), "utf8");
    const salida = {};
    for (const linea of texto.split(/\r?\n/)) {
      const i = linea.indexOf("=");
      if (i > 0 && !linea.trim().startsWith("#")) salida[linea.slice(0, i).trim()] = linea.slice(i + 1).trim();
    }
    return salida;
  } catch {
    return {};
  }
}

// El enlace del QR lleva el token en el fragmento: /evento/#t=<token>
function tokenDeEnlace(enlace) {
  const i = String(enlace || "").indexOf("#t=");
  return i >= 0 ? enlace.slice(i + 3) : null;
}

// Cliente HTTP minimo que conserva cookies y, si se le da, envia el token del QR.
function crearCliente(token = null) {
  const cookies = new Map();
  return {
    async pedir(ruta, { metodo = "GET", cuerpo = null, csrf = null } = {}) {
      const cabeceras = { "Content-Type": "application/json" };
      if (token) cabeceras.Authorization = `Bearer ${token}`;
      if (cookies.size > 0) cabeceras.Cookie = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
      if (csrf) cabeceras["X-CSRF-Token"] = csrf;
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
  };
}

async function main() {
  const admin = crearCliente();
  const login = await admin.pedir("/api/login", {
    metodo: "POST",
    cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD },
  });
  if (login.datos?.ok !== true) throw new Error("No se pudo entrar como organizador");

  const previos = await admin.pedir("/api/evento/admin/eventos");
  for (const e of previos.datos?.eventos || []) {
    if (["inscripcion", "en_curso", "top_cut"].includes(e.estado)) {
      await admin.pedir(`/api/evento/admin/eventos/${e.id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
    }
  }

  const evento = await admin.pedir("/api/evento/admin/eventos", {
    metodo: "POST",
    cuerpo: {
      nombre: "Noche de Duelo bajo la Niebla",
      fecha: "2026-12-21",
      direccion: "Taberna reservada, Bilbao",
      rondas_suizas: 5,
      minutos_ronda: 50,
      plazas_corte: 8,
      max_jugadores: 30,
    },
  });
  const eventoId = evento.datos.id;

  const nombres = [
    "Aitor Zubieta", "Nerea Olabarri", "Gorka Mendieta", "Leire Arteaga", "Unai Bengoetxea",
    "Maite Larrañaga", "Iker Goikoetxea", "Ane Elordi", "Jon Aranburu", "Miren Etxebarria",
    "Xabier Uriarte", "Amaia Zabaleta", "Beñat Oiarzabal", "Irati Salaberria",
  ];

  const jugadores = [];
  for (let i = 0; i < JUGADORES; i++) {
    const nombre = nombres[i % nombres.length] + (i >= nombres.length ? ` ${Math.floor(i / nombres.length) + 1}` : "");
    const r = await admin.pedir("/api/evento/admin/participantes", {
      metodo: "POST",
      cuerpo: { evento_id: eventoId, nombre },
    });
    const token = tokenDeEnlace(r.datos.enlace);
    jugadores.push({ id: r.datos.id, nombre, token, cliente: crearCliente(token), csrf: null });
  }

  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "inscripcion" } });

  // Cada jugador ya tiene su token del QR: no hay paso de login.

  const ronda = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  const rondaId = ronda.datos.ronda_id;
  const mesas = ronda.datos.emparejamientos;

  await admin.pedir(`/api/evento/admin/rondas/${rondaId}/publicar`, { metodo: "POST", cuerpo: { confirmado: true } });
  await admin.pedir(`/api/evento/admin/rondas/${rondaId}/reloj`, { metodo: "POST", cuerpo: { accion: "iniciar" } });

  const porId = new Map(jugadores.map((j) => [j.id, j]));
  const conRival = mesas.filter((m) => !m.bye);

  // Mesa 1: resultado confirmado por ambos.
  await comunicar(porId, conRival[0], 2, 0, true);
  // Mesa 2: comunicado, falta que el rival confirme.
  await comunicar(porId, conRival[1], 2, 1, null);
  // Mesa 3: el rival lo rechaza -> queda en disputa.
  await comunicar(porId, conRival[2], 1, 1, false);
  // El resto se quedan jugando.

  console.log("\nEscenario listo.");
  console.log(`  Evento:  ${evento.datos.id}`);
  console.log(`  Panel:   ${BASE}/admin/evento/`);
  console.log(`  Mesas:   ${mesas.length} (${conRival.length} con rival, ${mesas.length - conRival.length} bye)`);
  console.log("  Estados: 1 confirmada, 1 esperando confirmacion, 1 en disputa, el resto jugando\n");

  // Un enlace de jugador por cada situacion, para abrirlos en el movil.
  // Son jugadores sinteticos de la base local: no dan acceso a nada real.
  const enlace = (id) => `${BASE}/evento/#t=${porId.get(id).token}`;
  const bye = mesas.find((m) => m.bye);
  const casos = [
    ["Resultado confirmado", conRival[0] && conRival[0].jugadorA],
    ["Esperando a que el rival confirme", conRival[1] && conRival[1].jugadorA],
    ["Tu rival envio el resultado: debes confirmar", conRival[1] && conRival[1].jugadorB],
    ["Mesa en disputa", conRival[2] && conRival[2].jugadorA],
    ["Jugando, sin resultado", conRival[3] && conRival[3].jugadorA],
    ["Descansa (bye)", bye && bye.jugadorA],
  ];
  console.log("  Pantalla del jugador en cada situacion:");
  for (const [situacion, id] of casos) {
    if (!id) continue;
    console.log(`    ${situacion.padEnd(46)} ${porId.get(id).nombre}`);
    console.log(`      ${enlace(id)}`);
  }
  console.log("");
}

async function comunicar(porId, mesa, juegosA, juegosB, confirmar) {
  if (!mesa) return;
  const a = porId.get(mesa.jugadorA);
  const b = porId.get(mesa.jugadorB);
  if (!a || !b) return;

  const envio = await a.cliente.pedir("/api/evento/resultado", {
    metodo: "POST",
    cuerpo: { juegos_mios: juegosA, juegos_rival: juegosB },
    csrf: a.csrf,
  });
  if (confirmar === null) return;

  await b.cliente.pedir("/api/evento/resultado/confirmar", {
    metodo: "POST",
    cuerpo: { propuesta_id: envio.datos.propuesta_id, confirmar },
    csrf: b.csrf,
  });
}

main().catch((e) => {
  console.error("Error:", e.message);
  process.exit(1);
});
