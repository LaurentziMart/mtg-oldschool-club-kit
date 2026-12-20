// Utilidades compartidas por las pruebas del motor de torneo.
// No contienen datos reales de personas: los participantes son sinteticos.

import { generarRonda } from "../../functions/_lib/torneo/emparejamiento.js";
import { createRng } from "../../functions/_lib/torneo/rng.js";

export function crearParticipantes(n, prefijo = "p") {
  return Array.from({ length: n }, (_, i) => ({
    id: `${prefijo}${String(i + 1).padStart(2, "0")}`,
    nombre: `Jugador ${i + 1}`,
    alias: null,
    retirado: false,
  }));
}

// Genera un resultado plausible y determinista para una mesa.
// Cubre los ocho resultados que admite la interfaz del jugador.
export function resultadoSimulado(emparejamiento, rng) {
  if (emparejamiento.bye) {
    return {
      ronda: emparejamiento.ronda,
      mesa: emparejamiento.mesa,
      jugadorA: emparejamiento.jugadorA,
      jugadorB: null,
      juegosA: 2,
      juegosB: 0,
      juegosEmpatados: 0,
      bye: true,
    };
  }

  const d = rng();
  let juegosA = 0;
  let juegosB = 0;
  let juegosEmpatados = 0;

  if (d < 0.3) {
    juegosA = 2;
    juegosB = 0;
  } else if (d < 0.55) {
    juegosA = 2;
    juegosB = 1;
  } else if (d < 0.75) {
    juegosA = 0;
    juegosB = 2;
  } else if (d < 0.9) {
    juegosA = 1;
    juegosB = 2;
  } else if (d < 0.95) {
    // 1-0 por tiempo
    juegosA = 1;
    juegosB = 0;
  } else {
    // empate por tiempo (1-1)
    juegosA = 1;
    juegosB = 1;
  }

  return {
    ronda: emparejamiento.ronda,
    mesa: emparejamiento.mesa,
    jugadorA: emparejamiento.jugadorA,
    jugadorB: emparejamiento.jugadorB,
    juegosA,
    juegosB,
    juegosEmpatados,
    bye: false,
  };
}

/**
 * Simula un torneo suizo completo.
 * @returns {{ participantes, partidas, rondas }} rondas = propuestas generadas
 */
export function simularTorneo({ jugadores = 30, rondas = 5, semilla = "test", retiradas = [], mesasFijas = {} } = {}) {
  const participantes = crearParticipantes(jugadores);
  const rng = createRng(`${semilla}:resultados`);
  const partidas = [];
  const propuestas = [];

  for (let ronda = 1; ronda <= rondas; ronda++) {
    // Retiradas programadas: { ronda, id } se aplica ANTES de emparejar.
    for (const baja of retiradas.filter((r) => r.ronda === ronda)) {
      const p = participantes.find((x) => x.id === baja.id);
      if (p) p.retirado = true;
    }

    const propuesta = generarRonda({ participantes, partidas, ronda, semilla, mesasFijas });
    propuestas.push(propuesta);
    for (const emparejamiento of propuesta.emparejamientos) {
      partidas.push(resultadoSimulado(emparejamiento, rng));
    }
  }

  return { participantes, partidas, rondas: propuestas };
}

// Comprueba las invariantes que deben cumplirse en CUALQUIER ronda valida.
export function comprobarInvariantesRonda(propuesta, participantes) {
  const errores = [];
  const activos = participantes.filter((p) => !p.retirado).map((p) => p.id);
  const vistos = [];

  for (const m of propuesta.emparejamientos) {
    vistos.push(m.jugadorA);
    if (m.jugadorB) vistos.push(m.jugadorB);
    if (m.bye && m.jugadorB !== null) errores.push("Un bye no puede tener rival");
    if (!m.bye && m.jugadorA === m.jugadorB) errores.push("Jugador emparejado consigo mismo");
  }

  const unicos = new Set(vistos);
  if (unicos.size !== vistos.length) errores.push("Hay jugadores con mas de un emparejamiento");

  for (const id of activos) {
    if (!unicos.has(id)) errores.push(`El jugador activo ${id} se quedo sin emparejamiento`);
  }
  for (const id of vistos) {
    if (!activos.includes(id)) errores.push(`El jugador ${id} esta emparejado pero no esta activo`);
  }

  const byes = propuesta.emparejamientos.filter((m) => m.bye).length;
  const esperado = activos.length % 2 === 0 ? 0 : 1;
  if (byes !== esperado) errores.push(`Se esperaban ${esperado} byes y hay ${byes}`);

  return errores;
}
