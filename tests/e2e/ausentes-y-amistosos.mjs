// Prueba integra de "no puede jugar esta ronda" contra un servidor real.
//
// El caso del 19-12-2026: gente que se apunta a mediodia y no juega las
// primeras rondas. Se comprueba que el ausente pierde 0-2, que su rival gana,
// y que al rival le sale una mesa amistosa con otro en su misma situacion o
// con el del bye.
//
// Uso:
//   1. npm run dev            (en otra terminal, puerto 8788)
//   2. node tests/e2e/ausentes-y-amistosos.mjs [url] [jugadores]

import { readFileSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:8788";
const JUGADORES = Number(process.argv[3] || 7); // impar: asi hay bye

const vars = leerDevVars();
const ADMIN_USER = vars.ADMIN_USER || "admin";
const ADMIN_PASSWORD = vars.ADMIN_PASSWORD;

let fallos = 0;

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

function comprobar(bien, texto, extra) {
  console.log(`  ${bien ? "ok  " : "FALLO"} ${texto}${bien || extra === undefined ? "" : " " + JSON.stringify(extra)}`);
  if (!bien) fallos++;
  return bien;
}

function crearCliente() {
  let cookie = "";
  return {
    async pedir(ruta, { metodo = "GET", cuerpo } = {}) {
      const r = await fetch(BASE + ruta, {
        method: metodo,
        headers: { ...(cuerpo ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        redirect: "manual",
      });
      const set = r.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      let datos = null;
      try { datos = await r.json(); } catch { datos = null; }
      return { ok: r.ok, estado: r.status, datos };
    },
  };
}

const admin = crearCliente();

if (!ADMIN_PASSWORD) {
  console.log("  FALLO no se pudo leer ADMIN_PASSWORD de .dev.vars");
  process.exit(1);
}

console.log(`\nAusentes y amistosos contra ${BASE} con ${JUGADORES} jugadores\n`);

const login = await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: ADMIN_USER, password: ADMIN_PASSWORD } });
if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

const previos = await admin.pedir("/api/evento/admin/eventos");
for (const e of previos.datos?.eventos || []) {
  if (["inscripcion", "en_curso", "top_cut"].includes(e.estado)) {
    await admin.pedir(`/api/evento/admin/eventos/${e.id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
  }
}

const creado = await admin.pedir("/api/evento/admin/eventos", {
  metodo: "POST",
  cuerpo: {
    nombre: `Ausentes ${new Date().toISOString().slice(0, 19)}`,
    fecha: "2026-12-21",
    rondas_suizas: 3,
    minutos_ronda: 50,
    plazas_corte: 0,
    max_jugadores: JUGADORES + 2,
  },
});
const eventoId = creado.datos?.id;
if (!comprobar(Boolean(eventoId), "se crea el evento")) process.exit(1);

const jugadores = [];
for (let i = 0; i < JUGADORES; i++) {
  const r = await admin.pedir("/api/evento/admin/participantes", {
    metodo: "POST",
    cuerpo: { evento_id: eventoId, nombre: `Ausente Sintetico ${String(i + 1).padStart(2, "0")}` },
  });
  if (r.datos?.id) jugadores.push({ id: r.datos.id, nombre: r.datos.nombre });
}
if (!comprobar(jugadores.length === JUGADORES, `${JUGADORES} participantes registrados`)) process.exit(1);

await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "inscripcion" } });
await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "en_curso" } });

const generada = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId } });
const rondaId = generada.datos?.ronda_id || generada.datos?.ronda?.id || generada.datos?.id;
if (!comprobar(Boolean(rondaId), "se genera la ronda 1", generada.datos)) process.exit(1);
await admin.pedir(`/api/evento/admin/rondas/${rondaId}/publicar`, { metodo: "POST", cuerpo: {} });

const panel = await admin.pedir(`/api/evento/admin/panel?evento_id=${eventoId}`);
const mesas = (panel.datos?.ronda?.mesas || []).filter((m) => !m.es_bye);
const conBye = (panel.datos?.ronda?.mesas || []).filter((m) => m.es_bye);
comprobar(mesas.length >= 2, `${mesas.length} mesas y ${conBye.length} bye(s)`);

// --- 1. El primero que falta: su rival se sienta con el del bye ------
const m1 = mesas[0];
const r1 = await admin.pedir(`/api/evento/admin/rondas/${rondaId}/ausente`, {
  metodo: "POST",
  cuerpo: { participante_id: m1.jugador_a.id },
});
comprobar(r1.ok === true, "se marca que el primero no puede jugar", r1.datos);
comprobar(r1.datos?.amistoso === "emparejado", "su rival se sienta con el del bye", r1.datos?.amistoso);
comprobar(Boolean(r1.datos?.con), `juega contra ${r1.datos?.con}`);

// --- 2. El segundo que falta: su rival espera ------------------------
const m2 = mesas[1];
const r2 = await admin.pedir(`/api/evento/admin/rondas/${rondaId}/ausente`, {
  metodo: "POST",
  cuerpo: { participante_id: m2.jugador_b.id },
});
comprobar(r2.ok === true, "se marca que el segundo no puede jugar");
comprobar(r2.datos?.amistoso === "esperando", "su rival espera: ya no queda nadie suelto", r2.datos?.amistoso);

// --- 3. El tercero: los dos que esperaban juegan juntos --------------
if (mesas.length >= 3) {
  const r3 = await admin.pedir(`/api/evento/admin/rondas/${rondaId}/ausente`, {
    metodo: "POST",
    cuerpo: { participante_id: mesas[2].jugador_a.id },
  });
  comprobar(r3.datos?.amistoso === "emparejado", "el tercero se sienta con el que esperaba", r3.datos?.amistoso);
}

// --- Lo que ve el panel ---------------------------------------------
const panel2 = await admin.pedir(`/api/evento/admin/panel?evento_id=${eventoId}`);
const amistosos = panel2.datos?.ronda?.amistosos || [];
comprobar(amistosos.length >= 2, `el panel ensena ${amistosos.length} amistoso(s)`);
comprobar(amistosos.some((a) => a.mesa === 1), "la primera mesa amistosa es la A1");

const mesasAhora = panel2.datos?.ronda?.mesas || [];
const resuelta = mesasAhora.find((m) => m.id === m1.id);
comprobar(resuelta?.resultado?.juegos_a === 0 && resuelta?.resultado?.juegos_b === 2, "el ausente pierde 0-2", resuelta?.resultado);
comprobar(resuelta?.resultado?.estado === "confirmado", "y cuenta como resultado confirmado");

// Un segundo intento sobre la misma mesa no pisa nada.
const repetido = await admin.pedir(`/api/evento/admin/rondas/${rondaId}/ausente`, {
  metodo: "POST",
  cuerpo: { participante_id: m1.jugador_b.id },
});
comprobar(repetido.estado === 409, "una mesa ya resuelta no se puede volver a marcar", repetido.datos?.codigo);

// Y la clasificacion cuenta las victorias por ausencia.
const clasif = panel2.datos?.clasificacion || [];
const ganador = clasif.find((f) => f.participante_id === m1.jugador_b.id || f.id === m1.jugador_b.id);
comprobar(Boolean(ganador), "el que gana por ausencia esta en la clasificacion");

await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });

console.log(`\n${fallos === 0 ? "TODO BIEN" : `HAY ${fallos} FALLO(S)`}\n`);
process.exit(fallos === 0 ? 0 : 1);
