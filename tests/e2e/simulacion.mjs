// Simulacion integra del evento contra un servidor real.
//
// Recorre el camino completo que exige el criterio de aceptacion: el
// organizador crea el evento, registra 30 personas, cada una entra con su QR,
// se generan y publican cinco rondas, los jugadores comunican resultados que
// el rival confirma, uno los rechaza, alguien se retira provocando bye, y se
// comprueba la clasificacion final.
//
// No usa datos reales de ninguna persona: los nombres son sinteticos.
//
// Uso:
//   1. npm run dev            (en otra terminal, puerto 8788 por defecto)
//   2. node tests/e2e/simulacion.mjs [url] [jugadores]

import { readFileSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:8788";
const JUGADORES = Number(process.argv[3] || 30);

const vars = leerDevVars();
const ADMIN_USER = vars.ADMIN_USER || "admin";
const ADMIN_PASSWORD = vars.ADMIN_PASSWORD;

let fallos = 0;
let pasos = 0;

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

function comprobar(condicion, mensaje) {
  pasos++;
  if (condicion) {
    console.log(`  ok   ${mensaje}`);
  } else {
    fallos++;
    console.log(`  FALLO ${mensaje}`);
  }
  return Boolean(condicion);
}

// Cliente HTTP minimo que conserva cookies, como haria un movil.
// El enlace del QR lleva el token en el fragmento: /evento/#t=<token>
function tokenDeEnlace(enlace) {
  const i = String(enlace || "").indexOf("#t=");
  return i >= 0 ? enlace.slice(i + 3) : null;
}

// Cliente HTTP minimo que conserva cookies y, si se le da, envia el token del QR.
function crearCliente(token = null) {
  const cookies = new Map();
  return {
    cookies,
    async pedir(ruta, { metodo = "GET", cuerpo = null, csrf = null } = {}) {
      const cabeceras = { "Content-Type": "application/json" };
      if (token) cabeceras.Authorization = `Bearer ${token}`;
      if (cookies.size > 0) {
        cabeceras.Cookie = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
      }
      if (csrf) cabeceras["X-CSRF-Token"] = csrf;

      const respuesta = await fetch(`${BASE}${ruta}`, {
        method: metodo,
        headers: cabeceras,
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        redirect: "manual",
      });

      for (const [nombre, valor] of respuesta.headers) {
        if (nombre.toLowerCase() !== "set-cookie") continue;
        for (const trozo of valor.split(/,(?=[^;]+=)/)) {
          const par = trozo.trim().split(";")[0];
          const i = par.indexOf("=");
          if (i > 0) cookies.set(par.slice(0, i), par.slice(i + 1));
        }
      }

      let datos = null;
      const texto = await respuesta.text();
      try {
        datos = JSON.parse(texto);
      } catch {
        datos = { _texto: texto.slice(0, 200) };
      }
      return { estado: respuesta.status, datos };
    },
  };
}

async function main() {
  console.log(`\nSimulacion del evento contra ${BASE} con ${JUGADORES} jugadores\n`);

  if (!ADMIN_PASSWORD) {
    console.log("  FALLO no se pudo leer ADMIN_PASSWORD de .dev.vars");
    process.exit(1);
  }

  // --- El organizador entra y crea el evento -------------------------
  console.log("1. Configuracion del evento");
  const admin = crearCliente();
  const login = await admin.pedir("/api/login", {
    metodo: "POST",
    cuerpo: { user: ADMIN_USER, password: ADMIN_PASSWORD },
  });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  // Solo puede haber un evento admitiendo acceso a la vez: se archivan los
  // que hubiera de pruebas anteriores.
  const previos = await admin.pedir("/api/evento/admin/eventos");
  for (const e of previos.datos?.eventos || []) {
    if (["inscripcion", "en_curso", "top_cut"].includes(e.estado)) {
      await admin.pedir(`/api/evento/admin/eventos/${e.id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
    }
  }

  const creado = await admin.pedir("/api/evento/admin/eventos", {
    metodo: "POST",
    cuerpo: {
      nombre: `Simulacion ${new Date().toISOString().slice(0, 19)}`,
      fecha: "2026-12-21",
      rondas_suizas: 5,
      minutos_ronda: 50,
      plazas_corte: 8,
      max_jugadores: Math.max(JUGADORES, 30),
    },
  });
  const eventoId = creado.datos?.id;
  if (!comprobar(Boolean(eventoId), "se crea el evento con su torneo y niveles")) process.exit(1);

  // --- Registro de participantes -------------------------------------
  console.log("\n2. Registro de participantes");
  const jugadores = [];
  for (let i = 0; i < JUGADORES; i++) {
    const nombre = `Jugador Sintetico ${String(i + 1).padStart(2, "0")}`;
    const r = await admin.pedir("/api/evento/admin/participantes", {
      metodo: "POST",
      cuerpo: { evento_id: eventoId, nombre, consiente_foto: false },
    });
    if (!r.datos?.id || !r.datos?.enlace) {
      comprobar(false, `alta de ${nombre}: ${JSON.stringify(r.datos)}`);
      process.exit(1);
    }
    const token = tokenDeEnlace(r.datos.enlace);
    jugadores.push({ id: r.datos.id, nombre, enlace: r.datos.enlace, token, cliente: crearCliente(token), csrf: null });
  }
  comprobar(jugadores.length === JUGADORES, `${JUGADORES} participantes registrados, cada uno con su QR`);
  comprobar(new Set(jugadores.map((j) => j.token)).size === JUGADORES, "no hay dos tokens iguales");

  const activado = await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, {
    metodo: "PATCH",
    cuerpo: { estado: "inscripcion" },
  });
  comprobar(activado.datos?.estado === "inscripcion", "el evento abre el acceso de jugadores");

  // --- Cada jugador entra con su QR personal -------------------------
  console.log("\n3. Acceso de los jugadores con su QR");
  comprobar(
    jugadores.every((x) => /\/evento\/#t=[A-Za-z0-9_-]{22}$/.test(x.enlace)),
    "cada enlace lleva el token en el fragmento #t=, que nunca viaja al servidor"
  );
  for (const x of jugadores) {
    const r = await x.cliente.pedir("/api/evento/mi-estado");
    if (r.estado !== 200 || r.datos?.participante?.id !== x.id) {
      comprobar(false, `${x.nombre} no pudo entrar con su QR: ${JSON.stringify(r.datos).slice(0, 160)}`);
      process.exit(1);
    }
  }
  comprobar(true, `los ${JUGADORES} jugadores entran con su QR y ven sus propios datos`);

  const sinToken = await crearCliente().pedir("/api/evento/mi-estado");
  comprobar(sinToken.estado === 401, "sin token no se accede");

  const tokenFalso = await crearCliente("A".repeat(43)).pedir("/api/evento/mi-estado");
  comprobar(tokenFalso.estado === 401, "un token inventado es rechazado");

  // Volver a mostrar el QR de alguien invalida el anterior.
  const regenerado = jugadores[1];
  const tokenViejo = regenerado.token;
  const nuevoQr = await admin.pedir(`/api/evento/admin/participantes/${regenerado.id}/token`, { metodo: "POST", cuerpo: {} });
  regenerado.token = tokenDeEnlace(nuevoQr.datos.enlace);
  regenerado.cliente = crearCliente(regenerado.token);
  const conViejo = await crearCliente(tokenViejo).pedir("/api/evento/mi-estado");
  comprobar(conViejo.estado === 401, "al regenerar el QR, el token anterior deja de valer");
  const conNuevo = await regenerado.cliente.pedir("/api/evento/mi-estado");
  comprobar(conNuevo.estado === 200, "el QR nuevo da acceso");

  // Via de respaldo: PIN regenerado por el organizador y cookie de sesion.
  const respaldo = jugadores[2];
  const pinNuevo = await admin.pedir(`/api/evento/admin/participantes/${respaldo.id}/pin`, { metodo: "POST", cuerpo: {} });
  const clienteCookie = crearCliente();
  const conPin = await clienteCookie.pedir("/api/evento/entrar", {
    metodo: "POST",
    cuerpo: { participante_id: respaldo.id, pin: pinNuevo.datos.pin },
  });
  comprobar(conPin.datos?.ok === true, "la via de respaldo con PIN sigue funcionando");
  const cookieSinCsrf = await clienteCookie.pedir("/api/evento/resultado", {
    metodo: "POST",
    cuerpo: { juegos_mios: 2, juegos_rival: 0 },
  });
  comprobar(cookieSinCsrf.estado === 403, "con cookie de sesion, sin token CSRF se rechaza");

  // --- Cinco rondas suizas -------------------------------------------
  console.log("\n4. Cinco rondas suizas");
  let retirado = null;
  const enfrentamientos = new Set();
  const byesPorJugador = new Map();

  for (let ronda = 1; ronda <= 5; ronda++) {
    // Una retirada antes de la ronda 3 fuerza numero impar y por tanto bye.
    if (ronda === 3 && JUGADORES % 2 === 0) {
      retirado = jugadores[JUGADORES - 1];
      const r = await admin.pedir(`/api/evento/admin/participantes/${retirado.id}`, {
        metodo: "PATCH",
        cuerpo: { estado: "retirado", motivo: "Simulacion: se marcha antes de la ronda 3" },
      });
      comprobar(r.datos?.ok === true, `ronda ${ronda}: ${retirado.nombre} se retira`);
    }

    const generada = await admin.pedir("/api/evento/admin/rondas", {
      metodo: "POST",
      cuerpo: { evento_id: eventoId },
    });
    if (generada.estado !== 201) {
      comprobar(false, `ronda ${ronda}: no se genero (${JSON.stringify(generada.datos).slice(0, 200)})`);
      process.exit(1);
    }
    const rondaId = generada.datos.ronda_id;
    const mesas = generada.datos.emparejamientos;

    // Invariantes del emparejamiento.
    const activos = jugadores.filter((j) => !retirado || j.id !== retirado.id).length;
    const conBye = mesas.filter((m) => m.bye);
    const emparejados = new Set();
    for (const m of mesas) {
      emparejados.add(m.jugadorA);
      if (m.jugadorB) emparejados.add(m.jugadorB);
      if (!m.bye) {
        const clave = [m.jugadorA, m.jugadorB].sort().join("|");
        if (enfrentamientos.has(clave)) comprobar(false, `ronda ${ronda}: REPETICION ${m.nombreA} vs ${m.nombreB}`);
        enfrentamientos.add(clave);
      } else {
        byesPorJugador.set(m.jugadorA, (byesPorJugador.get(m.jugadorA) || 0) + 1);
      }
    }
    comprobar(emparejados.size === activos, `ronda ${ronda}: los ${activos} activos tienen mesa`);
    comprobar(conBye.length === activos % 2, `ronda ${ronda}: ${activos % 2} bye(s), como corresponde`);

    const publicada = await admin.pedir(`/api/evento/admin/rondas/${rondaId}/publicar`, {
      metodo: "POST",
      cuerpo: { confirmado: true },
    });
    comprobar(publicada.datos?.ok === true, `ronda ${ronda}: publicada`);

    await admin.pedir(`/api/evento/admin/rondas/${rondaId}/reloj`, { metodo: "POST", cuerpo: { accion: "iniciar" } });

    // Un jugador consulta su mesa.
    if (ronda === 1) {
      const vista = await jugadores[0].cliente.pedir("/api/evento/ronda");
      comprobar(
        vista.datos?.emparejamiento != null && vista.datos?.reloj?.segundos_restantes > 0,
        "ronda 1: el jugador ve mesa, rival y reloj en marcha"
      );
    }

    // Resultados: uno comunica, el rival confirma.
    const porId = new Map(jugadores.map((j) => [j.id, j]));
    let rechazoProbado = ronda !== 2; // en la ronda 2 se prueba un rechazo

    for (const m of mesas) {
      if (m.bye) continue;
      const a = porId.get(m.jugadorA);
      const b = porId.get(m.jugadorB);
      if (!a || !b) continue;

      const resultado = elegirResultado(m.mesa);
      const enviado = await a.cliente.pedir("/api/evento/resultado", {
        metodo: "POST",
        cuerpo: {
          juegos_mios: resultado.a,
          juegos_rival: resultado.b,
          clave_idempotencia: `sim:r${ronda}:m${m.mesa}:${a.id}`,
        },
        csrf: a.csrf,
      });
      if (enviado.estado !== 201 && enviado.datos?.repetida !== true) {
        comprobar(false, `ronda ${ronda} mesa ${m.mesa}: envio fallido ${JSON.stringify(enviado.datos)}`);
        continue;
      }
      const propuestaId = enviado.datos.propuesta_id;

      // Reenvio identico: no debe duplicar nada.
      if (ronda === 1 && m.mesa === 1) {
        const repetido = await a.cliente.pedir("/api/evento/resultado", {
          metodo: "POST",
          cuerpo: {
            juegos_mios: resultado.a,
            juegos_rival: resultado.b,
            clave_idempotencia: `sim:r${ronda}:m${m.mesa}:${a.id}`,
          },
          csrf: a.csrf,
        });
        comprobar(repetido.datos?.repetida === true, "reenviar con la misma clave no duplica el resultado");

        // Un tercero no puede tocar esa mesa.
        const intruso = jugadores.find((j) => j.id !== a.id && j.id !== b.id);
        const ajeno = await intruso.cliente.pedir("/api/evento/resultado/confirmar", {
          metodo: "POST",
          cuerpo: { propuesta_id: propuestaId, confirmar: true },
          csrf: intruso.csrf,
        });
        comprobar(ajeno.estado === 403, "un jugador no puede confirmar una mesa ajena");

        // Quien propone no puede confirmarse a si mismo.
        const autoconfirma = await a.cliente.pedir("/api/evento/resultado/confirmar", {
          metodo: "POST",
          cuerpo: { propuesta_id: propuestaId, confirmar: true },
          csrf: a.csrf,
        });
        comprobar(autoconfirma.estado === 403, "quien comunica el resultado no puede confirmarlo");

        // Sin credenciales no se confirma nada.
        const anonimo = await crearCliente().pedir("/api/evento/resultado/confirmar", {
          metodo: "POST",
          cuerpo: { propuesta_id: propuestaId, confirmar: true },
        });
        comprobar(anonimo.estado === 401, "sin credenciales no se puede confirmar");
      }

      // En la ronda 2, la primera mesa se rechaza para provocar disputa.
      if (!rechazoProbado) {
        const rechazo = await b.cliente.pedir("/api/evento/resultado/confirmar", {
          metodo: "POST",
          cuerpo: { propuesta_id: propuestaId, confirmar: false },
          csrf: b.csrf,
        });
        comprobar(rechazo.datos?.estado === "en_disputa", "ronda 2: un rechazo deja la mesa en disputa");
        rechazoProbado = true;

        // El organizador resuelve la disputa. El motivo es opcional.
        const resuelto = await admin.pedir(`/api/evento/admin/resultados/${m.id}`, {
          metodo: "POST",
          cuerpo: { juegos_a: resultado.a, juegos_b: resultado.b },
        });
        comprobar(resuelto.datos?.estado === "confirmado", "el organizador resuelve la disputa");
        comprobar(resuelto.datos?.version === 2, "la correccion crea una version nueva, sin borrar la anterior");
        continue;
      }

      const confirmado = await b.cliente.pedir("/api/evento/resultado/confirmar", {
        metodo: "POST",
        cuerpo: { propuesta_id: propuestaId, confirmar: true },
        csrf: b.csrf,
      });
      if (confirmado.datos?.estado !== "confirmado") {
        comprobar(false, `ronda ${ronda} mesa ${m.mesa}: no se confirmo ${JSON.stringify(confirmado.datos)}`);
      }
    }

    const cerrada = await admin.pedir(`/api/evento/admin/rondas/${rondaId}/reloj`, {
      metodo: "POST",
      cuerpo: { accion: "cerrar", forzar: true },
    });
    comprobar(cerrada.datos?.ok === true, `ronda ${ronda}: cerrada con snapshot de clasificacion`);
  }

  // --- Comprobaciones finales ----------------------------------------
  console.log("\n5. Clasificacion final");
  const clasificacion = await admin.pedir("/api/evento/clasificacion");
  const filas = clasificacion.datos?.clasificacion || [];
  comprobar(filas.length === JUGADORES, `la clasificacion incluye a los ${JUGADORES} participantes`);

  const ordenCorrecto = filas.every((f, i) => i === 0 || filas[i - 1].puntos >= f.puntos);
  comprobar(ordenCorrecto, "la clasificacion esta ordenada por puntos");

  const desempatesOrdenados = filas.every((f, i) => {
    if (i === 0) return true;
    const p = filas[i - 1];
    if (p.puntos !== f.puntos) return true;
    if (Math.abs(p.omwp - f.omwp) > 1e-9) return p.omwp > f.omwp;
    if (Math.abs(p.gwp - f.gwp) > 1e-9) return p.gwp > f.gwp;
    return true;
  });
  comprobar(desempatesOrdenados, "a igualdad de puntos, manda OMWP y despues GWP");

  const byesRepetidos = [...byesPorJugador.values()].filter((n) => n > 1);
  comprobar(byesRepetidos.length === 0, "nadie recibio mas de un bye");

  if (retirado) {
    const filaRetirado = filas.find((f) => f.id === retirado.id);
    comprobar(Boolean(filaRetirado), "el jugador retirado sigue en la clasificacion con su historial");
    comprobar(filaRetirado?.retirado === true, "el jugador retirado aparece marcado como tal");
  }

  const totalPuntos = filas.reduce((s, f) => s + f.puntos, 0);
  comprobar(totalPuntos > 0, `se repartieron ${totalPuntos} puntos en total`);

  // La web del club tiene que seguir intacta.
  console.log("\n6. La web del club sigue funcionando");
  for (const ruta of ["/api/posts", "/api/events", "/api/galleries"]) {
    const r = await crearCliente().pedir(ruta);
    comprobar(r.estado === 200, `${ruta} responde 200`);
  }

  console.log(`\n${fallos === 0 ? "TODO CORRECTO" : "HAY FALLOS"}: ${pasos - fallos}/${pasos} comprobaciones\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

// Reparte los ocho resultados que admite la interfaz, de forma determinista.
function elegirResultado(mesa) {
  const casos = [
    { a: 2, b: 0 },
    { a: 2, b: 1 },
    { a: 0, b: 2 },
    { a: 1, b: 2 },
    { a: 1, b: 0 }, // por tiempo
    { a: 1, b: 1 }, // empate por tiempo
    { a: 2, b: 0 },
    { a: 0, b: 0 }, // doble empate por tiempo
  ];
  return casos[(mesa - 1) % casos.length];
}

main().catch((e) => {
  console.error("Error en la simulacion:", e);
  process.exit(1);
});
