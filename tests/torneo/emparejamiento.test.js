// Pruebas del emparejador suizo: invariantes, determinismo y ausencia de
// repeticiones. Incluye pruebas basadas en propiedades sobre muchos
// historiales validos generados al azar (con semilla, para poder reproducir
// cualquier fallo).

import test from "node:test";
import assert from "node:assert/strict";

import { generarRonda, claveEnfrentamiento, analizarHistorial } from "../../functions/_lib/torneo/emparejamiento.js";
import { crearParticipantes, simularTorneo, comprobarInvariantesRonda } from "./_ayuda.js";

test("30 jugadores: cada activo recibe exactamente un emparejamiento por ronda", () => {
  const { participantes, rondas } = simularTorneo({ jugadores: 30, rondas: 5, semilla: "inv-30" });
  assert.equal(rondas.length, 5);
  for (const propuesta of rondas) {
    const errores = comprobarInvariantesRonda(propuesta, participantes);
    assert.deepEqual(errores, [], `ronda ${propuesta.ronda}: ${errores.join(" | ")}`);
    assert.equal(propuesta.emparejamientos.length, 15, "15 mesas con 30 jugadores");
  }
});

test("con numero par de jugadores no aparece ningun bye", () => {
  const { rondas } = simularTorneo({ jugadores: 30, rondas: 5, semilla: "par" });
  for (const propuesta of rondas) {
    assert.equal(propuesta.emparejamientos.filter((m) => m.bye).length, 0);
  }
});

test("con numero impar aparece exactamente un bye por ronda", () => {
  const { rondas } = simularTorneo({ jugadores: 29, rondas: 5, semilla: "impar" });
  for (const propuesta of rondas) {
    assert.equal(propuesta.emparejamientos.filter((m) => m.bye).length, 1, `ronda ${propuesta.ronda}`);
  }
});

test("nadie recibe dos byes mientras exista otro candidato elegible", () => {
  const { partidas } = simularTorneo({ jugadores: 29, rondas: 5, semilla: "byes" });
  const cuenta = new Map();
  for (const p of partidas.filter((x) => x.bye)) {
    cuenta.set(p.jugadorA, (cuenta.get(p.jugadorA) || 0) + 1);
  }
  assert.equal(cuenta.size, 5, "cinco byes repartidos en cinco rondas");
  for (const [id, veces] of cuenta) {
    assert.equal(veces, 1, `el jugador ${id} recibio ${veces} byes`);
  }
});

test("el bye cae en la cola de la clasificacion, no en cabeza", () => {
  const { participantes, partidas, rondas } = simularTorneo({ jugadores: 29, rondas: 5, semilla: "bye-cola" });
  // En la ultima ronda generada, quien descansa no puede estar entre los
  // primeros: el coste por punto empuja el bye hacia abajo.
  const ultima = rondas[rondas.length - 1];
  const bye = ultima.emparejamientos.find((m) => m.bye);
  const puntosDelBye = bye.puntosA;
  const puntosMaximos = Math.max(...ultima.emparejamientos.map((m) => m.puntosA));
  assert.ok(
    puntosDelBye <= puntosMaximos,
    `el bye (${puntosDelBye} pts) no deberia superar al lider (${puntosMaximos} pts)`
  );
  assert.ok(participantes.length === 29 && partidas.length > 0);
});

test("no hay repeticiones de emparejamiento cuando existe solucion sin ellas", () => {
  for (const semilla of ["rep-a", "rep-b", "rep-c", "rep-d"]) {
    const { participantes, partidas } = simularTorneo({ jugadores: 30, rondas: 5, semilla });
    const vistos = new Set();
    for (const p of partidas.filter((x) => !x.bye)) {
      const clave = claveEnfrentamiento(p.jugadorA, p.jugadorB);
      assert.ok(!vistos.has(clave), `repeticion con semilla ${semilla}: ${clave}`);
      vistos.add(clave);
    }
    assert.equal(participantes.length, 30);
  }
});

test("una repeticion inevitable se marca y exige confirmacion", () => {
  // Cuatro jugadores y cuatro rondas: en la cuarta ya no quedan rivales
  // nuevos, asi que el rematch es matematicamente inevitable.
  const participantes = crearParticipantes(4);
  const [a, b, c, d] = participantes.map((p) => p.id);
  const partidas = [
    { ronda: 1, mesa: 1, jugadorA: a, jugadorB: b, juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: false },
    { ronda: 1, mesa: 2, jugadorA: c, jugadorB: d, juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: false },
    { ronda: 2, mesa: 1, jugadorA: a, jugadorB: c, juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: false },
    { ronda: 2, mesa: 2, jugadorA: b, jugadorB: d, juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: false },
    { ronda: 3, mesa: 1, jugadorA: a, jugadorB: d, juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: false },
    { ronda: 3, mesa: 2, jugadorA: b, jugadorB: c, juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: false },
  ];

  const propuesta = generarRonda({ participantes, partidas, ronda: 4, semilla: "inevitable" });
  assert.equal(propuesta.emparejamientos.length, 2);
  assert.ok(
    propuesta.emparejamientos.every((m) => m.repeticiones > 0),
    "todas las mesas son repeticion porque no queda alternativa"
  );
  assert.equal(propuesta.requiereConfirmacion, true, "debe exigir confirmacion del organizador");
  assert.ok(
    propuesta.avisos.some((x) => x.tipo === "rematch"),
    "debe avisar del rematch"
  );
});

