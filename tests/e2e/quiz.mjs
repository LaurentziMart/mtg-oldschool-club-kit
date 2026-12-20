// Quiz de enigmas de extremo a extremo, contra un servidor real.
//
// Verifica lo pedido: 10 enigmas al azar guardados al empezar, cronometrados,
// sin decir si se acierta hasta el final, un solo intento, personaje asignado
// una vez, y la mesa de control (abrir, cerrar, reabrir, muestra). Tambien
// comprueba, con los datos de las cartas, que la correccion del servidor es
// correcta.
//
// OJO: archiva los eventos ACTIVOS de la base contra la que se lanza. Usala con
// el servidor aislado:
//   npx.cmd wrangler pages dev public --port 8798 --persist-to .wrangler/estado-e2e
//   node tests/e2e/quiz.mjs http://127.0.0.1:8798

import { readFileSync } from "node:fs";
import { CARTAS } from "../../functions/_lib/quiz/cartas.js";
import { valorDeMana, NIVELES_POR_POSICION, textoSinNombre, urlArte } from "../../functions/_lib/quiz/enigmas.js";
import { PERSONAJES_POR_NIVEL } from "../../functions/_lib/quiz/personajes.js";

const BASE = process.argv[2] || "http://127.0.0.1:8798";
let fallos = 0;
const mismos = (a, b) => JSON.stringify(a) === JSON.stringify(b);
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
      return { estado: r.status, datos, texto };
    },
  };
}

// Vuelve a corregir un enigma con los datos de las cartas.
const porNombre = new Map(CARTAS.map((c) => [c.nombre, c]));
const firma = (coste) => [...String(coste).matchAll(/\{([^}]+)\}/g)].map((m) => m[1]).sort().join("|");
function respuestaCorrecta(r, opcionesTexto) {
  const carta = r.carta && r.carta.nombre ? porNombre.get(r.carta.nombre) : null;
  const cumple = (texto) => {
    const c = porNombre.get(texto);
    switch (r.plantilla) {
      case "fuerza":
      case "resistencia":
        return Number(texto) === carta[r.plantilla];
      case "coste":
        return Number(texto) === valorDeMana(carta.coste);
      case "habilidad":
        return carta.habilidades.includes(texto);
      case "cual_fuerza":
        return c.fuerza === Number(/(\d+)\?$/.exec(r.enunciado)[1]);
      case "cual_resistencia":
        return c.resistencia === Number(/(\d+)\?$/.exec(r.enunciado)[1]);
      case "cual_coste":
        return firma(c.coste) === firma(/cuesta (.+)\?$/.exec(r.enunciado)[1]);
      case "cual_habilidad":
        return c.habilidades.includes(/regenerarse/.test(r.enunciado) ? "Regeneration" : /tiene (.+)\?$/.exec(r.enunciado)[1]);
      case "texto":
        return textoSinNombre(c) === r.cita;
      case "cita":
        return c.cita === r.cita;
      case "ilustracion":
        return urlArte(c) === r.carta.arte;
      case "artista":
        return texto === carta.artista;
      default:
        return false;
    }
  };
  return opcionesTexto.filter(cumple);
}

