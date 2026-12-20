// Pruebas de los mensajes de salida: plantillas, claves y reintentos.

import test from "node:test";
import assert from "node:assert/strict";

import {
  renderizar,
  plantillasDe,
  mensajeResultado,
  mensajeInicioRonda,
  mensajeAvisoTiempo,
  mensajeFinTiempo,
  claveAvisoTiempo,
  leerClaveAvisoTiempo,
  mensajeEmparejamientos,
  textoDeSabor,
  claveResultado,
  claveInicioRonda,
  claveEmparejamientos,
  claveClasificacionFinal,
  mensajeClasificacionFinal,
  etiquetaDeRonda,
  segundosHastaReintento,
  PLANTILLAS_POR_DEFECTO,
} from "../../functions/_lib/evento/outbox.js";

test("renderiza la plantilla de resultado del encargo", () => {
  const texto = mensajeResultado({}, {
    ronda: 2, mesa: 7, nombreA: "Ana", nombreB: "Bruno", juegosA: 2, juegosB: 1,
  });
  assert.equal(texto, "Ronda 2 - Mesa 7\nAna 2-1 Bruno");
});

test("sin personajes, el texto de sabor no deja una linea vacia", () => {
  const texto = mensajeResultado({}, { ronda: 1, mesa: 1, nombreA: "A", nombreB: "B", juegosA: 2, juegosB: 0 });
  assert.ok(!texto.endsWith("\n"), "no debe acabar en salto de linea");
  assert.equal(texto.split("\n").length, 2);
});

test("con personajes aparece un texto de sabor determinista", () => {
  const datos = {
    ronda: 3, mesa: 4, nombreA: "Ana", nombreB: "Bruno", juegosA: 2, juegosB: 0,
    personajeA: "Serra Angel", personajeB: "Shivan Dragon",
  };
  const a = mensajeResultado({}, datos);
  const b = mensajeResultado({}, datos);
  assert.equal(a, b, "el mismo resultado produce siempre la misma frase");
  assert.equal(a.split("\n").length, 3);
  assert.match(a, /Serra Angel/);
});

test("el texto de sabor se puede desactivar desde los ajustes", () => {
  const datos = {
    ronda: 3, mesa: 4, nombreA: "Ana", nombreB: "Bruno", juegosA: 2, juegosB: 0,
    personajeA: "Serra Angel", personajeB: "Shivan Dragon",
  };
  const texto = mensajeResultado({ whatsapp_sabor: false }, datos);
  assert.doesNotMatch(texto, /Serra Angel/);
  assert.equal(texto.split("\n").length, 2);
});

test("en un empate el sabor no declara ganador", () => {
  const sabor = textoDeSabor({ ronda: 1, mesa: 1, personajeA: "Kobolds", personajeB: "Squire", juegosA: 1, juegosB: 1 });
  assert.match(sabor, /Kobolds/);
  assert.match(sabor, /Squire/);
  assert.doesNotMatch(sabor, /impone|gana el duelo|La mesa es para/);
});

test("las plantillas editadas sustituyen a las del encargo sin perder las demas", () => {
  const config = { whatsapp_plantillas: { inicio_ronda: "Arranca la {round_number}" } };
  assert.equal(mensajeInicioRonda(config, { ronda: 4, rondasSuizas: 5, minutos: 50 }), "Arranca la 4");
  assert.equal(plantillasDe(config).resultado, PLANTILLAS_POR_DEFECTO.resultado);
});

test("aviso de inicio de ronda y de tiempo restante", () => {
  assert.equal(
    mensajeInicioRonda({}, { ronda: 1, rondasSuizas: 5, minutos: 50 }),
    "Comienza la ronda 1 de 5.\nTiempo: 50 minutos."
  );
  assert.equal(
    mensajeAvisoTiempo({}, { ronda: 2, minutos: 10, mesasPendientes: 3 }),
    "Ronda 2: quedan 10 minutos. Faltan resultados de 3 mesas."
  );
});

test("aviso de tiempo: singular, sin mesas pendientes y fin del tiempo", () => {
  assert.equal(mensajeAvisoTiempo({}, { ronda: 1, minutos: 1, mesasPendientes: 1 }), "Ronda 1: queda 1 minuto. Falta el resultado de 1 mesa.");
  assert.equal(mensajeAvisoTiempo({}, { ronda: 1, minutos: 4, mesasPendientes: 0 }), "Ronda 1: quedan 4 minutos.");
  assert.equal(mensajeFinTiempo({}, { ronda: 3, mesasPendientes: 2 }), "Ronda 3: ¡se acabó el tiempo! Faltan resultados de 2 mesas.");
});