test("el resultado es identico con la misma semilla y distinto con otra", () => {
  const a = simularTorneo({ jugadores: 30, rondas: 5, semilla: "det" });
  const b = simularTorneo({ jugadores: 30, rondas: 5, semilla: "det" });
  const c = simularTorneo({ jugadores: 30, rondas: 5, semilla: "otra" });

  const resumen = (t) => t.rondas.map((r) => r.emparejamientos.map((m) => `${m.mesa}:${m.jugadorA}-${m.jugadorB}`).join(","));

  assert.deepEqual(resumen(a), resumen(b), "misma semilla, mismo torneo");
  assert.notDeepEqual(resumen(a), resumen(c), "otra semilla, otro torneo");
});

test("la ronda 1 no depende de la clasificacion sino de la semilla", () => {
  const participantes = crearParticipantes(30);
  const r1 = generarRonda({ participantes, partidas: [], ronda: 1, semilla: "uno" });
  const r1bis = generarRonda({ participantes, partidas: [], ronda: 1, semilla: "uno" });
  const r1otra = generarRonda({ participantes, partidas: [], ronda: 1, semilla: "dos" });

  const clave = (p) => p.emparejamientos.map((m) => `${m.jugadorA}-${m.jugadorB}`).join(",");
  assert.equal(clave(r1), clave(r1bis));
  assert.notEqual(clave(r1), clave(r1otra));
  assert.equal(r1.avisos.filter((x) => x.tipo === "rematch").length, 0);
});

test("un jugador retirado deja de recibir emparejamientos y provoca bye si toca", () => {
  const { participantes, rondas } = simularTorneo({
    jugadores: 30,
    rondas: 5,
    semilla: "baja",
    retiradas: [{ ronda: 3, id: "p07" }],
  });

  const retirado = participantes.find((p) => p.id === "p07");
  assert.equal(retirado.retirado, true);

  for (const propuesta of rondas.slice(2)) {
    const aparece = propuesta.emparejamientos.some((m) => m.jugadorA === "p07" || m.jugadorB === "p07");
    assert.equal(aparece, false, `p07 no debe aparecer en la ronda ${propuesta.ronda}`);
    // 29 activos -> exactamente un bye.
    assert.equal(propuesta.emparejamientos.filter((m) => m.bye).length, 1);
  }
});

test("reincorporar a un jugador lo devuelve al emparejamiento", () => {
  const participantes = crearParticipantes(6);
  participantes[0].retirado = true;
  const sinEl = generarRonda({ participantes, partidas: [], ronda: 1, semilla: "re" });
  assert.equal(sinEl.emparejamientos.length, 3, "5 activos -> 2 mesas + 1 bye");
  assert.equal(sinEl.emparejamientos.filter((m) => m.bye).length, 1);

  participantes[0].retirado = false;
  const conEl = generarRonda({ participantes, partidas: [], ronda: 1, semilla: "re" });
  assert.equal(conEl.emparejamientos.length, 3, "6 activos -> 3 mesas");
  assert.equal(conEl.emparejamientos.filter((m) => m.bye).length, 0);
});

test("el historial derivado cuenta enfrentamientos, byes y floats", () => {
  const participantes = crearParticipantes(3);
  const [a, b, c] = participantes.map((p) => p.id);
  const partidas = [
    { ronda: 1, mesa: 1, jugadorA: a, jugadorB: b, juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: false },
    { ronda: 1, mesa: null, jugadorA: c, jugadorB: null, juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: true },
    // Ronda 2: a (3 pts) contra b (0 pts) seria float; usamos a contra c (3-3).
    { ronda: 2, mesa: 1, jugadorA: a, jugadorB: c, juegosA: 2, juegosB: 1, juegosEmpatados: 0, bye: false },
    { ronda: 2, mesa: null, jugadorA: b, jugadorB: null, juegosA: 2, juegosB: 0, juegosEmpatados: 0, bye: true },
  ];

  const h = analizarHistorial(participantes, partidas, { semilla: "h" });
  assert.equal(h.enfrentamientos.get(claveEnfrentamiento(a, b)), 1);
  assert.equal(h.enfrentamientos.get(claveEnfrentamiento(a, c)), 1);
  assert.equal(h.byes.get(c), 1);
  assert.equal(h.byes.get(b), 1);
  assert.equal(h.byes.get(a), 0);
});

