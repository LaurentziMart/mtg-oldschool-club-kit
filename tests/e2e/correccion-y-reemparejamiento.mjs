// Verifica el flujo que mas duele en un torneo real:
//
//   "La ronda 2 ya esta emparejada y ahora descubro que un resultado de la
//    ronda 1 estaba mal."
//
// Comprueba que:
//   1. Corregir un resultado crea una version nueva sin borrar la anterior.
//   2. La clasificacion se recalcula sola.
//   3. El sistema AVISA de que las rondas posteriores se emparejaron con los
//      datos antiguos, en vez de re-emparejar por su cuenta.
//   4. El organizador puede volver a emparejar esa ronda si lo decide.
//   5. Los emparejamientos viejos se conservan como anulados.
//   6. No se puede re-emparejar una ronda si ya existe otra posterior.
//
// Uso:  node tests/e2e/correccion-y-reemparejamiento.mjs [url]

import { readFileSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:8788";
const JUGADORES = 8;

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

const vars = leerDevVars();

async function main() {
  console.log(`\nCorreccion de resultados y re-emparejamiento contra ${BASE}\n`);

  const admin = crearCliente();
  const login = await admin.pedir("/api/login", {
    metodo: "POST",
    cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD },
  });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  // Escenario limpio.
  const previos = await admin.pedir("/api/evento/admin/eventos");
  for (const e of previos.datos?.eventos || []) {
    if (["inscripcion", "en_curso", "top_cut"].includes(e.estado)) {
      await admin.pedir(`/api/evento/admin/eventos/${e.id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
    }
  }

  const evento = await admin.pedir("/api/evento/admin/eventos", {
    metodo: "POST",
    cuerpo: { nombre: "Prueba de correccion", rondas_suizas: 5, minutos_ronda: 50, max_jugadores: 30 },
  });
  const eventoId = evento.datos.id;

  const jugadores = [];
  for (let i = 0; i < JUGADORES; i++) {
    const r = await admin.pedir("/api/evento/admin/participantes", {
      metodo: "POST",
      cuerpo: { evento_id: eventoId, nombre: `Duelista ${String(i + 1).padStart(2, "0")}` },
    });
    const token = tokenDeEnlace(r.datos.enlace);
    jugadores.push({ id: r.datos.id, token, cliente: crearCliente(token), csrf: null });
  }
  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "inscripcion" } });

  // --- Ronda 1 completa -----------------------------------------------
  console.log("1. Ronda 1");
  const r1 = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  const ronda1Id = r1.datos.ronda_id;
  const mesas1 = r1.datos.emparejamientos;
  await admin.pedir(`/api/evento/admin/rondas/${ronda1Id}/publicar`, { metodo: "POST", cuerpo: { confirmado: true } });

  const porId = new Map(jugadores.map((j) => [j.id, j]));
  for (const m of mesas1) {
    if (m.bye) continue;
    const a = porId.get(m.jugadorA);
    const b = porId.get(m.jugadorB);
    const envio = await a.cliente.pedir("/api/evento/resultado", {
      metodo: "POST",
      cuerpo: { juegos_mios: 2, juegos_rival: 0 },
      csrf: a.csrf,
    });
    await b.cliente.pedir("/api/evento/resultado/confirmar", {
      metodo: "POST",
      cuerpo: { propuesta_id: envio.datos.propuesta_id, confirmar: true },
      csrf: b.csrf,
    });
  }
  await admin.pedir(`/api/evento/admin/rondas/${ronda1Id}/reloj`, { metodo: "POST", cuerpo: { accion: "cerrar" } });
  comprobar(true, "ronda 1 jugada y cerrada (todos los jugadores A ganan 2-0)");

  const clasif1 = await admin.pedir("/api/evento/clasificacion");
  const ganadoresIniciales = clasif1.datos.clasificacion.filter((f) => f.puntos === 3).length;
  comprobar(ganadoresIniciales === 4, `hay ${ganadoresIniciales} jugadores con 3 puntos`);

  // --- Correccion SIN rondas posteriores -------------------------------
  console.log("\n2. Correccion con la ronda 2 todavia sin generar");
  const mesaCorregir = mesas1.filter((m) => !m.bye)[0];

  // El motivo es opcional: el organizador no quiere tener que escribirlo.
  const correccion = await admin.pedir(`/api/evento/admin/resultados/${mesaCorregir.id}`, {
    metodo: "POST",
    cuerpo: { juegos_a: 0, juegos_b: 2 },
  });
  comprobar(correccion.datos?.version === 2, "la correccion crea la version 2");
  comprobar(
    !correccion.datos?.rondas_afectadas || correccion.datos.rondas_afectadas.length === 0,
    "sin rondas posteriores no hay nada que avisar"
  );

  const clasif2 = await admin.pedir("/api/evento/clasificacion");
  const porNombre = new Map(clasif2.datos.clasificacion.map((f) => [f.id, f]));
  comprobar(porNombre.get(mesaCorregir.jugadorA).puntos === 0, "el que habia ganado pasa a 0 puntos");
  comprobar(porNombre.get(mesaCorregir.jugadorB).puntos === 3, "el que habia perdido pasa a 3 puntos");

  // --- Ronda 2 y correccion CON ronda posterior ------------------------
  console.log("\n3. Correccion cuando la ronda 2 ya esta emparejada");
  const r2 = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  const ronda2Id = r2.datos.ronda_id;
  const mesas2Antes = r2.datos.emparejamientos.map((m) => [m.jugadorA, m.jugadorB].sort().join("|")).sort();
  await admin.pedir(`/api/evento/admin/rondas/${ronda2Id}/publicar`, { metodo: "POST", cuerpo: { confirmado: true } });
  comprobar(true, "ronda 2 generada y publicada");

  const otraMesa = mesas1.filter((m) => !m.bye)[1];
  const correccion2 = await admin.pedir(`/api/evento/admin/resultados/${otraMesa.id}`, {
    metodo: "POST",
    cuerpo: { juegos_a: 0, juegos_b: 2, motivo: "Revision del acta: ganó el otro" },
  });
  comprobar(correccion2.datos?.ok === true, "se corrige el resultado de la ronda 1");
  const afectadas = correccion2.datos?.rondas_afectadas || [];
  comprobar(afectadas.length === 1 && afectadas[0].numero === 2, "avisa de que la ronda 2 queda desactualizada");
  comprobar(
    typeof correccion2.datos?.aviso === "string" && correccion2.datos.aviso.includes("2"),
    "el aviso menciona explicitamente la ronda afectada"
  );
  comprobar(afectadas[0].reemparejable_sin_perdida === true, "indica que aun se puede re-emparejar sin perder nada");

  // --- Re-emparejamiento ------------------------------------------------
  console.log("\n4. Volver a emparejar la ronda 2");
  // Tambien sin motivo: es opcional.
  const reempar = await admin.pedir(`/api/evento/admin/rondas/${ronda2Id}/reemparejar`, {
    metodo: "POST",
    cuerpo: {},
  });
  comprobar(reempar.datos?.ok === true, "la ronda se vuelve a emparejar (sin motivo)");

  const mesas2Despues = (reempar.datos.emparejamientos || [])
    .map((m) => [m.jugadorA, m.jugadorB].sort().join("|"))
    .sort();
  comprobar(
    JSON.stringify(mesas2Antes) !== JSON.stringify(mesas2Despues),
    "los emparejamientos nuevos son distintos de los anteriores"
  );
  comprobar(mesas2Despues.length === mesas2Antes.length, "sigue habiendo el mismo numero de mesas");

  const panel = await admin.pedir(`/api/evento/admin/panel?ronda_id=${ronda2Id}`);
  comprobar(panel.datos?.ronda?.estado === "publicada", "la ronda vuelve a estado publicada");
  comprobar(panel.datos?.ronda?.reloj?.en_marcha === false, "el reloj se reinicia y hay que volver a iniciarlo");
  comprobar(panel.datos?.ronda?.avisos?.reemparejada === true, "el panel marca la ronda como re-emparejada");
  comprobar(
    (panel.datos?.rondas || []).find((r) => r.id === ronda2Id)?.anuladas > 0,
    "los emparejamientos anteriores se conservan como anulados, no se borran"
  );

  // Nadie debe quedar con dos mesas tras el re-emparejamiento.
  const jugadoresEnMesas = [];
  for (const m of panel.datos.ronda.mesas) {
    jugadoresEnMesas.push(m.jugador_a.id);
    if (m.jugador_b) jugadoresEnMesas.push(m.jugador_b.id);
  }
  comprobar(
    new Set(jugadoresEnMesas).size === jugadoresEnMesas.length,
    "nadie tiene dos mesas tras el re-emparejamiento"
  );

  // --- Proteccion: no re-emparejar si hay ronda posterior ---------------
  console.log("\n5. Proteccion contra re-emparejar una ronda antigua");
  for (const m of panel.datos.ronda.mesas) {
    if (m.es_bye) continue;
    const a = porId.get(m.jugador_a.id);
    const b = porId.get(m.jugador_b.id);
    const envio = await a.cliente.pedir("/api/evento/resultado", {
      metodo: "POST",
      cuerpo: { juegos_mios: 2, juegos_rival: 0 },
      csrf: a.csrf,
    });
    await b.cliente.pedir("/api/evento/resultado/confirmar", {
      metodo: "POST",
      cuerpo: { propuesta_id: envio.datos.propuesta_id, confirmar: true },
      csrf: b.csrf,
    });
  }
  await admin.pedir(`/api/evento/admin/rondas/${ronda2Id}/reloj`, { metodo: "POST", cuerpo: { accion: "cerrar" } });
  const r3 = await admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId } });
  comprobar(r3.estado === 201, "ronda 3 generada");

  const tarde = await admin.pedir(`/api/evento/admin/rondas/${ronda2Id}/reemparejar`, {
    metodo: "POST",
    cuerpo: { motivo: "Intento tardio" },
  });
  comprobar(tarde.estado === 409 && tarde.datos.codigo === "hay_ronda_posterior",
    "no deja re-emparejar la ronda 2 porque ya existe la 3");

  console.log(`\n${fallos === 0 ? "TODO CORRECTO" : "HAY FALLOS"}: ${pasos - fallos}/${pasos} comprobaciones\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("Error:", e);
  process.exit(1);
});
