// Cola de mensajes de WhatsApp sobre D1 (patron outbox).
//
// El servidor solo ENCOLA. Quien envia es la extension de Chrome del
// organizador, desde su propia sesion de WhatsApp Web: el servidor nunca
// conoce cookies ni credenciales de WhatsApp.
//
// Estados de un mensaje:
//   pendiente   -> listo para que la extension lo reclame
//   reclamado   -> la extension lo tiene; si no informa antes de que venza el
//                  plazo (lease), vuelve a estar disponible
//   enviado     -> WhatsApp confirmo la recepcion
//   fallido     -> agoto los intentos o su estado es INCIERTO: no se reintenta
//                  solo, porque podria duplicarse en el grupo
//   silenciado  -> creado en modo silencioso: no se envia salvo que se pida
//   cancelado   -> descartado por el organizador
//
// Un fallo de WhatsApp nunca revierte ni bloquea un resultado del torneo.

import { nuevoId, ahora, enMinutos, ajustes } from "./db.js";
import { SEGUNDOS_DE_LEASE, MAX_INTENTOS, segundosHastaReintento } from "./outbox.js";

function enSegundos(segundos) {
  return enMinutos(segundos / 60);
}

/**
 * Sentencia preparada para encolar un mensaje, o null si WhatsApp esta
 * desactivado para el evento.
 *
 * ON CONFLICT DO NOTHING: si la misma clave ya existe (un reintento, una
 * peticion repetida), no se duplica y, sobre todo, no hace fallar el batch en
 * el que va el resultado del torneo.
 */
export function sentenciaEncolar(env, config, { eventoId, clave, texto, referencia = null, medioId = null }) {
  if (!config || config.whatsapp_activo !== true) return null;
  if (!texto || !clave) return null;
  const estado = config.whatsapp_silencioso === true ? "silenciado" : "pendiente";
  // Con medio_id el mensaje es una imagen y el texto va de pie de foto.
  return env.DB.prepare(
    `INSERT INTO evt_outbox (id, evento_id, canal, clave_idempotencia, texto, medio_id, estado, referencia)
     VALUES (?, ?, 'whatsapp', ?, ?, ?, ?, ?)
     ON CONFLICT (clave_idempotencia) DO NOTHING`
  ).bind(nuevoId(), eventoId, clave, texto, medioId, estado, referencia);
}

/**
 * Personaje del quiz de cada participante, para el texto de sabor.
 * Devuelve { participanteId: "Nombre del personaje" }.
 */
