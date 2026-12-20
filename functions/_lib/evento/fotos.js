// Fotos de los participantes para el reconocimiento del photocall.
//
// Las puede subir el organizador (al inscribir o desde la ficha) o el propio
// jugador desde su pantalla. Las dos vias pasan por aqui:
// - Exigen consentimiento expreso (consiente_foto = 1): lo comprueba quien llama.
// - Se guardan privadas en evt_medios, separadas de la tabla media del blog.
// - Quedan pendientes de validacion: comprobar que hay exactamente una cara lo
//   hara el agente local del portatil cuando este disponible, sin bloquear nada.
// Nunca se usan para autenticar a nadie.
//
// Con la foto se pinta el retrato de Shandalar del jugador (ver
// _lib/retratos/retratos-db.js): al guardar una foto nueva se pide su retrato
// si ya tiene personaje, y al borrarla se borran tambien sus retratos.

import { nuevoId, auditar, registrar } from "./db.js";
import { validarFoto, sha256Hex } from "./imagen.js";
import { solicitarRetrato, sentenciasBorrarRetratos } from "../retratos/retratos-db.js";

/**
 * Guarda la foto como la principal del participante.
 * @param participante { id, evento_id }
 * @param actor "admin" o "participante:<id>"
 * @param opciones.consentimiento el jugador lo marca al subirla: se registra en
 *   la misma operacion, solo si la foto es valida
 * @param opciones.compartir true/false si ademas acepta (o no) que su retrato
 *   salga en el grupo; sin indicar, no cambia
 */
export async function guardarFoto(env, participante, bytes, actor, { consentimiento = false, compartir = undefined } = {}) {
  const validacion = validarFoto(bytes);
  if (!validacion.valida) return { ok: false, status: 400, error: validacion.error };
  // Se guarda la foto ya sin metadatos (ubicacion, modelo del movil...).
  bytes = validacion.bytes;

  const medioId = nuevoId();
  const fotoId = nuevoId();
  const hash = await sha256Hex(bytes);

  const sentencias = [
    env.DB.prepare(
      `INSERT INTO evt_medios (id, evento_id, tipo_contenido, bytes, tamano, hash_sha256, privado)
       VALUES (?, ?, 'image/jpeg', ?, ?, ?, 1)`
    ).bind(medioId, participante.evento_id, bytes, bytes.length, hash),
    // La foto anterior deja de ser la principal. Borrarla del todo es una accion
    // explicita (borrarFotos), no un efecto secundario de subir otra.
    env.DB.prepare(`UPDATE evt_fotos SET es_principal = 0 WHERE participante_id = ? AND es_principal = 1`).bind(participante.id),
    env.DB.prepare(
      `INSERT INTO evt_fotos (id, participante_id, medio_id, es_principal, estado, ancho, alto)
       VALUES (?, ?, ?, 1, 'pendiente_validacion', ?, ?)`
    ).bind(fotoId, participante.id, medioId, validacion.ancho, validacion.alto),
    // Trabajo para el agente local. Si no esta encendido se queda en cola.
    env.DB.prepare(
      `INSERT INTO evt_trabajos (id, evento_id, tipo, carga_json, clave_idempotencia)
       VALUES (?, ?, 'validar_cara', ?, ?)
       ON CONFLICT (clave_idempotencia) WHERE clave_idempotencia IS NOT NULL DO NOTHING`
    ).bind(nuevoId(), participante.evento_id, JSON.stringify({ foto_id: fotoId }), `validar-cara:${fotoId}`),
  ];
  if (consentimiento) {
    sentencias.push(
      env.DB.prepare(`UPDATE evt_participantes SET consiente_foto = 1, actualizado_en = datetime('now') WHERE id = ?`).bind(participante.id)
    );
  }
  // Compartir el retrato en el grupo es otro consentimiento: solo cambia si se indica.
  if (consentimiento && typeof compartir === "boolean") {
    sentencias.push(env.DB.prepare(`UPDATE evt_participantes SET consiente_whatsapp = ? WHERE id = ?`).bind(compartir ? 1 : 0, participante.id));
  }
  await env.DB.batch(sentencias);

  await auditar(env, {
    eventoId: participante.evento_id,
    actor,
    accion: "foto_registrada",
    entidad: "participante",
    entidadId: participante.id,
    // Nunca la imagen: solo metadatos.
    detalle: {
      foto_id: fotoId,
      ancho: validacion.ancho,
      alto: validacion.alto,
      bytes: bytes.length,
      ...(consentimiento ? { consentimiento: true } : {}),
      ...(typeof compartir === "boolean" ? { compartir_retrato: compartir } : {}),
    },
  });
  registrar("info", "foto_registrada", { participante: participante.id, bytes: bytes.length, actor });

  // Si ya termino el quiz, su retrato se pinta con la foto nueva. Un fallo aqui
  // no puede deshacer una foto ya guardada.
  let retrato = null;
  try {
    retrato = await solicitarRetrato(env, { id: participante.evento_id }, participante.id, { actor });
  } catch (e) {
    registrar("error", "retrato_no_pedido", { participante: participante.id, error: String(e && e.message) });
  }

  return { ok: true, foto_id: fotoId, ancho: validacion.ancho, alto: validacion.alto, retrato_pedido: Boolean(retrato && retrato.pedido) };
}