test("una plantilla de tiempo guardada con los marcadores antiguos sigue funcionando", () => {
  const config = { whatsapp_plantillas: { aviso_tiempo: "Quedan {minutes} minutos. Faltan resultados en {pending_tables} mesas." } };
  assert.equal(mensajeAvisoTiempo(config, { ronda: 1, minutos: 10, mesasPendientes: 3 }), "Quedan 10 minutos. Faltan resultados en 3 mesas.");
});

test("clave de aviso de tiempo: ida y vuelta, y rechaza claves ajenas", () => {
  const clave = claveAvisoTiempo("5f0c1f9e-0000-4000-8000-000000000001", 5, 3);
  assert.equal(clave, "time:5f0c1f9e-0000-4000-8000-000000000001:e5:m3");
  assert.deepEqual(leerClaveAvisoTiempo(clave), { rondaId: "5f0c1f9e-0000-4000-8000-000000000001", extension: 5, minuto: 3 });
  assert.equal(leerClaveAvisoTiempo("notice:abc"), null);
  assert.equal(leerClaveAvisoTiempo("time:abc:e1"), null);
});

test("emparejamientos listan mesas y bye", () => {
  const texto = mensajeEmparejamientos({}, {
    ronda: 2,
    mesas: [
      { mesa: 1, nombreA: "Ana", nombreB: "Bruno" },
      { bye: true, nombreA: "Carla" },
    ],
  });
  assert.equal(texto, "Emparejamientos de la ronda 2\nMesa 1: Ana - Bruno\nBye: Carla");
});

test("el suizo se sigue anunciando igual aunque se pase la fase", () => {
  assert.equal(etiquetaDeRonda(3, "suizo"), "Ronda 3");
  assert.equal(mensajeResultado({}, { ronda: 2, fase: "suizo", mesa: 7, nombreA: "Ana", nombreB: "Bruno", juegosA: 2, juegosB: 1 }), "Ronda 2 - Mesa 7\nAna 2-1 Bruno");
  assert.equal(mensajeInicioRonda({}, { ronda: 1, fase: "suizo", rondasSuizas: 5, minutos: 50 }), "Comienza la ronda 1 de 5.\nTiempo: 50 minutos.");
  assert.equal(mensajeAvisoTiempo({}, { ronda: 2, fase: "suizo", minutos: 10, mesasPendientes: 0 }), "Ronda 2: quedan 10 minutos.");
});

test("corte: emparejamientos con el puesto del suizo, inicio y avisos de tiempo", () => {
  const semis = mensajeEmparejamientos({}, {
    ronda: 3,
    fase: "semifinales",
    plazas: 4,
    mesas: [
      { mesa: 1, nombreA: "Ana", nombreB: "Dario", semillaA: 1, semillaB: 4 },
      { mesa: 2, nombreA: "Bruno", nombreB: "Carla", semillaA: 2, semillaB: 3 },
    ],
  });
  assert.equal(semis, "Semifinales del Top 4\nMesa 1: Ana (1.º) - Dario (4.º)\nMesa 2: Bruno (2.º) - Carla (3.º)");
  assert.equal(mensajeInicioRonda({}, { ronda: 3, fase: "semifinales", minutos: 50 }), "Comienzan las semifinales.\nTiempo: 50 minutos.");
  assert.equal(mensajeInicioRonda({}, { ronda: 4, fase: "final", minutos: 60 }), "Comienza la final.\nTiempo: 60 minutos.");
  assert.equal(mensajeAvisoTiempo({}, { ronda: 4, fase: "final", minutos: 5, mesasPendientes: 1 }), "Final: quedan 5 minutos. Falta el resultado de 1 mesa.");
  assert.equal(mensajeFinTiempo({}, { ronda: 3, fase: "semifinales", mesasPendientes: 2 }), "Semifinales: ¡se acabó el tiempo! Faltan resultados de 2 mesas.");
});

