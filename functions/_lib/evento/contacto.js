// Datos de contacto de los participantes (telefono y email).
//
// Solo los usa la mesa de control: para abrir WhatsApp con el enlace de acceso
// de alguien. Nunca se muestran a otros jugadores.

/**
 * Telefono en formato internacional sin "+" ni "00", como lo pide wa.me.
 * Sin prefijo de pais se entiende uno espanol (9 cifras). null si no parece un
 * telefono.
 */
export function normalizarTelefono(texto) {
  let limpio = String(texto == null ? "" : texto).replace(/[\s().-]/g, "");
  if (!limpio) return null;
  if (limpio.startsWith("+")) limpio = limpio.slice(1);
  else if (limpio.startsWith("00")) limpio = limpio.slice(2);
  else if (/^\d{9}$/.test(limpio)) limpio = "34" + limpio;
  return /^\d{8,15}$/.test(limpio) ? limpio : null;
}

/**
 * Telefono que escribe el propio jugador (solicitud de la web, listado): el
 * prefijo de pais es obligatorio (+34, +45, +49... o 0034), porque vienen
 * jugadores de fuera y un numero sin prefijo se mandaria al pais equivocado.
 * Devuelve el numero como normalizarTelefono, o null.
 */
export function telefonoConPrefijo(texto) {
  const limpio = String(texto == null ? "" : texto).replace(/[\s().-]/g, "");
  if (!/^(\+|00)/.test(limpio)) return null;
  return normalizarTelefono(limpio);
}

export const AVISO_PREFIJO = "Pon el teléfono con el prefijo de tu país: +34 España, +45 Dinamarca, +49 Alemania…";

/**
 * Email que escribe la mesa de control en el alta o en la ficha. Sirve para
 * reconocer al jugador en sus otros eventos (ver mis-eventos.js). Devuelve el
 * email en minusculas, null si viene vacio o undefined si no es valido.
 */
export function normalizarEmail(texto) {
  const limpio = String(texto == null ? "" : texto).trim().toLowerCase();
  if (!limpio) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpio) && limpio.length <= 200 ? limpio : undefined;
}

/** Sentencia que crea o actualiza el contacto. Los campos undefined no se tocan. */
export function sentenciaContacto(env, participanteId, { telefono, email }) {
  const campos = [];
  const valores = [];
  if (telefono !== undefined) {
    campos.push("telefono");
    valores.push(telefono);
  }
  if (email !== undefined) {
    campos.push("email");
    valores.push(email);
  }
  if (campos.length === 0) return null;
  const actualizar = campos.map((c) => `${c} = excluded.${c}`).join(", ");
  return env.DB.prepare(
    `INSERT INTO evt_participantes_contacto (participante_id, ${campos.join(", ")}, actualizado_en)
     VALUES (?, ${campos.map(() => "?").join(", ")}, datetime('now'))
     ON CONFLICT (participante_id) DO UPDATE SET ${actualizar}, actualizado_en = excluded.actualizado_en`
  ).bind(participanteId, ...valores);
}