/** La foto principal (con sus bytes como Uint8Array), o null. */
export async function fotoPrincipal(env, participanteId) {
  const fila = await env.DB.prepare(
    `SELECT f.id, f.estado, m.bytes, m.tipo_contenido
       FROM evt_fotos f JOIN evt_medios m ON m.id = f.medio_id
      WHERE f.participante_id = ? AND f.es_principal = 1 AND f.estado != 'borrada'`
  )
    .bind(participanteId)
    .first();
  if (!fila) return null;
  return { ...fila, bytes: comoBytes(fila.bytes) };
}

// D1 devuelve las columnas BLOB como un array de numeros. Pasado tal cual a
// new Response(), se enviaba el TEXTO "255,216,255,..." en vez de la imagen y
// las fotos salian rotas.
export function comoBytes(valor) {
  if (valor == null) return null;
  if (valor instanceof Uint8Array) return valor;
  if (valor instanceof ArrayBuffer) return new Uint8Array(valor);
  if (Array.isArray(valor)) return Uint8Array.from(valor);
  return null;
}

/** Estado de la foto principal sin cargar los bytes: null, o su estado. */
export async function estadoDeFoto(env, participanteId) {
  const fila = await env.DB.prepare(
    `SELECT estado FROM evt_fotos WHERE participante_id = ? AND es_principal = 1 AND estado != 'borrada'`
  )
    .bind(participanteId)
    .first();
  return fila ? fila.estado : null;
}

/**
 * Borra de verdad las fotos del participante (los bytes se eliminan), sus
 * retratos (y lo que quedara por publicar de ellos) y retira sus
 * consentimientos. Devuelve cuantas fotos habia.
 */
export async function borrarFotos(env, participante, actor) {
  const { results } = await env.DB.prepare(
    `SELECT id, medio_id FROM evt_fotos WHERE participante_id = ? AND estado != 'borrada'`
  )
    .bind(participante.id)
    .all();

  // Los retratos primero: sus sentencias localizan las imagenes por la cara del jugador.
  const sentencias = [...sentenciasBorrarRetratos(env, participante.id)];
  for (const foto of results || []) {
    sentencias.push(env.DB.prepare(`UPDATE evt_fotos SET estado = 'borrada', es_principal = 0 WHERE id = ?`).bind(foto.id));
    sentencias.push(env.DB.prepare(`DELETE FROM evt_medios WHERE id = ?`).bind(foto.medio_id));
  }
  sentencias.push(
    env.DB.prepare(
      `UPDATE evt_participantes SET consiente_foto = 0, consiente_whatsapp = 0, actualizado_en = datetime('now') WHERE id = ?`
    ).bind(participante.id)
  );
  await env.DB.batch(sentencias);

  await auditar(env, {
    eventoId: participante.evento_id,
    actor,
    accion: "fotos_borradas",
    entidad: "participante",
    entidadId: participante.id,
    detalle: { fotos: (results || []).length },
  });
  return (results || []).length;
}