export async function personajesDe(env, ids) {
  const validos = (ids || []).filter(Boolean);
  if (validos.length === 0) return {};
  const marcadores = validos.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT pp.participante_id, pj.nombre
       FROM evt_participante_personaje pp
       JOIN evt_personajes pj ON pj.id = pp.personaje_id
      WHERE pp.participante_id IN (${marcadores})`
  )
    .bind(...validos)
    .all();
  return Object.fromEntries((results || []).map((r) => [r.participante_id, r.nombre]));
}

export async function encolar(env, eventoId, datos) {
  const config = await ajustes(env, eventoId);
  const sentencia = sentenciaEncolar(env, config, { eventoId, ...datos });
  if (!sentencia) return { encolado: false, motivo: "whatsapp_desactivado" };
  const r = await sentencia.run();
  return { encolado: (r.meta && r.meta.changes) > 0, silenciado: config.whatsapp_silencioso === true };
}

/**
 * Reclama el siguiente mensaje disponible, de forma ATOMICA.
 *
 * Es una unica sentencia UPDATE ... WHERE id = (SELECT ...) RETURNING: en
 * SQLite se ejecuta entera o no se ejecuta, asi que dos reclamaciones a la vez
 * nunca se llevan el mismo mensaje.
 *
 * Un mensaje "reclamado" cuyo plazo ha vencido vuelve a estar disponible: es el
 * caso de una extension que se cerro a mitad. Se devuelve `intentos` para que
 * la extension sepa que, si es > 1, debe mirar el chat antes de reenviar.
 *
 * Los mensajes con imagen (medio_id) solo se entregan a una extension que dice
 * saber enviarlas: una version antigua mandaria el pie de foto sin la imagen.
 * Mientras tanto esperan en la cola sin bloquear a los demas.
 */
export async function reclamarSiguiente(env, eventoId, { conImagenes = false } = {}) {
  const momento = ahora();
  return env.DB.prepare(
    `UPDATE evt_outbox
        SET estado = 'reclamado', intentos = intentos + 1, proximo_intento_en = ?
      WHERE id = (
        SELECT id FROM evt_outbox
         WHERE evento_id = ? AND canal = 'whatsapp'
           AND estado IN ('pendiente', 'reclamado')
           AND (proximo_intento_en IS NULL OR proximo_intento_en <= ?)
           AND (? = 1 OR medio_id IS NULL)
         -- Los avisos de tiempo primero: solo valen en su momento.
         -- Despues, rowid y no creado_en: creado_en tiene precision de
         -- segundos, y los mensajes creados en el mismo segundo saldrian en
         -- orden aleatorio (por ejemplo, el inicio de ronda antes que sus
         -- emparejamientos).
         ORDER BY CASE WHEN clave_idempotencia LIKE 'time:%' THEN 0 ELSE 1 END, rowid ASC
         LIMIT 1
      )
      RETURNING id, clave_idempotencia, texto, medio_id, intentos, creado_en`
  )
    .bind(enSegundos(SEGUNDOS_DE_LEASE), eventoId, momento, conImagenes ? 1 : 0)
    .first();
}

/** La imagen de un mensaje que la extension tiene reclamado, o null. */
export async function imagenDeMensaje(env, eventoId, id) {
  const fila = await env.DB.prepare(
    `SELECT m.bytes, m.tipo_contenido, m.tamano
       FROM evt_outbox o JOIN evt_medios m ON m.id = o.medio_id AND m.evento_id = o.evento_id
      WHERE o.id = ? AND o.evento_id = ? AND o.estado = 'reclamado'`
  )
    .bind(id, eventoId)
    .first();
  return fila || null;
}

/**
 * Registra lo que ha pasado con un mensaje reclamado.
 *
 *   enviado        -> WhatsApp confirmo la recepcion.
 *   no_enviado     -> la extension lo devuelve sin intentarlo (por ejemplo, el
 *                     chat abierto no era el grupo). No gasta intento.
 *   error          -> fallo al intentarlo. Se reintenta con espera creciente
 *                     hasta MAX_INTENTOS.
 *   sin_confirmar  -> se pulso Enviar pero no llego la confirmacion. Queda
 *                     como fallido y NO se reintenta solo: reenviarlo a ciegas
 *                     podria duplicar el mensaje en el grupo.
 */
export async function registrarResultado(env, eventoId, id, { resultado, error = null }) {
  const fila = await env.DB.prepare(
    `SELECT id, estado, intentos FROM evt_outbox WHERE id = ? AND evento_id = ?`
  )
    .bind(id, eventoId)
    .first();

  if (!fila) return { ok: false, status: 404, error: "Mensaje no encontrado" };

  // Informar dos veces de un envio correcto es inocuo.
  if (fila.estado === "enviado") return { ok: true, estado: "enviado", repetido: true };
  if (fila.estado !== "reclamado") {
    return { ok: false, status: 409, error: `El mensaje esta en estado "${fila.estado}"` };
  }

  const momento = ahora();
  const detalle = error ? String(error).slice(0, 500) : null;

  if (resultado === "enviado") {
    await env.DB.prepare(
      `UPDATE evt_outbox SET estado = 'enviado', enviado_en = ?, error = NULL, proximo_intento_en = NULL
        WHERE id = ? AND estado = 'reclamado'`
    )
      .bind(momento, id)
      .run();
    return { ok: true, estado: "enviado" };
  }

  if (resultado === "no_enviado") {
    await env.DB.prepare(
      `UPDATE evt_outbox
          SET estado = 'pendiente', intentos = MAX(intentos - 1, 0), error = ?, proximo_intento_en = ?
        WHERE id = ? AND estado = 'reclamado'`
    )
      .bind(detalle, enSegundos(30), id)
      .run();
    return { ok: true, estado: "pendiente" };
  }

  if (resultado === "sin_confirmar") {
    await env.DB.prepare(
      `UPDATE evt_outbox SET estado = 'fallido', error = ?, proximo_intento_en = NULL
        WHERE id = ? AND estado = 'reclamado'`
    )
      .bind(detalle || "Se pulso Enviar pero WhatsApp no confirmo la recepcion. Mira el grupo antes de reenviarlo.", id)
      .run();
    return { ok: true, estado: "fallido", incierto: true };
  }

  if (resultado === "error") {
    if (fila.intentos >= MAX_INTENTOS) {
      await env.DB.prepare(
        `UPDATE evt_outbox SET estado = 'fallido', error = ?, proximo_intento_en = NULL
          WHERE id = ? AND estado = 'reclamado'`
      )
        .bind(detalle || "Agotados los intentos", id)
        .run();
      return { ok: true, estado: "fallido" };
    }
    await env.DB.prepare(
      `UPDATE evt_outbox SET estado = 'pendiente', error = ?, proximo_intento_en = ?
        WHERE id = ? AND estado = 'reclamado'`
    )
      .bind(detalle, enSegundos(segundosHastaReintento(fila.intentos)), id)
      .run();
    return { ok: true, estado: "pendiente", reintento_en_segundos: segundosHastaReintento(fila.intentos) };
  }

  return { ok: false, status: 400, error: "Resultado no valido" };
}
