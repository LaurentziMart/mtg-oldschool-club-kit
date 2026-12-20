// El resultado que manda un jugador vale al momento.
//
// Con confirmacion del rival, en un torneo de verdad (III Mundial de
// Overprinted, 18-12-2026) no llego ni un solo resultado: la mitad de la gente
// no abre el movil, las mesas se quedan en "pendiente" y la ronda no se cierra.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ENVIO = readFileSync(new URL("../../functions/api/evento/resultado.js", import.meta.url), "utf8");
const CONFIRMAR = readFileSync(new URL("../../functions/api/evento/resultado/confirmar.js", import.meta.url), "utf8");
const AVISOS = readFileSync(new URL("../../functions/_lib/evento/notificaciones.js", import.meta.url), "utf8");
const JUGADOR = readFileSync(new URL("../../public/evento/index.html", import.meta.url), "utf8");

test("el envio deja el resultado oficial, sin pasar por pendiente", () => {
  assert.match(ENVIO, /estado = 'confirmado'|'confirmado', \?, \?\)/);
  assert.match(ENVIO, /INSERT INTO evt_resultados\b[\s\S]{0,400}'jugadores', 'confirmado', 1/);
  assert.ok(!/VALUES \(\?, \?, \?, \?, \?, \?, 'pendiente', \?\)/.test(ENVIO), "ya no se guarda como pendiente");
  // Y la propuesta queda resuelta en el mismo momento, no abierta.
  assert.match(ENVIO, /evt_resultados_propuestos[\s\S]{0,300}'confirmado', \?, \?\)/);
});

test("todo lo que hacia la confirmacion sigue haciendose", () => {
  // Clasificacion recalculada, aviso al grupo y comprobacion de fin de torneo.
  for (const pieza of ["olvidarClasificacion", "sentenciaEncolar", "claveResultado", "comprobarFinDelTorneo"]) {
    assert.match(ENVIO, new RegExp(pieza), pieza + " tiene que seguir ocurriendo");
    assert.match(CONFIRMAR, new RegExp(pieza), pieza + " estaba en confirmar.js");
  }
  // Un solo resultado vigente por mesa, aunque hubiera uno anterior.
  assert.match(ENVIO, /UPDATE evt_resultados SET vigente = 0 WHERE emparejamiento_id = \? AND vigente = 1/);
});

test("el rival se entera, pero no tiene que hacer nada", () => {
  assert.match(ENVIO, /notificarResultadoApuntado/);
  assert.ok(!/notificarResultadoPendiente/.test(ENVIO), "ya no se le pide que confirme");
  assert.match(AVISOS, /export async function notificarResultadoApuntado/);
  // En los cuatro idiomas del evento.
  for (const idioma of ["es", "en", "da", "de"]) {
    const tabla = AVISOS.slice(AVISOS.indexOf(`  ${idioma}: {`));
    assert.match(tabla.slice(0, 2600), /resultado_apuntado:/, "falta el texto en " + idioma);
  }
  assert.match(AVISOS, /díselo al organizador/, "en espanol se dice que lo arregla el organizador");
});

test("confirmar sigue existiendo para lo que quedara pendiente", () => {
  assert.match(CONFIRMAR, /onRequestPost/);
  assert.match(ENVIO, /resultado\/confirmar sigue existiendo/);
});

test("el movil dice lo que diga el servidor", () => {
  assert.match(JUGADOR, /toast\(r\.datos\.texto \|\| "Resultado apuntado\."\)/);
  assert.ok(!/Falta que tu rival lo confirme/.test(JUGADOR), "ese texto ya no vale");
  assert.match(ENVIO, /texto: "Resultado apuntado\."/);
});

test("con el mismo enlace, manda el evento que se esta jugando", () => {
  // Todos entraban con el enlace de otro evento y el movil recordaba aquel:
  // sin ronda que ensenar, no habia forma de apuntar nada.
  assert.match(JUGADOR, /var EN_JUEGO = \["en_curso", "top_cut"\]/);
  assert.match(JUGADOR, /MINUTOS_ELECCION_FIRME/);
  assert.match(JUGADOR, /estado\.eleccionFirme/);
  assert.match(JUGADOR, /\} else if \(!estado\.eleccionFirme\) \{/);
  // Lo que el jugador toca a mano se respeta.
  assert.match(JUGADOR, /estado\.eleccionFirme = true;/);
});