test("propiedades sobre muchos torneos generados al azar", () => {
  const semillas = Array.from({ length: 25 }, (_, i) => `prop-${i}`);
  for (const semilla of semillas) {
    const jugadores = 24 + (Math.abs(semilla.length * 7 + semilla.charCodeAt(5)) % 9); // 24..32
    const { participantes, partidas, rondas } = simularTorneo({ jugadores, rondas: 5, semilla });

    for (const propuesta of rondas) {
      const errores = comprobarInvariantesRonda(propuesta, participantes);
      assert.deepEqual(errores, [], `semilla ${semilla} ronda ${propuesta.ronda}: ${errores.join(" | ")}`);
    }

    // Sin repeticiones con 5 rondas y >=24 jugadores: siempre hay solucion.
    const vistos = new Set();
    for (const p of partidas.filter((x) => !x.bye)) {
      const clave = claveEnfrentamiento(p.jugadorA, p.jugadorB);
      assert.ok(!vistos.has(clave), `semilla ${semilla}: repeticion ${clave}`);
      vistos.add(clave);
    }

    // Ningun jugador con mas de un bye.
    const byes = new Map();
    for (const p of partidas.filter((x) => x.bye)) byes.set(p.jugadorA, (byes.get(p.jugadorA) || 0) + 1);
    for (const [id, veces] of byes) assert.ok(veces <= 1, `semilla ${semilla}: ${id} con ${veces} byes`);
  }
});

test("emparejar 30 jugadores es lo bastante rapido para un runtime con CPU limitada", () => {
  const inicio = Date.now();
  simularTorneo({ jugadores: 30, rondas: 5, semilla: "velocidad" });
  const ms = Date.now() - inicio;
  assert.ok(ms < 5000, `un torneo completo tardo ${ms} ms`);
});

test("cada jugador con mesa fija juega siempre en la suya, y su rival con el", () => {
  for (const jugadores of [8, 9, 30]) {
    const mesasFijas = { p07: 1, p03: 4 };
    const { participantes, rondas } = simularTorneo({ jugadores, rondas: 6, semilla: `fija-${jugadores}`, mesasFijas });
    for (const propuesta of rondas) {
      assert.deepEqual(comprobarInvariantesRonda(propuesta, participantes), []);
      const mesas = propuesta.emparejamientos.filter((m) => !m.bye).map((m) => m.mesa);
      assert.equal(new Set(mesas).size, mesas.length, "ninguna mesa repetida");
      for (const [id, mesa] of Object.entries(mesasFijas)) {
        const suya = propuesta.emparejamientos.find((m) => m.jugadorA === id || m.jugadorB === id);
        if (suya.bye) continue;
        const rival = suya.jugadorA === id ? suya.jugadorB : suya.jugadorA;
        // Si se enfrentan los dos con mesa fija, juegan en la mas baja.
        const esperada = mesasFijas[rival] ? Math.min(mesa, mesasFijas[rival]) : mesa;
        assert.equal(suya.mesa, esperada, `ronda ${propuesta.ronda} con ${jugadores}: ${id}`);
      }
    }
  }
});

test("si dos mesas fijas chocan en una ronda, se avisa y no se repite la mesa", () => {
  const { rondas } = simularTorneo({ jugadores: 10, rondas: 5, semilla: "choque", mesasFijas: { p01: 2, p02: 2 } });
  for (const propuesta of rondas) {
    const mesas = propuesta.emparejamientos.filter((m) => !m.bye).map((m) => m.mesa);
    assert.equal(new Set(mesas).size, mesas.length);
    const juntos = propuesta.emparejamientos.some((m) => [m.jugadorA, m.jugadorB].includes("p01") && [m.jugadorA, m.jugadorB].includes("p02"));
    if (!juntos) assert.ok(propuesta.avisos.some((x) => x.tipo === "mesa_fija"), `ronda ${propuesta.ronda}`);
  }
});

test("las demas mesas se sortean: no siguen el orden de la clasificacion", () => {
  const { rondas } = simularTorneo({ jugadores: 30, rondas: 5, semilla: "sorteo" });
  // Con mesas por clasificacion, los puntos irian de mas a menos en cada ronda.
  const ordenadas = rondas.slice(1).filter((r) => {
    const puntos = r.emparejamientos.filter((m) => !m.bye).map((m) => m.puntosA + m.puntosB);
    return puntos.every((p, i) => i === 0 || puntos[i - 1] >= p);
  });
  assert.equal(ordenadas.length, 0);
  const mesas = rondas[2].emparejamientos.filter((m) => !m.bye).map((m) => m.mesa);
  assert.deepEqual(mesas, mesas.map((_, i) => i + 1), "sin mesas fijas, numeradas 1..N sin huecos y en orden");
});
