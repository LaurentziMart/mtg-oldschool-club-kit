// Corte final y cierre del torneo, de extremo a extremo. No toca WhatsApp real:
// solo mira lo que queda en la cola de mensajes.
//
// Verifica lo que fallo en la prueba real (2 rondas de suizo con Top 4):
//   - Acabado el suizo, el panel ofrece generar las semifinales (1.º-4.º y
//     2.º-3.º) y despues la final con los ganadores.
//   - En el corte no se admiten empates.
//   - Al confirmarse la final, el torneo termina solo: evento finalizado, rondas
//     cerradas y clasificacion final en el grupo y en el movil de cada jugador.
//   - Sin corte, termina al confirmarse la ultima mesa del suizo.
//   - "Finalizar evento" a mano tambien publica la clasificacion.
//
// OJO: archiva los eventos ACTIVOS de la base contra la que se lanza. Usala con
// el servidor aislado:
//   npx.cmd wrangler pages dev public --port 8798 --persist-to .wrangler/estado-e2e
//   node tests/e2e/top-y-final.mjs http://127.0.0.1:8798

import { readFileSync } from "node:fs";

const BASE = process.argv[2] || "http://127.0.0.1:8798";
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

const mismos = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function main() {
  console.log(`\nTop del corte y final del torneo contra ${BASE} (sin WhatsApp real)\n`);
  if (/:8788(\/|$)/.test(BASE)) {
    console.log("Esta prueba archiva los eventos activos: lanzala contra el servidor aislado (puerto 8798).");
    process.exit(1);
  }

  const vars = leerDevVars();
  const admin = crearCliente();
  const login = await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD } });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  // Solo puede haber un evento activo a la vez.
  const previos = await admin.pedir("/api/evento/admin/eventos");
  for (const e of previos.datos?.eventos || []) {
    if (["inscripcion", "en_curso", "top_cut"].includes(e.estado)) {
      await admin.pedir(`/api/evento/admin/eventos/${e.id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
    }
  }

  async function prepararEvento(nombre, config, nombres) {
    const evento = await admin.pedir("/api/evento/admin/eventos", { metodo: "POST", cuerpo: { nombre, minutos_ronda: 50, ...config } });
    const eventoId = evento.datos.id;
    const jugadores = [];
    for (const n of nombres) {
      const r = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre: n } });
      jugadores.push({ id: r.datos.id, nombre: n, cliente: crearCliente(tokenDeEnlace(r.datos.enlace)) });
    }
    await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "inscripcion" } });
    await admin.pedir("/api/evento/admin/whatsapp", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", activo: true } });
    return {
      eventoId,
      jugadores,
      porId: new Map(jugadores.map((j) => [j.id, j])),
      panel: async () => (await admin.pedir(`/api/evento/admin/panel?evento_id=${eventoId}`)).datos,
      cola: async () => (await admin.pedir(`/api/evento/admin/whatsapp?evento_id=${eventoId}`)).datos.mensajes,
      generar: (cuerpo = {}) => admin.pedir("/api/evento/admin/rondas", { metodo: "POST", cuerpo: { evento_id: eventoId, ...cuerpo } }),
      reloj: (rondaId, accion) => admin.pedir(`/api/evento/admin/rondas/${rondaId}/reloj`, { metodo: "POST", cuerpo: { accion } }),
      publicar: (rondaId) => admin.pedir(`/api/evento/admin/rondas/${rondaId}/publicar`, { metodo: "POST", cuerpo: { confirmado: true } }),
    };
  }

  async function jugarMesa(porId, mesa, juegosA, juegosB) {
    const a = porId.get(mesa.jugadorA);
    const b = porId.get(mesa.jugadorB);
    const envio = await a.cliente.pedir("/api/evento/resultado", { metodo: "POST", cuerpo: { juegos_mios: juegosA, juegos_rival: juegosB } });
    return b.cliente.pedir("/api/evento/resultado/confirmar", { metodo: "POST", cuerpo: { propuesta_id: envio.datos.propuesta_id, confirmar: true } });
  }

  // =========================================================================
  //  A. Suizo de 2 rondas con Top 4
  // =========================================================================
  console.log("1. Suizo de 2 rondas con Top 4");
  const t = await prepararEvento("Prueba Top 4", { rondas_suizas: 2, plazas_corte: 4 }, ["Ana", "Bruno", "Carla", "Dario", "Eva", "Fran"]);
  const orden = new Map(t.jugadores.map((j, i) => [j.id, i]));

  for (const numero of [1, 2]) {
    const r = await t.generar();
    comprobar(r.estado === 201 && r.datos.fase === "suizo" && r.datos.numero === numero, `ronda ${numero} del suizo generada`);
    await t.publicar(r.datos.ronda_id);
    await t.reloj(r.datos.ronda_id, "iniciar");
    // Gana siempre quien va antes en la lista: clasificacion clara y previsible.
    for (const mesa of r.datos.emparejamientos.filter((m) => !m.bye)) {
      const aGana = orden.get(mesa.jugadorA) < orden.get(mesa.jugadorB);
      await jugarMesa(t.porId, mesa, aGana ? 2 : 0, aGana ? 0 : 2);
    }
    const cierre = await t.reloj(r.datos.ronda_id, "cerrar");
    comprobar(cierre.estado === 200 && cierre.datos.torneo_finalizado === false, `ronda ${numero} cerrada sin terminar el torneo`);
  }

  let p = await t.panel();
  comprobar(p.evento.estado === "en_curso", "con Top 4, acabar el suizo NO termina el torneo");
  comprobar(p.corte && p.corte.paso === "semifinales" && p.corte.plazas === 4, `el panel ofrece las semifinales del Top 4 (${JSON.stringify(p.corte)})`);
  comprobar(!(await t.cola()).some((m) => m.texto.startsWith("Clasificación final")), "todavia no sale la clasificacion final");
  const suizo = p.clasificacion;
  const semilla = (n) => suizo[n - 1].id;
  const nombre = (id) => t.porId.get(id).nombre;

  // =========================================================================
  //  B. Semifinales
  // =========================================================================
  console.log("\n2. Semifinales");
  let sf = await t.generar();
  comprobar(sf.estado === 201 && sf.datos.fase === "semifinales" && sf.datos.emparejamientos.length === 2, "se generan las semifinales con 2 mesas");
  const cruces = (datos) => datos.emparejamientos.map((m) => [m.jugadorA, m.jugadorB]);
  comprobar(mismos(cruces(sf.datos), [[semilla(1), semilla(4)], [semilla(2), semilla(3)]]), "cruces 1.º contra 4.º y 2.º contra 3.º");
  comprobar(sf.datos.emparejamientos[0].semillaA === 1 && sf.datos.emparejamientos[0].semillaB === 4, "cada mesa lleva el puesto del suizo");

  const sfOtra = await t.generar({ regenerar: true });
  comprobar(sfOtra.estado === 201 && mismos(cruces(sfOtra.datos), cruces(sf.datos)), "regenerar la propuesta da el mismo cuadro");
  sf = sfOtra;
  comprobar((await t.panel()).rondas.length === 3, "la propuesta anterior se sustituye, no se acumula");

  await t.publicar(sf.datos.ronda_id);
  p = await t.panel();
  comprobar(p.evento.estado === "top_cut", "al publicar las semifinales el evento pasa a Top");
  await t.reloj(sf.datos.ronda_id, "iniciar");

  let mensajes = await t.cola();
  const esperadoSemis = `Semifinales del Top 4\nMesa 1: ${nombre(semilla(1))} (1.º) - ${nombre(semilla(4))} (4.º)\nMesa 2: ${nombre(semilla(2))} (2.º) - ${nombre(semilla(3))} (3.º)`;
  comprobar(mensajes.some((m) => m.texto === esperadoSemis), `mensaje de emparejamientos del corte: ${JSON.stringify(esperadoSemis)}`);
  comprobar(mensajes.some((m) => m.texto === "Comienzan las semifinales.\nTiempo: 50 minutos."), "mensaje de inicio de las semifinales");

  const fuera = t.jugadores.find((j) => ![semilla(1), semilla(2), semilla(3), semilla(4)].includes(j.id));
  let vista = (await fuera.cliente.pedir("/api/evento/mi-estado")).datos;
  comprobar(vista.ronda && vista.ronda.titulo === "Semifinales" && !vista.emparejamiento, "quien no entra en el corte ve la fase sin mesa");
  comprobar(/entre los mejores del suizo/.test(vista.mensaje || ""), `y un mensaje claro: ${JSON.stringify(vista.mensaje)}`);
  vista = (await t.porId.get(semilla(1)).cliente.pedir("/api/evento/mi-estado")).datos;
  comprobar(vista.emparejamiento && vista.emparejamiento.mesa === 1 && vista.ronda.fase === "semifinales", "el 1.º ve su mesa de semifinales");

  const empate = await t.porId.get(semilla(1)).cliente.pedir("/api/evento/resultado", { metodo: "POST", cuerpo: { juegos_mios: 1, juegos_rival: 1 } });
  comprobar(empate.estado === 400 && empate.datos.codigo === "empate_no_permitido", "en el corte no se admite un empate");

  const [mesa1, mesa2] = sf.datos.emparejamientos;
  // Mesa 1: gana el 4.º, comunicado por los jugadores.
  await jugarMesa(t.porId, { jugadorA: mesa1.jugadorB, jugadorB: mesa1.jugadorA }, 2, 1);
  // Mesa 2: gana el 2.º, lo apunta el organizador.
  const porAdmin = await admin.pedir(`/api/evento/admin/resultados/${mesa2.id}`, { metodo: "POST", cuerpo: { juegos_a: 2, juegos_b: 0 } });
  comprobar(porAdmin.estado === 200 && porAdmin.datos.torneo_finalizado === false, "el organizador apunta una semifinal sin terminar el torneo");

  mensajes = await t.cola();
  const resultadoSemi = `Semifinales - Mesa 1\n${nombre(semilla(1))} 1-2 ${nombre(semilla(4))}\n${nombre(semilla(4))} pasa a la final.`;
  comprobar(mensajes.some((m) => m.texto === resultadoSemi), `resultado de semifinal: ${JSON.stringify(resultadoSemi)}`);
  comprobar(mensajes.some((m) => m.texto.startsWith(`Semifinales - Mesa 2\n${nombre(semilla(2))} 2-0 ${nombre(semilla(3))}\n${nombre(semilla(2))} pasa a la final.`)), "resultado de la otra semifinal");

  await t.reloj(sf.datos.ronda_id, "cerrar");
  p = await t.panel();
  comprobar(p.corte.paso === "final" && p.evento.estado === "top_cut", "cerradas las semifinales, toca la final");

  // =========================================================================
  //  C. Final y cierre automatico
  // =========================================================================
  console.log("\n3. Final y cierre automatico");
  const fin = await t.generar();
  comprobar(fin.estado === 201 && fin.datos.fase === "final" && fin.datos.emparejamientos.length === 1, "se genera la final");
  const cruceFinal = fin.datos.emparejamientos[0];
  comprobar(cruceFinal.jugadorA === semilla(4) && cruceFinal.jugadorB === semilla(2), "la juegan los ganadores de las semifinales, respetando las llaves");
  comprobar(cruceFinal.semillaA === 4 && cruceFinal.semillaB === 2, "con su puesto del suizo");
  await t.publicar(fin.datos.ronda_id);
  await t.reloj(fin.datos.ronda_id, "iniciar");
  mensajes = await t.cola();
  comprobar(mensajes.some((m) => m.texto === `Final del Top 4\nMesa 1: ${nombre(semilla(4))} (4.º) - ${nombre(semilla(2))} (2.º)`), "mensaje de emparejamiento de la final");
  comprobar(mensajes.some((m) => m.texto === "Comienza la final.\nTiempo: 50 minutos."), "mensaje de inicio de la final");

  vista = (await t.porId.get(semilla(1)).cliente.pedir("/api/evento/mi-estado")).datos;
  comprobar(vista.mensaje === "Has quedado fuera del cuadro. Ahora se juega la final.", `el eliminado en semifinales lo ve claro: ${JSON.stringify(vista.mensaje)}`);

  // Gana el 2.º (jugador B de la final): lo comunica el y lo confirma el rival.
  const confirmacion = await jugarMesa(t.porId, { jugadorA: semilla(2), jugadorB: semilla(4) }, 2, 1);
  comprobar(confirmacion.estado === 200, "el finalista confirma el resultado de la final");

  p = await t.panel();
  comprobar(p.evento.estado === "finalizado", "al confirmarse la final, el evento queda FINALIZADO solo");
  comprobar(p.rondas.every((r) => r.estado === "cerrada"), "todas las rondas quedan cerradas");
  comprobar(p.corte.paso === "terminado", "el panel da el torneo por terminado");
  const esperado = [semilla(2), semilla(4), semilla(1), semilla(3)];
  comprobar(p.clasificacion_final && mismos(p.clasificacion_final.slice(0, 4).map((f) => f.id), esperado), "clasificacion final: campeon, finalista y semifinalistas");
  comprobar(mismos(p.clasificacion_final.slice(0, 4).map((f) => f.fase), ["campeon", "final", "semifinales", "semifinales"]), "con la fase a la que llego cada uno");
  comprobar(p.clasificacion_final.length === 6 && p.clasificacion_final[4].fase === null, "y despues el resto por el suizo");

  mensajes = await t.cola();
  const iFinal = mensajes.findIndex((m) => m.texto === `Final\n${nombre(semilla(4))} 1-2 ${nombre(semilla(2))}\n¡${nombre(semilla(2))} gana el torneo!`);
  const iClasif = mensajes.findIndex((m) => m.texto.startsWith("Clasificación final de Prueba Top 4\n"));
  comprobar(iFinal >= 0, "sale el resultado de la final con el ganador del torneo");
  comprobar(iClasif >= 0, "sale la clasificacion final al grupo");
  // La cola viene de la mas nueva a la mas antigua.
  comprobar(iClasif >= 0 && iFinal > iClasif, "primero el resultado de la final y despues la clasificacion");
  const lineas = iClasif >= 0 ? mensajes[iClasif].texto.split("\n") : [];
  comprobar(lineas[1] === `1. ${nombre(semilla(2))} · gana el torneo` && lineas[2] === `2. ${nombre(semilla(4))} · finalista`, `texto de la clasificacion: ${JSON.stringify(lineas.slice(0, 3))}`);
  comprobar(lineas.length === 7 && / pts?$/.test(lineas[6]), "los que no entraron en el corte, con sus puntos");

  vista = (await t.porId.get(semilla(2)).cliente.pedir("/api/evento/mi-estado")).datos;
  comprobar(vista.evento.estado === "finalizado" && vista.mensaje === "El torneo ha terminado. ¡Gracias por jugar!", "el campeon ve que el torneo ha terminado");
  comprobar(vista.clasificacion_final && vista.clasificacion_final[0].soy_yo === true && vista.posicion.final === true && vista.posicion.posicion === 1, "y la clasificacion final, marcandole como 1.º");
  vista = (await fuera.cliente.pedir("/api/evento/mi-estado")).datos;
  const miFila = (vista.clasificacion_final || []).find((f) => f.soy_yo);
  comprobar(miFila && miFila.fase === null && !("id" in miFila), "quien no entro en el corte tambien la ve, sin ids de nadie");

  const otra = await t.generar();
  comprobar(otra.estado === 409, "con el torneo terminado no se generan mas rondas");
  const reenvio = await admin.pedir("/api/evento/admin/whatsapp", { metodo: "POST", cuerpo: { evento_id: t.eventoId, accion: "clasificacion_final" } });
  comprobar(reenvio.estado === 201, "el organizador puede volver a publicar la clasificacion");
  comprobar((await t.cola()).filter((m) => m.texto.startsWith("Clasificación final")).length === 2, "y sale otra vez, sin pisar la anterior");

  // =========================================================================
  //  D. Sin corte: termina con la ultima mesa del suizo
  // =========================================================================
  console.log("\n4. Sin corte: termina con la ultima mesa");
  const s = await prepararEvento("Prueba sin corte", { rondas_suizas: 1, plazas_corte: 0 }, ["Gala", "Hugo", "Irene", "Jon"]);
  const r1 = await s.generar();
  await s.publicar(r1.datos.ronda_id);
  await s.reloj(r1.datos.ronda_id, "iniciar");
  const [ma, mb] = r1.datos.emparejamientos;
  await jugarMesa(s.porId, ma, 2, 0);
  comprobar((await s.panel()).evento.estado === "en_curso", "con una mesa aun jugando, sigue en curso");
  const ultima = await admin.pedir(`/api/evento/admin/resultados/${mb.id}`, { metodo: "POST", cuerpo: { juegos_a: 1, juegos_b: 1 } });
  comprobar(ultima.estado === 200 && ultima.datos.torneo_finalizado === true, "al apuntar la ultima mesa (un empate vale en el suizo), el torneo termina");
  p = await s.panel();
  comprobar(p.evento.estado === "finalizado" && p.rondas[0].estado === "cerrada", "evento finalizado y ronda cerrada");
  comprobar((await s.cola()).some((m) => m.texto.startsWith("Clasificación final de Prueba sin corte\n1. ")), "sale la clasificacion final");

  // =========================================================================
  //  E. Corte reducido y "Finalizar evento" a mano
  // =========================================================================
  console.log("\n5. Corte reducido y finalizar a mano");
  const m = await prepararEvento("Prueba a mano", { rondas_suizas: 1, plazas_corte: 8 }, ["Kai", "Lia", "Mar", "Noa", "Oto"]);
  const rm = await m.generar();
  await m.publicar(rm.datos.ronda_id);
  for (const mesa of rm.datos.emparejamientos.filter((x) => !x.bye)) await jugarMesa(m.porId, mesa, 2, 0);
  await m.reloj(rm.datos.ronda_id, "cerrar");
  p = await m.panel();
  comprobar(p.evento.estado === "en_curso" && p.corte.paso === "semifinales" && p.corte.plazas === 4, "con 5 jugadores, el Top 8 se juega como Top 4");
  const smano = await m.generar();
  comprobar(smano.estado === 201 && smano.datos.avisos.some((a) => a.tipo === "corte_reducido"), "y la propuesta lo avisa");
  const manual = await admin.pedir(`/api/evento/admin/eventos/${m.eventoId}`, { metodo: "PATCH", cuerpo: { estado: "finalizado" } });
  comprobar(manual.estado === 200 && manual.datos.clasificacion_publicada === true, "«Finalizar evento» a mano publica la clasificacion");
  p = await m.panel();
  comprobar(p.evento.estado === "finalizado" && p.rondas.length === 1, "y descarta la propuesta que no llego a publicarse");

  // =========================================================================
  //  F. La web del club y limpieza
  // =========================================================================
  console.log("\n6. La web del club");
  for (const ruta of ["/api/posts", "/api/events", "/api/galleries"]) {
    comprobar((await crearCliente().pedir(ruta)).estado === 200, `${ruta} responde 200`);
  }
  for (const id of [t.eventoId, s.eventoId, m.eventoId]) {
    await admin.pedir(`/api/evento/admin/eventos/${id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
  }

  console.log(`\n${fallos === 0 ? "TODO CORRECTO" : "HAY FALLOS"}: ${pasos - fallos}/${pasos} comprobaciones\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("Error:", e);
  process.exit(1);
});