async function main() {
  console.log(`\nQuiz de enigmas contra ${BASE}\n`);
  if (/:8788(\/|$)/.test(BASE)) {
    console.log("Esta prueba archiva los eventos activos: lanzala contra el servidor aislado (puerto 8798).");
    process.exit(1);
  }
  const vars = leerDevVars();
  const admin = crearCliente();
  const login = await admin.pedir("/api/login", { metodo: "POST", cuerpo: { user: vars.ADMIN_USER || "admin", password: vars.ADMIN_PASSWORD } });
  if (!comprobar(login.datos?.ok === true, "el organizador inicia sesion")) process.exit(1);

  const previos = await admin.pedir("/api/evento/admin/eventos");
  for (const e of previos.datos?.eventos || []) {
    if (["inscripcion", "en_curso", "top_cut"].includes(e.estado)) {
      await admin.pedir(`/api/evento/admin/eventos/${e.id}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });
    }
  }
  const evento = await admin.pedir("/api/evento/admin/eventos", { metodo: "POST", cuerpo: { nombre: "Prueba quiz" } });
  const eventoId = evento.datos.id;
  const jugadores = {};
  for (const nombre of ["Ana", "Bruno", "Carla"]) {
    const r = await admin.pedir("/api/evento/admin/participantes", { metodo: "POST", cuerpo: { evento_id: eventoId, nombre } });
    jugadores[nombre] = { id: r.datos.id, cliente: crearCliente(r.datos.enlace.slice(r.datos.enlace.indexOf("#t=") + 3)) };
  }
  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "inscripcion" } });
  const ana = jugadores.Ana.cliente;
  const quizAdmin = async (extra = "") => (await admin.pedir(`/api/evento/admin/quiz?evento_id=${eventoId}${extra}`)).datos;

  // --- 0. Durante la inscripcion no aparece -------------------------------------
  console.log("0. Durante la inscripcion el quiz no aparece");
  comprobar((await ana.pedir("/api/evento/mi-estado")).datos.quiz?.estado === "cerrado", "la pantalla del jugador no lo ensena");
  const antes = await ana.pedir("/api/evento/quiz/empezar", { metodo: "POST", cuerpo: {} });
  comprobar(antes.estado === 409, "y no se puede empezar");
  const enEspera = await quizAdmin();
  comprobar(enEspera.abierto === true && enEspera.espera_inicio === true, "la mesa de control lo ve activado, a la espera de iniciar el evento");
  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "en_curso" } });
  comprobar((await quizAdmin()).espera_inicio === false, "al iniciar el evento ya no espera");

  // --- 1. Abrir y cerrar -----------------------------------------------------
  console.log("1. Abierto por defecto; el organizador lo puede cerrar");
  comprobar((await ana.pedir("/api/evento/quiz")).datos.estado === "disponible", "el quiz empieza disponible");
  comprobar((await ana.pedir("/api/evento/mi-estado")).datos.quiz?.estado === "disponible", "la pantalla principal lo sabe");
  await admin.pedir("/api/evento/admin/quiz", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", abierto: false } });
  const cerrado = await ana.pedir("/api/evento/quiz/empezar", { metodo: "POST", cuerpo: {} });
  comprobar(cerrado.estado === 409 && cerrado.datos.codigo === "quiz_cerrado", "con el quiz cerrado no se puede empezar");
  comprobar((await ana.pedir("/api/evento/quiz")).datos.estado === "cerrado", "y el jugador lo ve cerrado");
  await admin.pedir("/api/evento/admin/quiz", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "ajustes", abierto: true } });

  // --- 2. Empezar ---------------------------------------------------------------
  console.log("\n2. Empezar: 10 enigmas fijados, sin soluciones");
  const inicio = await ana.pedir("/api/evento/quiz/empezar", { metodo: "POST", cuerpo: {} });
  const e1 = inicio.datos.enigma;
  comprobar(inicio.estado === 200 && inicio.datos.estado === "en_curso" && inicio.datos.total === 10, "empieza un quiz de 10 enigmas");
  comprobar(e1 && e1.numero === 1 && e1.opciones.length === 4 && e1.enunciado.startsWith("¿"), "primer enigma con 4 opciones");
  comprobar(!/correct|acierto/i.test(inicio.texto), "la respuesta no dice cual es la correcta");
  comprobar(Boolean(inicio.datos.iniciado_en) && Boolean(inicio.datos.servidor_ahora), "lleva la hora de inicio para el cronometro");
  const otraVez = await ana.pedir("/api/evento/quiz/empezar", { metodo: "POST", cuerpo: {} });
  comprobar(otraVez.datos.enigma?.id === e1.id, "empezar otra vez no cambia los enigmas");
  comprobar((await ana.pedir("/api/evento/quiz")).datos.enigma?.id === e1.id, "recargar tampoco");

  // --- 3. Responder --------------------------------------------------------------
  console.log("\n3. Responder en orden, sin saber si se acierta");
  const ajena = await ana.pedir("/api/evento/quiz/responder", { metodo: "POST", cuerpo: { enigma_id: e1.id, opcion_id: "no-existe" } });
  comprobar(ajena.estado === 400 && ajena.datos.codigo === "opcion_ajena", "una opcion inventada se rechaza");
  const inventado = await ana.pedir("/api/evento/quiz/responder", { metodo: "POST", cuerpo: { enigma_id: "no-existe", opcion_id: e1.opciones[0].id } });
  comprobar(inventado.estado === 404, "un enigma inventado se rechaza");

  const tras1 = await ana.pedir("/api/evento/quiz/responder", { metodo: "POST", cuerpo: { enigma_id: e1.id, opcion_id: e1.opciones[0].id } });
  comprobar(tras1.datos.estado === "en_curso" && tras1.datos.respondidas === 1 && tras1.datos.enigma?.numero === 2, "responder lleva al enigma 2");
  comprobar(!/correct|acierto/i.test(tras1.texto), "sin decir si el 1 era correcto");
  const repetido = await ana.pedir("/api/evento/quiz/responder", { metodo: "POST", cuerpo: { enigma_id: e1.id, opcion_id: e1.opciones[0].id } });
  comprobar(repetido.estado === 200 && repetido.datos.enigma?.numero === 2, "reenviar la misma respuesta (mala cobertura) no rompe nada");
  const cambiar = await ana.pedir("/api/evento/quiz/responder", { metodo: "POST", cuerpo: { enigma_id: e1.id, opcion_id: e1.opciones[1].id } });
  comprobar(cambiar.estado === 409 && cambiar.datos.codigo === "ya_respondido", "no se puede cambiar una respuesta dada");

  // Carla no puede responder por Ana.
  await jugadores.Carla.cliente.pedir("/api/evento/quiz/empezar", { metodo: "POST", cuerpo: {} });
  const intrusa = await jugadores.Carla.cliente.pedir("/api/evento/quiz/responder", { metodo: "POST", cuerpo: { enigma_id: tras1.datos.enigma.id, opcion_id: tras1.datos.enigma.opciones[0].id } });
  comprobar(intrusa.estado === 404 && intrusa.datos.codigo === "enigma_ajeno", "otro jugador no puede responder tus enigmas");

  let estado = tras1.datos;
  const vistos = [e1, estado.enigma];
  while (estado.estado === "en_curso") {
    const e = estado.enigma;
    // Responde a veces la primera opcion y a veces la ultima: aciertos variados.
    const opcion = e.numero % 2 ? e.opciones[0] : e.opciones[3];
    await new Promise((ok) => setTimeout(ok, 30));
    estado = (await ana.pedir("/api/evento/quiz/responder", { metodo: "POST", cuerpo: { enigma_id: e.id, opcion_id: opcion.id } })).datos;
    if (estado.enigma) vistos.push(estado.enigma);
  }
  comprobar(new Set(vistos.map((e) => e.id)).size === 10, "salen 10 enigmas distintos");
  comprobar(mismos(vistos.map((e) => e.dificultad), NIVELES_POR_POSICION), `la dificultad sube enigma a enigma: ${vistos.map((e) => e.dificultad).join(" ")}`);
  comprobar(vistos[9].dificultad_nombre === "Legendario" && vistos[0].dificultad_nombre === "Sencillo", "del «Sencillo» al «Legendario»");

  // --- 4. Resultado ----------------------------------------------------------------
  console.log("\n4. Resultado al final");
  comprobar(estado.estado === "terminado" && estado.resumen?.length === 10, "tras el ultimo, el resultado completo");
  comprobar(estado.resumen?.every((r, i) => r.dificultad === NIVELES_POR_POSICION[i]), "el repaso final dice la dificultad de cada enigma");
  comprobar(estado.aciertos === estado.resumen.filter((r) => r.acierto).length, `aciertos coherentes con el resumen (${estado.aciertos}/10)`);
  comprobar(estado.resumen.every((r) => r.acierto === (r.tu_respuesta === r.correcta)), "cada enigma dice tu respuesta y la correcta");
  comprobar(estado.duracion_ms > 200 && estado.duracion_ms < 120000, `cronometrado: ${estado.duracion_ms} ms`);

  let bienCorregidos = 0;
  for (const r of estado.resumen) {
    const visto = vistos.find((v) => v.numero === r.numero);
    const cumplen = respuestaCorrecta(r, visto.opciones.map((o) => o.texto));
    if (cumplen.length === 1 && cumplen[0] === r.correcta) bienCorregidos++;
  }
  comprobar(bienCorregidos === 10, `el servidor corrige bien segun los datos de las cartas (${bienCorregidos}/10)`);

  const niveles = (await quizAdmin()).niveles;
  const nivel = niveles.find((n) => estado.aciertos >= n.aciertos_min && estado.aciertos <= n.aciertos_max);
  comprobar(estado.nivel === nivel.nombre, `nivel segun la escala: ${estado.nivel}`);
  comprobar(estado.personaje && PERSONAJES_POR_NIVEL[nivel.orden].includes(estado.personaje.nombre), `personaje de ese nivel: ${estado.personaje && estado.personaje.nombre}`);
  comprobar(estado.personaje && /^https:\/\/cards\.scryfall\.io\/art_crop\//.test(estado.personaje.arte), "con su ilustracion");

  const despues = await ana.pedir("/api/evento/quiz/empezar", { metodo: "POST", cuerpo: {} });
  comprobar(despues.datos.estado === "terminado" && despues.datos.personaje?.nombre === estado.personaje.nombre, "no se puede repetir y el personaje no cambia");
  const resumen = (await ana.pedir("/api/evento/mi-estado")).datos.quiz;
  comprobar(resumen?.estado === "terminado" && resumen.aciertos === estado.aciertos && resumen.personaje?.nombre === estado.personaje.nombre, "la pantalla principal muestra el resultado");

  // --- 5. Mesa de control ------------------------------------------------------------
  console.log("\n5. Mesa de control");
  const bruno = jugadores.Bruno.cliente;
  let b = (await bruno.pedir("/api/evento/quiz/empezar", { metodo: "POST", cuerpo: {} })).datos;
  for (let i = 0; i < 3; i++) b = (await bruno.pedir("/api/evento/quiz/responder", { metodo: "POST", cuerpo: { enigma_id: b.enigma.id, opcion_id: b.enigma.opciones[0].id } })).datos;
  const panel = await quizAdmin("&muestra=1");
  const fila = (nombre) => panel.jugadores.find((j) => j.nombre === nombre);
  comprobar(fila("Ana").estado === "terminado" && fila("Ana").aciertos === estado.aciertos && fila("Ana").personaje === estado.personaje.nombre, "ve el resultado de Ana con su personaje");
  comprobar(fila("Ana").duracion_ms === estado.duracion_ms, "y su tiempo");
  comprobar(fila("Bruno").estado === "en_curso" && fila("Bruno").respondidas === 3, "ve a Bruno a medias (3 de 10)");
  comprobar(fila("Carla").estado === "en_curso" && fila("Carla").respondidas === 0, "y a Carla recien empezada");
  comprobar(panel.muestra?.length === 10 && panel.muestra.every((e) => e.opciones.filter((o) => o.correcta).length === 1), "muestra de 10 enigmas con su solucion");

  const reabrir = await admin.pedir("/api/evento/admin/quiz", { metodo: "POST", cuerpo: { evento_id: eventoId, accion: "reabrir", participante_id: jugadores.Ana.id } });
  comprobar(reabrir.estado === 200, "el organizador reabre el quiz de Ana");
  comprobar((await ana.pedir("/api/evento/quiz")).datos.estado === "disponible", "Ana puede volver a hacerlo");
  const nuevo = (await ana.pedir("/api/evento/quiz/empezar", { metodo: "POST", cuerpo: {} })).datos;
  comprobar(nuevo.estado === "en_curso" && nuevo.enigma.id !== e1.id, "con enigmas nuevos");

  // --- 6. La web del club -----------------------------------------------------------
  console.log("\n6. La web del club");
  for (const ruta of ["/api/posts", "/api/events", "/api/galleries"]) {
    comprobar((await crearCliente().pedir(ruta)).estado === 200, `${ruta} responde 200`);
  }
  await admin.pedir(`/api/evento/admin/eventos/${eventoId}`, { metodo: "PATCH", cuerpo: { estado: "archivado" } });

  console.log(`\n${fallos === 0 ? "TODO CORRECTO" : "HAY FALLOS"}: ${pasos - fallos}/${pasos} comprobaciones\n`);
  process.exit(fallos === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("Error:", e);
  process.exit(1);
});
