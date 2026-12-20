// Avisos automaticos del tiempo que queda de ronda.
//
// Modulo puro: decide QUE aviso toca segun el reloj. Lo usa
// avisos-tiempo-db.js, que se ejecuta con cada latido de la extension de
// WhatsApp (cada 30 segundos mientras esta abierta) y antes de cada
// reclamacion. No hace falta ningun cron: los avisos solo sirven si hay alguien
// publicando.
//
// Por defecto, lo pedido para el torneo: un aviso cada 10 minutos, uno por
// minuto en los 5 ultimos y otro al acabarse el tiempo.

export const AVISOS_POR_DEFECTO = { activo: true, cada: 10, ultimos: 5, fin: true };

function entero(valor, porDefecto, minimo, maximo) {
  if (valor === undefined || valor === null || valor === "") return porDefecto;
  const n = Math.round(Number(valor));
  if (!Number.isFinite(n)) return porDefecto;
  return Math.min(maximo, Math.max(minimo, n));
}

/** Opciones de los avisos a partir de los ajustes del evento. */
export function opcionesDeAvisos(config = {}) {
  return {
    activo: config.whatsapp_tiempo !== false,
    cada: entero(config.whatsapp_tiempo_cada_minutos, AVISOS_POR_DEFECTO.cada, 0, 60),
    ultimos: entero(config.whatsapp_tiempo_ultimos_minutos, AVISOS_POR_DEFECTO.ultimos, 0, 15),
    fin: config.whatsapp_tiempo_fin !== false,
  };
}

/**
 * Minutos restantes en los que se avisa, de menor a mayor. 0 es el final del
 * tiempo. No incluye el total de la ronda: eso ya lo dice el mensaje de inicio.
 */
export function hitos(minutosTotales, opciones) {
  const total = Number(minutosTotales) || 0;
  const conjunto = new Set();
  if (opciones.fin) conjunto.add(0);
  for (let m = 1; m <= opciones.ultimos && m < total; m++) conjunto.add(m);
  if (opciones.cada > 0) {
    for (let m = opciones.cada; m < total; m += opciones.cada) conjunto.add(m);
  }
  return [...conjunto].sort((a, b) => a - b);
}

/**
 * Retraso que admite un aviso. Pasado ese margen ya no se envia: anunciaria un
 * tiempo que ha dejado de ser verdad, y el siguiente aviso esta al llegar.
 */
export function margenSegundos(minuto, opciones) {
  if (minuto === 0) return 90;
  return minuto <= opciones.ultimos ? 45 : 150;
}

/**
 * El aviso que toca con este tiempo restante: el ultimo hito alcanzado, si aun
 * no ha pasado su margen. null si ahora no toca ninguno.
 */
export function hitoVigente(segundosRestantes, minutosTotales, opciones) {
  const restantes = Number(segundosRestantes);
  if (!Number.isFinite(restantes)) return null;
  const minuto = hitos(minutosTotales, opciones).find((m) => restantes <= m * 60);
  if (minuto === undefined) return null;
  return restantes > minuto * 60 - margenSegundos(minuto, opciones) ? minuto : null;
}