test("corte: el resultado dice quien pasa y quien gana el torneo", () => {
  assert.equal(
    mensajeResultado({}, { ronda: 3, fase: "semifinales", mesa: 2, nombreA: "Bruno", nombreB: "Carla", juegosA: 1, juegosB: 2 }),
    "Semifinales - Mesa 2\nBruno 1-2 Carla\nCarla pasa a la final."
  );
  assert.equal(
    mensajeResultado({}, { ronda: 2, fase: "cuartos", mesa: 3, nombreA: "Eva", nombreB: "Fran", juegosA: 2, juegosB: 0 }),
    "Cuartos de final - Mesa 3\nEva 2-0 Fran\nEva pasa a semifinales."
  );
  assert.equal(
    mensajeResultado({}, { ronda: 4, fase: "final", mesa: 1, nombreA: "Ana", nombreB: "Carla", juegosA: 2, juegosB: 1 }),
    "Final\nAna 2-1 Carla\n¡Ana gana el torneo!"
  );
});

test("clasificacion final: cuadro primero, despues puntos, sin generos", () => {
  const texto = mensajeClasificacionFinal({}, {
    evento: "Shandalar",
    filas: [
      { posicion: 1, nombre: "Carla", fase: "campeon", puntos: 6 },
      { posicion: 2, nombre: "Ana", alias: "La Roca", fase: "final", puntos: 9 },
      { posicion: 3, nombre: "Bruno", fase: "semifinales", puntos: 6 },
      { posicion: 4, nombre: "Dario", fase: "semifinales", puntos: 3 },
      { posicion: 5, nombre: "Eva", fase: null, puntos: 1 },
      { posicion: 6, nombre: "Fran", fase: null, puntos: 0, retirado: true },
    ],
  });
  assert.equal(
    texto,
    "Clasificación final de Shandalar\n1. Carla · gana el torneo\n2. La Roca · finalista\n3. Bruno · semifinalista\n4. Dario · semifinalista\n5. Eva · 1 pt\n6. Fran · 0 pts · baja"
  );
  assert.equal(claveClasificacionFinal("ev1"), "final-ranking:ev1");
  assert.notEqual(claveClasificacionFinal("ev1", "manual-x"), claveClasificacionFinal("ev1"));
});

test("clasificacion final con muchos jugadores: el grupo recibe un mensaje corto", () => {
  const filas = Array.from({ length: 30 }, (_, i) => ({
    posicion: i + 1,
    nombre: `Jugadora Con Nombre Largo ${i + 1}`,
    fase: i === 0 ? "campeon" : i === 1 ? "final" : i < 4 ? "semifinales" : i < 8 ? "cuartos" : null,
    puntos: 12 - Math.floor(i / 3),
  }));
  const texto = mensajeClasificacionFinal({}, { evento: "Shandalar", filas });
  const lineas = texto.split("\n");
  assert.equal(lineas.length, 12, "cabecera, 10 puestos y la nota final");
  assert.equal(lineas[10], "10. Jugadora Con Nombre Largo 10 · 9 pts");
  assert.equal(lineas[11], "Y 20 más: la clasificación completa está en vuestra página del torneo.");
  assert.ok(texto.length < 600, `mensaje corto para que WhatsApp Web no lo recorte (${texto.length})`);
});

test("respeta las lineas en blanco que el organizador pone a proposito", () => {
  assert.equal(renderizar("Hola\n\n{nombre}", { nombre: "Ana" }), "Hola\n\nAna");
});

test("un marcador desconocido queda vacio sin romper nada", () => {
  assert.equal(renderizar("Mesa {mesa} {inexistente}", { mesa: 3 }), "Mesa 3");
});

test("las claves de idempotencia son estables y distinguen versiones", () => {
  assert.equal(claveResultado("abc", 1), claveResultado("abc", 1));
  assert.notEqual(claveResultado("abc", 1), claveResultado("abc", 2));
  assert.equal(claveResultado("abc", 2), "match-result:abc:v2");
  assert.notEqual(claveInicioRonda("r1", "2026-12-21 10:00:00"), claveInicioRonda("r1", "2026-12-21 11:00:00"));
  assert.notEqual(claveEmparejamientos("r1", 0), claveEmparejamientos("r1", 3));
});

test("los reintentos esperan cada vez mas, con tope", () => {
  const esperas = [1, 2, 3, 4, 5, 6, 20].map(segundosHastaReintento);
  for (let i = 1; i < esperas.length; i++) assert.ok(esperas[i] >= esperas[i - 1]);
  assert.equal(esperas[esperas.length - 1], 600, "nunca mas de 10 minutos");
});
