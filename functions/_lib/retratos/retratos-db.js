// Retratos de Shandalar: la foto del jugador pintada como su personaje del quiz.
//
// Flujo:
//  1. Al terminar el quiz (o al subir la foto, si ya lo habia terminado) se pide
//     un retrato. Se guarda con las tablas del photocall: una sesion en modo
//     recreate_art con la foto, la cara del jugador, la imagen generada
//     (pendiente) y un trabajo generar_retrato en evt_trabajos.
//  2. El generador del portatil (agente-retratos/, con ComfyUI) reclama el
//     trabajo por HTTPS, descarga la foto y la ilustracion, pinta y sube un JPEG.
//  3. La imagen queda privada en evt_medios. Si el jugador acepto compartirla, se
//     encola en WhatsApp como imagen con su pie de foto.
//
// Reglas:
//  - Sin foto con consentimiento no se pide nada. Compartir en el grupo es un
//    consentimiento aparte (consiente_whatsapp), que el jugador puede retirar.
//  - Borrar la foto borra tambien sus retratos y cancela lo pendiente.
//  - Nada de esto puede romper el quiz ni el torneo: quien llama captura errores.

import { nuevoId, ahora, enMinutos, ajustes, auditar, registrar } from "../evento/db.js";
import { sentenciaEncolar } from "../evento/outbox-db.js";
import { mensajeRetrato, claveRetrato } from "../evento/outbox.js";
import { tipoPorBytes, dimensionesJpeg, tieneExif, sha256Hex } from "../evento/imagen.js";
import { comoBytes } from "../evento/fotos.js";
import { promptDelRetrato, semillaDe, WORKFLOW, TAMANO } from "./prompts.js";

export const TIPO = "generar_retrato";
// Cargar el modelo la primera vez tarda; despues cada retrato son segundos.
// El generador renueva el plazo mientras pinta.
export const MINUTOS_DE_LEASE = 10;
export const MAX_BYTES = 1.5 * 1024 * 1024;
const ESPERAS_REINTENTO_MIN = [1, 3, 10];
// Cuanto mas bajo, antes se pinta. Lo que pide el organizador a mano va primero,
// despues el del quiz recien terminado (alguien esperando en su movil) y al
// final los pedidos por adelantado.
const PRIORIDAD_QUIZ = 100;
const PRIORIDAD_ORGANIZADOR = 50;
const PRIORIDAD_PREGENERADO = 200;
// Parejas jugador-personaje por peticion al pregenerar.
export const LOTE_PREGENERAR = 12;

const leer = (texto, porDefecto) => {
  try {
    return JSON.parse(texto || "");
  } catch {
    return porDefecto;
  }
};

export function opcionesDeRetratos(config) {
  return {
    // Pedir retrato al terminar el quiz o subir la foto.
    activos: config.retratos_activos !== false,
    // Retener los retratos hasta que el organizador los mande al grupo.
    revision: config.retratos_revision === true,
    // Publicar retratos en WhatsApp (ademas de whatsapp_activo).
    whatsapp: config.whatsapp_retratos !== false,
  };
}

async function datosDelJugador(env, participanteId) {
  return env.DB.prepare(
    `SELECT p.id, p.evento_id, p.nombre, p.alias, p.estado, p.consiente_foto, p.consiente_whatsapp,
            f.id AS foto_id, f.medio_id AS foto_medio_id,
            pp.personaje_id, pp.intento_id,
            pj.nombre AS personaje, pj.carta_nombre, pj.artista, pj.url_original, pj.prompt,
            n.nombre AS nivel
       FROM evt_participantes p
       LEFT JOIN evt_fotos f ON f.participante_id = p.id AND f.es_principal = 1 AND f.estado IN ('pendiente_validacion','valida')
       LEFT JOIN evt_participante_personaje pp ON pp.participante_id = p.id
       LEFT JOIN evt_personajes pj ON pj.id = pp.personaje_id
       LEFT JOIN evt_niveles n ON n.id = pj.nivel_id
      WHERE p.id = ?`
  )
    .bind(participanteId)
    .first();
}

// ---------------------------------------------------------------------
//  Pedir un retrato
// ---------------------------------------------------------------------

/**
 * Pide el retrato del jugador con su foto principal y su personaje actuales.
 *
 * Sin `forzar`, pedirlo dos veces con la misma foto y el mismo personaje no hace
 * nada (los ids son deterministas y los INSERT no duplican). Con `forzar`
 * ("Regenerar" en la mesa de control) se pinta otro. En los dos casos se cancela
 * lo que quedara pendiente de peticiones anteriores del mismo jugador.
 */
export async function solicitarRetrato(env, evento, participanteId, { actor = "sistema", forzar = false, config = null } = {}) {
  const opciones = opcionesDeRetratos(config || (await ajustes(env, evento.id)));
  if (!forzar && !opciones.activos) return { pedido: false, motivo: "desactivados" };

  const j = await datosDelJugador(env, participanteId);
  if (!j || j.evento_id !== evento.id) return { pedido: false, motivo: "participante_ajeno" };
  if (j.estado === "excluido") return { pedido: false, motivo: "excluido" };
  if (j.consiente_foto !== 1 || !j.foto_id) return { pedido: false, motivo: "sin_foto" };
  if (!j.personaje_id) return { pedido: false, motivo: "sin_personaje" };

  const sesionId = `retrato:${j.id}:${j.foto_id}:${j.personaje_id}`;
  if (!forzar) {
    const ya = await env.DB.prepare(`SELECT id FROM evt_photocall_sesiones WHERE id = ? AND estado != 'cancelada'`).bind(sesionId).first();
    if (ya) {
      // Pregenerado: ya estaba pedido (o pintado) antes del quiz. Si esta listo
      // y el jugador lo comparte, sale al grupo ahora, que es cuando toca.
      let publicacion = null;
      try {
        publicacion = await publicarPendientesDe(env, evento, j.id);
      } catch (e) {
        registrar("error", "retrato_publicacion_fallida", { participante: j.id, error: String(e && e.message) });
      }
      return { pedido: false, motivo: "ya_pedido", sesion_id: sesionId, publicacion };
    }
  }

  const imagenId = forzar ? nuevoId() : `${sesionId}:1`;
  const sentencias = sentenciasDeRetrato(env, evento, {
    participanteId: j.id,
    fotoId: j.foto_id,
    fotoMedioId: j.foto_medio_id,
    personajeId: j.personaje_id,
    personaje: j.personaje,
    cartaNombre: j.carta_nombre,
    promptPropio: j.prompt,
    nivel: j.nivel,
    arteUrl: j.url_original,
    intentoId: j.intento_id,
    imagenId,
    origen: forzar ? "regenerado" : "automatico",
    prioridad: forzar ? PRIORIDAD_ORGANIZADOR : PRIORIDAD_QUIZ,
    actor,
  });

  const momento = ahora();
  await env.DB.batch([
    // Lo pendiente de la foto ANTERIOR ya no sirve. Los retratos pedidos por
    // adelantado para otros personajes (misma foto) se quedan: son los que
    // hacen que al terminar el quiz el suyo ya este pintado.
    env.DB.prepare(
      `UPDATE evt_trabajos SET estado = 'cancelado', error = 'El jugador cambió su foto', actualizado_en = ?
        WHERE evento_id = ? AND tipo = ? AND estado IN ('encolado','reclamado','ejecutando')
          AND json_extract(carga_json, '$.participante_id') = ?
          AND json_extract(carga_json, '$.foto_id') != ?`
    ).bind(momento, evento.id, TIPO, j.id, j.foto_id),
    env.DB.prepare(
      `UPDATE evt_imagenes_generadas SET estado = 'fallida', error = 'El jugador cambió su foto'
        WHERE estado IN ('pendiente','generando')
          AND json_extract(parametros_json, '$.participante_id') = ?
          AND json_extract(parametros_json, '$.foto_id') != ?`
    ).bind(j.id, j.foto_id),
    ...sentencias,
  ]);

  await auditar(env, {
    eventoId: evento.id,
    actor,
    accion: forzar ? "retrato_regenerado" : "retrato_pedido",
    entidad: "participante",
    entidadId: j.id,
    detalle: { imagen_id: imagenId, foto_id: j.foto_id, personaje: j.personaje },
  });
  registrar("info", "retrato_pedido", { participante: j.id, forzar });
  return { pedido: true, imagen_id: imagenId, sesion_id: sesionId };
}

/** Las sentencias que dejan pedido un retrato (sesion, cara, imagen y trabajo). */
function sentenciasDeRetrato(env, evento, d) {
  const sesionId = `retrato:${d.participanteId}:${d.fotoId}:${d.personajeId}`;
  const imagenId = d.imagenId || `${sesionId}:1`;
  const parametros = {
    origen: d.origen,
    participante_id: d.participanteId,
    foto_id: d.fotoId,
    personaje_id: d.personajeId,
    intento_id: d.intentoId || null,
    personaje: d.personaje,
    carta: d.cartaNombre || d.personaje,
    nivel: d.nivel,
    arte_url: d.arteUrl,
    prompt: promptDelRetrato({ nombre: d.personaje, carta_nombre: d.cartaNombre, prompt: d.promptPropio }),
    ancho: TAMANO.ancho,
    alto: TAMANO.alto,
  };
  const carga = { imagen_id: imagenId, sesion_id: sesionId, participante_id: d.participanteId, foto_id: d.fotoId, personaje_id: d.personajeId };
  return [
    env.DB.prepare(
      `INSERT INTO evt_photocall_sesiones (id, evento_id, medio_id, modo, estado, caras_detectadas, creada_por)
       VALUES (?, ?, ?, 'recreate_art', 'generando', 1, ?)
       ON CONFLICT (id) DO UPDATE SET estado = 'generando'`
    ).bind(sesionId, evento.id, d.fotoMedioId, d.actor || "sistema"),
    env.DB.prepare(
      `INSERT INTO evt_photocall_caras (id, sesion_id, indice, caja_json, participante_id, confianza)
       VALUES (?, ?, 0, '{"origen":"foto_del_jugador"}', ?, 'alta')
       ON CONFLICT (id) DO NOTHING`
    ).bind(`${sesionId}:cara`, sesionId, d.participanteId),
    // Repintar (d.rehacer): la imagen vuelve a "pendiente" con el prompt y la
    // semilla de ahora, y el trabajo de antes se borra para que la clave de
    // idempotencia no impida encolar el nuevo. Sin rehacer, lo de siempre:
    // pedir dos veces lo mismo no duplica nada.
    env.DB.prepare(
      d.rehacer
        ? `INSERT INTO evt_imagenes_generadas (id, sesion_id, estado, workflow, semilla, parametros_json)
           VALUES (?, ?, 'pendiente', ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET estado = 'pendiente', workflow = excluded.workflow,
             semilla = excluded.semilla, parametros_json = excluded.parametros_json,
             error = NULL, duracion_ms = NULL`
        : `INSERT INTO evt_imagenes_generadas (id, sesion_id, estado, workflow, semilla, parametros_json)
           VALUES (?, ?, 'pendiente', ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`
    ).bind(imagenId, sesionId, WORKFLOW, String(semillaDe(d.rehacer ? `${imagenId}:${Date.now()}` : imagenId)), JSON.stringify(parametros)),
    ...(d.rehacer
      ? [env.DB.prepare(`DELETE FROM evt_trabajos WHERE clave_idempotencia = ?`).bind(`retrato:${imagenId}`)]
      : []),
    env.DB.prepare(
      `INSERT INTO evt_trabajos (id, evento_id, tipo, carga_json, clave_idempotencia, prioridad)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (clave_idempotencia) WHERE clave_idempotencia IS NOT NULL DO NOTHING`
    ).bind(nuevoId(), evento.id, TIPO, JSON.stringify(carga), `retrato:${imagenId}`, d.prioridad || PRIORIDAD_QUIZ),
  ];
}

/**
 * Pide por adelantado el retrato de CADA personaje del evento para los
 * jugadores que ya tienen foto. Asi, al terminar el quiz, el que les toque ya
 * esta pintado y les sale al momento en vez de hacerles esperar.
 *
 * Trabaja por lotes: el plan gratuito da 10 ms de CPU por peticion, asi que la
 * mesa de control repite la llamada mientras queden (como al publicar mazos).
 */
export async function pregenerarRetratos(env, evento, { lote = LOTE_PREGENERAR, rehacer = false } = {}) {
  // Las parejas jugador-personaje que faltan, con todo lo necesario, en una
  // sola consulta: el id de la sesion es determinista, asi que se sabe en SQL
  // cual esta ya pedida.
  const { results } = await env.DB.prepare(
    `SELECT p.id AS participante_id, f.id AS foto_id, f.medio_id AS foto_medio_id,
            pj.id AS personaje_id, pj.nombre AS personaje, pj.carta_nombre, pj.prompt, pj.url_original,
            n.nombre AS nivel
       FROM evt_participantes p
       JOIN evt_fotos f ON f.participante_id = p.id AND f.es_principal = 1 AND f.estado IN ('pendiente_validacion','valida')
       JOIN evt_niveles n ON n.evento_id = p.evento_id
       JOIN evt_personajes pj ON pj.nivel_id = n.id AND pj.habilitado = 1
      WHERE p.evento_id = ? AND p.estado != 'excluido' AND p.consiente_foto = 1
        AND ${
          rehacer
            ? // Repintado: las que ya estan pintadas o fallidas, de lote en lote.
              `EXISTS (SELECT 1 FROM evt_imagenes_generadas i
                        WHERE i.id = 'retrato:' || p.id || ':' || f.id || ':' || pj.id || ':1'
                          AND i.estado IN ('lista','fallida'))`
            : `NOT EXISTS (SELECT 1 FROM evt_photocall_sesiones s
                            WHERE s.id = 'retrato:' || p.id || ':' || f.id || ':' || pj.id AND s.estado != 'cancelada')`
        }
      ORDER BY p.nombre COLLATE NOCASE ASC, pj.rowid ASC
      LIMIT ?`
  )
    .bind(evento.id, lote + 1)
    .all();

  const parejas = (results || []).slice(0, lote);
  if (parejas.length === 0) return { pedidos: 0, quedan: false };

  const sentencias = [];
  for (const p of parejas) {
    sentencias.push(
      ...sentenciasDeRetrato(env, evento, {
        participanteId: p.participante_id,
        fotoId: p.foto_id,
        fotoMedioId: p.foto_medio_id,
        personajeId: p.personaje_id,
        personaje: p.personaje,
        cartaNombre: p.carta_nombre,
        promptPropio: p.prompt,
        nivel: p.nivel,
        arteUrl: p.url_original,
        origen: rehacer ? "repintado" : "pregenerado",
        prioridad: PRIORIDAD_PREGENERADO,
        actor: "admin",
        rehacer,
      })
    );
  }
  await env.DB.batch(sentencias);
  registrar("info", "retratos_pregenerados", { evento: evento.id, pedidos: parejas.length });
  return { pedidos: parejas.length, quedan: (results || []).length > lote };
}

// ---------------------------------------------------------------------
//  El generador: reclamar, renovar, foto, entregar y fallar
// ---------------------------------------------------------------------

/**
 * Trabajos que agotaron sus intentos sin que el generador terminara (se apago a
 * mitad): quedan fallidos para que la mesa de control lo vea.
 */
export async function barrerTrabajosCaducados(env, eventos) {
  const ids = (Array.isArray(eventos) ? eventos : [eventos]).map((e) => (e && e.id) || e).filter(Boolean);
  if (ids.length === 0) return;
  const marcadores = ids.map(() => "?").join(",");
  const momento = ahora();
  // Los caducados, en una sola subconsulta: nada de recorrerlos en JavaScript
  // (el plan gratuito da 10 ms de CPU por peticion y el generador late a menudo).
  const caducados = `SELECT %s FROM evt_trabajos
       WHERE evento_id IN (${marcadores}) AND tipo = ? AND estado IN ('reclamado','ejecutando')
         AND lease_expira_en <= ? AND intentos >= max_intentos`;
  const aviso = "El generador no terminó a tiempo";
  // Antes las imagenes y las sesiones, que se eligen por el estado del trabajo.
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE evt_imagenes_generadas SET estado = 'fallida', error = ?
        WHERE estado IN ('pendiente','generando')
          AND id IN (${caducados.replace("%s", "json_extract(carga_json, '$.imagen_id')")})`
    ).bind(aviso, ...ids, TIPO, momento),
    env.DB.prepare(
      `UPDATE evt_photocall_sesiones SET estado = 'fallida'
        WHERE estado = 'generando'
          AND id IN (${caducados.replace("%s", "json_extract(carga_json, '$.sesion_id')")})`
    ).bind(...ids, TIPO, momento),
    env.DB.prepare(
      `UPDATE evt_trabajos SET estado = 'fallido', error = COALESCE(error, ?), actualizado_en = ?
        WHERE id IN (${caducados.replace("%s", "id")})`
    ).bind(aviso, momento, ...ids, TIPO, momento),
  ]);
}

/**
 * Cuantos retratos esperan en los eventos dados y si alguno los tiene
 * encendidos. Los eventos con los retratos apagados no cuentan.
 */
export async function pendientesDeRetrato(env, eventos) {
  const ids = (Array.isArray(eventos) ? eventos : [eventos]).map((e) => (e && e.id) || e).filter(Boolean);
  if (ids.length === 0) return { pendientes: 0, activos: false };
  const marcadores = ids.map(() => "?").join(",");
  const apagado = `EXISTS (SELECT 1 FROM evt_ajustes a
                            WHERE a.evento_id = %s AND a.clave = 'retratos_activos' AND a.valor = 'false')`;
  const fila = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM evt_trabajos t
         WHERE t.evento_id IN (${marcadores}) AND t.tipo = ? AND t.intentos < t.max_intentos
           AND (t.estado = 'encolado' OR (t.estado IN ('reclamado','ejecutando') AND t.lease_expira_en <= ?))
           AND NOT ${apagado.replace("%s", "t.evento_id")}) AS pendientes,
       (SELECT COUNT(*) FROM evt_eventos e
         WHERE e.id IN (${marcadores}) AND NOT ${apagado.replace("%s", "e.id")}) AS activos`
  )
    .bind(...ids, TIPO, ahora(), ...ids)
    .first();
  return { pendientes: (fila && fila.pendientes) || 0, activos: Boolean(fila && fila.activos > 0) };
}

async function marcarImagenFallida(env, imagenId, sesionId, error) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE evt_imagenes_generadas SET estado = 'fallida', error = ? WHERE id = ? AND estado IN ('pendiente','generando')`).bind(
      String(error).slice(0, 500),
      imagenId
    ),
    env.DB.prepare(`UPDATE evt_photocall_sesiones SET estado = 'fallida' WHERE id = ? AND estado = 'generando'`).bind(sesionId || ""),
  ]);
}

/**
 * Reclama el siguiente retrato de forma ATOMICA (una sola sentencia UPDATE ...
 * RETURNING) y devuelve todo lo que el generador necesita, o null.
 */
export async function reclamarRetrato(env, eventos, agenteId) {
  const lista = Array.isArray(eventos) ? eventos : [eventos];
  const ids = lista.map((e) => e.id);
  if (ids.length === 0) return null;
  const marcadores = ids.map(() => "?").join(",");

  for (let vuelta = 0; vuelta < 5; vuelta++) {
    const momento = ahora();
    // Un solo UPDATE para todos los eventos del generador: con el codigo
    // global puede haber varios y una consulta por evento se come la CPU.
    const trabajo = await env.DB.prepare(
      `UPDATE evt_trabajos
          SET estado = 'reclamado', agente_id = ?, intentos = intentos + 1, lease_expira_en = ?, latido_en = ?, actualizado_en = ?
        WHERE id = (
          SELECT t.id FROM evt_trabajos t
           WHERE t.evento_id IN (${marcadores}) AND t.tipo = ? AND t.intentos < t.max_intentos
             AND ((t.estado = 'encolado' AND (t.lease_expira_en IS NULL OR t.lease_expira_en <= ?))
               OR (t.estado IN ('reclamado','ejecutando') AND t.lease_expira_en <= ?))
             AND NOT EXISTS (SELECT 1 FROM evt_ajustes a
                              WHERE a.evento_id = t.evento_id AND a.clave = 'retratos_activos' AND a.valor = 'false')
           ORDER BY t.prioridad ASC, t.rowid ASC
           LIMIT 1
        )
        RETURNING id, evento_id, carga_json, intentos, max_intentos`
    )
      .bind(agenteId, enMinutos(MINUTOS_DE_LEASE), momento, momento, ...ids, TIPO, momento, momento)
      .first();
    if (!trabajo) return null;
    const evento = lista.find((e) => e.id === trabajo.evento_id) || lista[0];

    const carga = leer(trabajo.carga_json, {});
    const fila = await env.DB.prepare(
      `SELECT ig.id, ig.estado, ig.semilla, ig.workflow, ig.parametros_json,
              p.nombre, p.alias, p.consiente_foto,
              f.estado AS foto_estado
         FROM evt_imagenes_generadas ig
         JOIN evt_participantes p ON p.id = ?
         LEFT JOIN evt_fotos f ON f.id = ?
        WHERE ig.id = ?`
    )
      .bind(carga.participante_id || "", carga.foto_id || "", carga.imagen_id || "")
      .first();

    // La foto se borro o el retrato ya no hace falta: se descarta y se mira el siguiente.
    const vigente = fila && fila.consiente_foto === 1 && ["pendiente_validacion", "valida"].includes(fila.foto_estado) && ["pendiente", "generando"].includes(fila.estado);
    if (!vigente) {
      await env.DB.prepare(`UPDATE evt_trabajos SET estado = 'cancelado', error = 'La foto o el retrato ya no están disponibles', actualizado_en = ? WHERE id = ?`)
        .bind(ahora(), trabajo.id)
        .run();
      continue;
    }

    await env.DB.prepare(`UPDATE evt_imagenes_generadas SET estado = 'generando' WHERE id = ?`).bind(fila.id).run();
    const parametros = leer(fila.parametros_json, {});
    registrar("info", "retrato_reclamado", { evento: evento.id, trabajo: trabajo.id, intento: trabajo.intentos });

    return {
      id: trabajo.id,
      tipo: TIPO,
      evento: { id: evento.id, nombre: evento.nombre },
      intentos: trabajo.intentos,
      max_intentos: trabajo.max_intentos,
      segundos_de_plazo: MINUTOS_DE_LEASE * 60,
      retrato: {
        imagen_id: fila.id,
        jugador: fila.alias || fila.nombre,
        personaje: parametros.personaje,
        carta: parametros.carta,
        nivel: parametros.nivel,
        arte_url: parametros.arte_url,
        prompt: parametros.prompt,
        semilla: Number(fila.semilla) || 0,
        workflow: fila.workflow,
        ancho: parametros.ancho,
        alto: parametros.alto,
        // La foto se pide aparte, con el mismo codigo, mientras el trabajo sea suyo.
        foto_url: `/api/evento/generador/trabajos/${encodeURIComponent(trabajo.id)}/foto`,
      },
    };
  }
  return null;
}

async function trabajoActivo(env, evento, trabajoId) {
  const t = await env.DB.prepare(
    `SELECT id, estado, carga_json, intentos, max_intentos, creado_en FROM evt_trabajos
      WHERE id = ? AND evento_id = ? AND tipo = ?`
  )
    .bind(trabajoId, evento.id, TIPO)
    .first();
  if (!t) return { error: "Trabajo no encontrado", status: 404 };
  if (!["reclamado", "ejecutando"].includes(t.estado)) {
    return { error: `El trabajo está ${t.estado}`, status: 409, estado: t.estado };
  }
  return { trabajo: t, carga: leer(t.carga_json, {}) };
}

/** Renueva el plazo mientras se pinta. Si el trabajo se cancelo, lo dice. */
export async function renovarTrabajo(env, evento, trabajoId) {
  const r = await env.DB.prepare(
    `UPDATE evt_trabajos SET estado = 'ejecutando', lease_expira_en = ?, latido_en = ?, actualizado_en = ?
      WHERE id = ? AND evento_id = ? AND tipo = ? AND estado IN ('reclamado','ejecutando')`
  )
    .bind(enMinutos(MINUTOS_DE_LEASE), ahora(), ahora(), trabajoId, evento.id, TIPO)
    .run();
  if (r.meta && r.meta.changes > 0) return { ok: true };
  const t = await env.DB.prepare(`SELECT estado FROM evt_trabajos WHERE id = ? AND evento_id = ?`).bind(trabajoId, evento.id).first();
  return { ok: false, estado: t ? t.estado : null };
}

/** La foto del jugador, solo mientras el trabajo este activo. */
export async function fotoDelTrabajo(env, evento, trabajoId) {
  const activo = await trabajoActivo(env, evento, trabajoId);
  if (activo.error) return activo;
  const fila = await env.DB.prepare(
    `SELECT m.bytes, m.tipo_contenido FROM evt_fotos f JOIN evt_medios m ON m.id = f.medio_id
      WHERE f.id = ? AND f.estado IN ('pendiente_validacion','valida')`
  )
    .bind(activo.carga.foto_id || "")
    .first();
  if (!fila) return { error: "La foto ya no está disponible", status: 410 };
  return { bytes: comoBytes(fila.bytes), tipo: fila.tipo_contenido };
}

export function validarRetrato(bytes) {
  if (!bytes || bytes.length === 0) return { valida: false, error: "No se recibió ninguna imagen" };
  if (bytes.length > MAX_BYTES) return { valida: false, error: "El retrato pesa demasiado (máximo 1,5 MB): baja la calidad del JPEG" };
  if (tipoPorBytes(bytes) !== "image/jpeg") return { valida: false, error: "El retrato debe llegar como JPEG" };
  const dim = dimensionesJpeg(bytes);
  if (!dim) return { valida: false, error: "El JPEG está dañado" };
  if (dim.ancho > 2048 || dim.alto > 2048 || dim.ancho < 256 || dim.alto < 256) {
    return { valida: false, error: "El retrato debe medir entre 256 y 2048 px por lado" };
  }
  if (tieneExif(bytes)) return { valida: false, error: "El retrato no puede llevar metadatos EXIF" };
  return { valida: true, ...dim };
}

/** Guarda el retrato pintado y, si procede, lo manda al grupo. */
export async function completarRetrato(env, evento, trabajoId, bytes, informe = {}) {
  const activo = await trabajoActivo(env, evento, trabajoId);
  if (activo.error) return { ok: false, status: activo.status, error: activo.error };
  const validacion = validarRetrato(bytes);
  if (!validacion.valida) return { ok: false, status: 400, error: validacion.error };

  const { carga, trabajo } = activo;
  const imagen = await env.DB.prepare(`SELECT id, estado, parametros_json, sesion_id FROM evt_imagenes_generadas WHERE id = ?`)
    .bind(carga.imagen_id || "")
    .first();
  if (!imagen || !["pendiente", "generando"].includes(imagen.estado)) {
    await env.DB.prepare(`UPDATE evt_trabajos SET estado = 'cancelado', actualizado_en = ? WHERE id = ?`).bind(ahora(), trabajoId).run();
    return { ok: false, status: 409, error: "Ese retrato ya no hace falta" };
  }

  const medioId = nuevoId();
  const parametros = {
    ...leer(imagen.parametros_json, {}),
    // Lo que cuente el generador: modelos, pasos, tiempos. Nunca datos personales.
    generador: limpiarInforme(informe),
    ancho_final: validacion.ancho,
    alto_final: validacion.alto,
  };
  const duracion = Number(informe.duracion_ms);
  const cambio = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO evt_medios (id, evento_id, tipo_contenido, bytes, tamano, hash_sha256, privado)
       VALUES (?, ?, 'image/jpeg', ?, ?, ?, 1)`
    ).bind(medioId, evento.id, bytes, bytes.length, await sha256Hex(bytes)),
    env.DB.prepare(
      `UPDATE evt_imagenes_generadas SET estado = 'lista', medio_id = ?, parametros_json = ?, duracion_ms = ?, error = NULL
        WHERE id = ? AND estado IN ('pendiente','generando')`
    ).bind(medioId, JSON.stringify(parametros), Number.isFinite(duracion) ? Math.round(duracion) : null, imagen.id),
    env.DB.prepare(`UPDATE evt_photocall_sesiones SET estado = 'completada' WHERE id = ?`).bind(imagen.sesion_id),
    env.DB.prepare(
      `UPDATE evt_trabajos SET estado = 'completado', resultado_json = ?, error = NULL, lease_expira_en = NULL, actualizado_en = ?
        WHERE id = ? AND estado IN ('reclamado','ejecutando')`
    ).bind(JSON.stringify({ imagen_id: imagen.id, medio_id: medioId, bytes: bytes.length }), ahora(), trabajoId),
  ]);
  if (!(cambio[1].meta && cambio[1].meta.changes > 0)) {
    await env.DB.prepare(`DELETE FROM evt_medios WHERE id = ?`).bind(medioId).run();
    return { ok: false, status: 409, error: "Ese retrato ya no hace falta" };
  }

  await auditar(env, {
    eventoId: evento.id,
    actor: "generador",
    accion: "retrato_listo",
    entidad: "imagen_generada",
    entidadId: imagen.id,
    detalle: { trabajo: trabajoId, intentos: trabajo.intentos, bytes: bytes.length, ancho: validacion.ancho, alto: validacion.alto },
  });
  registrar("info", "retrato_listo", { evento: evento.id, imagen: imagen.id, bytes: bytes.length });

  const publicacion = await publicarRetrato(env, evento, imagen.id, { automatico: true });
  return { ok: true, imagen_id: imagen.id, publicacion };
}

// Solo campos conocidos, cortos y en ASCII: el informe lo escribe un programa
// externo y acaba en la base.
export function limpiarInforme(informe) {
  const ascii = (v) => String(v).replace(/[^\x20-\x7E]/g, "?").slice(0, 200);
  const salida = {};
  for (const clave of ["workflow", "version", "comfyui"]) {
    if (informe && typeof informe[clave] === "string") salida[clave] = ascii(informe[clave]);
  }
  for (const clave of ["pasos", "duracion_ms", "semilla"]) {
    const n = Number(informe && informe[clave]);
    if (informe && informe[clave] !== undefined && Number.isFinite(n)) salida[clave] = n;
  }
  if (informe && informe.simulado === true) salida.simulado = true;
  if (informe && Array.isArray(informe.modelos)) salida.modelos = informe.modelos.slice(0, 6).map(ascii);
  return salida;
}

/** El generador no pudo pintarlo. Si es reintentable, vuelve a la cola con espera. */
export async function fallarRetrato(env, evento, trabajoId, { error, reintentable = true } = {}) {
  const activo = await trabajoActivo(env, evento, trabajoId);
  if (activo.error) return { ok: false, status: activo.status, error: activo.error };
  const { trabajo, carga } = activo;
  const detalle = String(error || "Error del generador").slice(0, 500);

  if (reintentable && trabajo.intentos < trabajo.max_intentos) {
    const espera = ESPERAS_REINTENTO_MIN[Math.min(trabajo.intentos - 1, ESPERAS_REINTENTO_MIN.length - 1)];
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE evt_trabajos SET estado = 'encolado', error = ?, lease_expira_en = ?, actualizado_en = ?
          WHERE id = ? AND estado IN ('reclamado','ejecutando')`
      ).bind(detalle, enMinutos(espera), ahora(), trabajoId),
      env.DB.prepare(`UPDATE evt_imagenes_generadas SET estado = 'pendiente', error = ? WHERE id = ? AND estado = 'generando'`).bind(
        detalle,
        carga.imagen_id || ""
      ),
    ]);
    registrar("warn", "retrato_reintento", { evento: evento.id, trabajo: trabajoId, intento: trabajo.intentos });
    return { ok: true, estado: "encolado", reintento_en_minutos: espera };
  }

  await env.DB.prepare(
    `UPDATE evt_trabajos SET estado = 'fallido', error = ?, lease_expira_en = NULL, actualizado_en = ?
      WHERE id = ? AND estado IN ('reclamado','ejecutando')`
  )
    .bind(detalle, ahora(), trabajoId)
    .run();
  await marcarImagenFallida(env, carga.imagen_id || "", carga.sesion_id, detalle);
  registrar("warn", "retrato_fallido", { evento: evento.id, trabajo: trabajoId });
  return { ok: true, estado: "fallido" };
}

// ---------------------------------------------------------------------
//  Publicar en el grupo
// ---------------------------------------------------------------------

async function imagenConJugador(env, eventoId, imagenId) {
  return env.DB.prepare(
    `SELECT ig.id, ig.estado, ig.medio_id, ig.parametros_json,
            p.id AS participante_id, p.nombre, p.alias, p.consiente_whatsapp,
            pp.personaje_id AS personaje_asignado
       FROM evt_imagenes_generadas ig
       JOIN evt_photocall_sesiones s ON s.id = ig.sesion_id AND s.evento_id = ? AND s.modo = 'recreate_art'
       JOIN evt_photocall_caras c ON c.sesion_id = s.id AND c.indice = 0
       JOIN evt_participantes p ON p.id = c.participante_id
       LEFT JOIN evt_participante_personaje pp ON pp.participante_id = p.id
      WHERE ig.id = ?`
  )
    .bind(eventoId, imagenId)
    .first();
}

/**
 * Encola el retrato en WhatsApp como imagen con pie de foto.
 *
 * Automatico (al terminar de pintarse): solo si el organizador no los revisa
 * antes y los retratos van a WhatsApp. A mano (la mesa de control): siempre
 * lleva sufijo, para poder reenviarlo. En los dos casos hace falta que el
 * jugador haya aceptado compartirlo.
 */
export async function publicarRetrato(env, evento, imagenId, { automatico = false, actor = "sistema", sufijo = null } = {}) {
  const config = await ajustes(env, evento.id);
  const opciones = opcionesDeRetratos(config);
  if (automatico && (opciones.revision || !opciones.whatsapp)) return { encolado: false, motivo: opciones.revision ? "en_revision" : "whatsapp_retratos_desactivado" };

  const fila = await imagenConJugador(env, evento.id, imagenId);
  if (!fila) return { encolado: false, motivo: "no_encontrado" };
  if (fila.estado !== "lista" || !fila.medio_id) return { encolado: false, motivo: "no_esta_listo" };
  if (fila.consiente_whatsapp !== 1) return { encolado: false, motivo: "sin_permiso_del_jugador" };
  if (config.whatsapp_activo !== true) return { encolado: false, motivo: "whatsapp_desactivado" };

  const parametros = leer(fila.parametros_json, {});
  // Al grupo solo va el retrato de SU criatura, y cuando ya la tiene: los
  // pedidos por adelantado se pintan antes del quiz y no deben adelantar nada.
  if (automatico && parametros.personaje_id && parametros.personaje_id !== fila.personaje_asignado) {
    return { encolado: false, motivo: "no_es_su_personaje" };
  }
  const texto = mensajeRetrato(config, { jugador: fila.alias || fila.nombre, personaje: parametros.personaje, nivel: parametros.nivel });
  const sentencia = sentenciaEncolar(env, config, {
    eventoId: evento.id,
    clave: claveRetrato(imagenId, sufijo || (automatico ? null : `manual-${nuevoId()}`)),
    texto,
    referencia: `retrato:${imagenId}`,
    medioId: fila.medio_id,
  });
  if (!sentencia) return { encolado: false, motivo: "whatsapp_desactivado" };
  const r = await sentencia.run();
  const encolado = Boolean(r.meta && r.meta.changes > 0);
  if (encolado && !automatico) {
    await auditar(env, { eventoId: evento.id, actor, accion: "retrato_publicado", entidad: "imagen_generada", entidadId: imagenId });
  }
  return { encolado, motivo: encolado ? null : "ya_encolado", silenciado: config.whatsapp_silencioso === true };
}

/** Publica los retratos listos del jugador que no hayan salido (tras aceptar compartir). */
export async function publicarPendientesDe(env, evento, participanteId) {
  const actual = await retratoActual(env, participanteId);
  if (!actual || actual.estado !== "lista") return { encolado: false, motivo: "no_esta_listo" };
  // Ya salio o esta en camino. Si se cancelo al retirar el permiso, la clave
  // original esta gastada: se encola con otra.
  if (actual.publicacion && actual.publicacion !== "cancelado") return { encolado: false, motivo: "ya_encolado" };
  return publicarRetrato(env, evento, actual.id, {
    automatico: true,
    sufijo: actual.publicacion === "cancelado" ? `otra-${nuevoId()}` : null,
  });
}

/** El jugador retira el permiso de compartir: se cancela lo que aun no ha salido. */
export async function cancelarPublicacionesDe(env, participanteId) {
  const r = await env.DB.prepare(
    `UPDATE evt_outbox SET estado = 'cancelado', error = 'El jugador retiró el permiso para compartir su retrato'
      WHERE estado IN ('pendiente','silenciado','fallido') AND referencia LIKE 'retrato:%'
        AND substr(referencia, 9) IN (
          SELECT ig.id FROM evt_imagenes_generadas ig
            JOIN evt_photocall_caras c ON c.sesion_id = ig.sesion_id
           WHERE c.participante_id = ?)`
  )
    .bind(participanteId)
    .run();
  return (r.meta && r.meta.changes) || 0;
}

// ---------------------------------------------------------------------
//  Borrado (el jugador borra su foto)
// ---------------------------------------------------------------------

/** Sentencias que borran los retratos del jugador; van en el batch del borrado de su foto. */
export function sentenciasBorrarRetratos(env, participanteId) {
  const imagenesDelJugador = `SELECT ig.id FROM evt_imagenes_generadas ig
       JOIN evt_photocall_caras c ON c.sesion_id = ig.sesion_id
       JOIN evt_photocall_sesiones s ON s.id = ig.sesion_id AND s.modo = 'recreate_art'
      WHERE c.participante_id = ?`;
  return [
    env.DB.prepare(
      `UPDATE evt_trabajos SET estado = 'cancelado', error = 'El jugador borró su foto', actualizado_en = datetime('now')
        WHERE tipo = ? AND estado IN ('encolado','reclamado','ejecutando') AND json_extract(carga_json, '$.participante_id') = ?`
    ).bind(TIPO, participanteId),
    env.DB.prepare(
      `UPDATE evt_outbox SET estado = 'cancelado', error = 'El jugador borró su foto'
        WHERE estado IN ('pendiente','silenciado','fallido','reclamado') AND referencia LIKE 'retrato:%'
          AND substr(referencia, 9) IN (${imagenesDelJugador})`
    ).bind(participanteId),
    env.DB.prepare(
      `DELETE FROM evt_medios WHERE id IN (
         SELECT ig.medio_id FROM evt_imagenes_generadas ig WHERE ig.medio_id IS NOT NULL AND ig.id IN (${imagenesDelJugador}))`
    ).bind(participanteId),
    env.DB.prepare(
      `UPDATE evt_imagenes_generadas SET medio_id = NULL, estado = 'fallida', error = 'Borrado por el jugador'
        WHERE id IN (${imagenesDelJugador})`
    ).bind(participanteId),
    env.DB.prepare(
      `UPDATE evt_photocall_sesiones SET estado = 'cancelada'
        WHERE modo = 'recreate_art' AND id IN (SELECT sesion_id FROM evt_photocall_caras WHERE participante_id = ?)`
    ).bind(participanteId),
  ];
}

// ---------------------------------------------------------------------
//  Lecturas: jugador y mesa de control
// ---------------------------------------------------------------------

/**
 * El retrato del jugador: el de SU personaje del quiz, con su trabajo y su
 * publicacion. Si todavia no tiene personaje no hay retrato que ensenar,
 * aunque esten pintados los de los demas personajes (se piden por adelantado
 * para que el suyo salga al momento al terminar el quiz).
 *
 * Entre varios del mismo personaje gana el de su foto de ahora, y antes uno
 * pintado que uno a medias.
 */
export async function retratoActual(env, participanteId) {
  const fila = await env.DB.prepare(
    `SELECT ig.id, ig.estado, ig.medio_id, ig.error, ig.parametros_json, ig.duracion_ms, ig.creada_en,
            t.estado AS trabajo_estado, t.intentos, t.max_intentos, t.error AS trabajo_error,
            (SELECT o.estado FROM evt_outbox o WHERE o.referencia = 'retrato:' || ig.id ORDER BY o.rowid DESC LIMIT 1) AS publicacion
       FROM evt_participante_personaje pp
       JOIN evt_photocall_caras c ON c.participante_id = pp.participante_id
       JOIN evt_photocall_sesiones s ON s.id = c.sesion_id AND s.modo = 'recreate_art' AND s.estado != 'cancelada'
       JOIN evt_imagenes_generadas ig ON ig.sesion_id = s.id
            AND json_extract(ig.parametros_json, '$.personaje_id') = pp.personaje_id
       LEFT JOIN evt_trabajos t ON t.clave_idempotencia = 'retrato:' || ig.id
      WHERE pp.participante_id = ?
      ORDER BY (json_extract(ig.parametros_json, '$.foto_id') = (
                  SELECT f.id FROM evt_fotos f
                   WHERE f.participante_id = pp.participante_id AND f.es_principal = 1
                     AND f.estado IN ('pendiente_validacion','valida') LIMIT 1)) DESC,
               (ig.estado = 'lista') DESC,
               ig.rowid DESC
      LIMIT 1`
  )
    .bind(participanteId)
    .first();
  return fila || null;
}

/**
 * Todos los retratos de un jugador para la mesa de control: el de su personaje
 * y los pedidos por adelantado para los demas. Sin bytes.
 */
export async function retratosDelJugador(env, evento, participanteId) {
  const { results } = await env.DB.prepare(
    `SELECT ig.id, ig.estado, ig.error, ig.creada_en,
            json_extract(ig.parametros_json, '$.personaje') AS personaje,
            json_extract(ig.parametros_json, '$.personaje_id') AS personaje_id,
            (SELECT 1 FROM evt_participante_personaje pp
              WHERE pp.participante_id = c.participante_id
                AND pp.personaje_id = json_extract(ig.parametros_json, '$.personaje_id')) AS es_el_suyo
       FROM evt_photocall_caras c
       JOIN evt_photocall_sesiones s ON s.id = c.sesion_id AND s.evento_id = ? AND s.modo = 'recreate_art' AND s.estado != 'cancelada'
       JOIN evt_imagenes_generadas ig ON ig.sesion_id = s.id
      WHERE c.participante_id = ?
      ORDER BY (ig.estado = 'lista') DESC, personaje COLLATE NOCASE ASC`
  )
    .bind(evento.id, participanteId)
    .all();
  return (results || []).map((r) => ({
    id: r.id,
    personaje: r.personaje,
    estado: r.estado,
    error: r.error || null,
    suyo: r.es_el_suyo === 1,
    creada_en: r.creada_en,
  }));
}

export async function compartirRetrato(env, participanteId) {
  const fila = await env.DB.prepare(`SELECT consiente_whatsapp FROM evt_participantes WHERE id = ?`).bind(participanteId).first();
  return Boolean(fila && fila.consiente_whatsapp === 1);
}

/** Lo que ve el jugador de su retrato. */
export async function vistaRetratoDelJugador(env, evento, participante, config = null) {
  const opciones = opcionesDeRetratos(config || (await ajustes(env, evento.id)));
  const p = await env.DB.prepare(
    `SELECT p.consiente_foto, p.consiente_whatsapp,
            (SELECT COUNT(*) FROM evt_fotos f WHERE f.participante_id = p.id AND f.es_principal = 1 AND f.estado IN ('pendiente_validacion','valida')) AS fotos
       FROM evt_participantes p WHERE p.id = ?`
  )
    .bind(participante.id)
    .first();
  const compartir = Boolean(p && p.consiente_whatsapp === 1);
  const actual = await retratoActual(env, participante.id);

  if (!actual) {
    if (!opciones.activos) return { estado: "desactivado", compartir };
    return { estado: p && p.consiente_foto === 1 && p.fotos > 0 ? "sin_pedir" : "sin_foto", compartir };
  }
  const parametros = leer(actual.parametros_json, {});
  const base = { compartir, personaje: parametros.personaje || null };
  if (actual.estado === "lista") {
    return {
      ...base,
      estado: "lista",
      url: `/api/evento/mi-retrato?v=${encodeURIComponent(actual.id)}`,
      publicacion: actual.publicacion || null,
    };
  }
  if (actual.estado === "fallida") return { ...base, estado: "fallida" };
  return { ...base, estado: ["reclamado", "ejecutando"].includes(actual.trabajo_estado) ? "generando" : "pendiente" };
}

/** Bytes del retrato listo mas reciente del jugador. */
export async function bytesDelRetrato(env, participanteId) {
  const actual = await retratoActual(env, participanteId);
  if (!actual || actual.estado !== "lista" || !actual.medio_id) return null;
  const medio = await env.DB.prepare(`SELECT bytes, tipo_contenido FROM evt_medios WHERE id = ?`).bind(actual.medio_id).first();
  return medio ? { bytes: comoBytes(medio.bytes), tipo: medio.tipo_contenido, id: actual.id } : null;
}

/** Bytes de cualquier retrato del evento (mesa de control y extension). */
export async function bytesDeImagen(env, eventoId, imagenId) {
  const fila = await env.DB.prepare(
    `SELECT m.bytes, m.tipo_contenido FROM evt_imagenes_generadas ig
       JOIN evt_photocall_sesiones s ON s.id = ig.sesion_id AND s.evento_id = ?
       JOIN evt_medios m ON m.id = ig.medio_id
      WHERE ig.id = ?`
  )
    .bind(eventoId, imagenId)
    .first();
  return fila ? { bytes: comoBytes(fila.bytes), tipo: fila.tipo_contenido } : null;
}

export async function resumenRetratosAdmin(env, evento) {
  await barrerTrabajosCaducados(env, evento.id);
  const config = await ajustes(env, evento.id);

  // Cuatro consultas para todo el evento: una por jugador se comia la CPU del
  // plan gratuito en cuanto habia unos cuantos.
  const [jugadores, retratos, avance, cuentas, personajes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT p.id, p.nombre, p.alias, p.consiente_foto, p.consiente_whatsapp,
              (SELECT COUNT(*) FROM evt_fotos f WHERE f.participante_id = p.id AND f.es_principal = 1 AND f.estado IN ('pendiente_validacion','valida')) AS fotos,
              pj.nombre AS personaje
         FROM evt_participantes p
         LEFT JOIN evt_participante_personaje pp ON pp.participante_id = p.id
         LEFT JOIN evt_personajes pj ON pj.id = pp.personaje_id
        WHERE p.evento_id = ? AND p.estado != 'excluido'
        ORDER BY p.nombre COLLATE NOCASE ASC`
    ).bind(evento.id),
    // El retrato del personaje de cada jugador: el pintado si lo hay, y si no
    // el ultimo que se pidio.
    env.DB.prepare(
      `SELECT * FROM (
         SELECT pp.participante_id AS pid, ig.id, ig.estado, ig.error, ig.parametros_json, ig.duracion_ms, ig.creada_en,
                t.estado AS trabajo_estado, t.intentos, t.error AS trabajo_error,
                (SELECT o.estado FROM evt_outbox o WHERE o.referencia = 'retrato:' || ig.id ORDER BY o.rowid DESC LIMIT 1) AS publicacion,
                ROW_NUMBER() OVER (PARTITION BY pp.participante_id ORDER BY (ig.estado = 'lista') DESC, ig.rowid DESC) AS n
           FROM evt_participante_personaje pp
           JOIN evt_photocall_caras c ON c.participante_id = pp.participante_id
           JOIN evt_photocall_sesiones s ON s.id = c.sesion_id AND s.evento_id = ? AND s.modo = 'recreate_art' AND s.estado != 'cancelada'
           JOIN evt_imagenes_generadas ig ON ig.sesion_id = s.id
                AND json_extract(ig.parametros_json, '$.personaje_id') = pp.personaje_id
           LEFT JOIN evt_trabajos t ON t.clave_idempotencia = 'retrato:' || ig.id
       ) WHERE n = 1`
    ).bind(evento.id),
    // Lo pedido por adelantado: cuantos personajes lleva pintados cada jugador.
    env.DB.prepare(
      `SELECT c.participante_id AS pid,
              SUM(CASE WHEN ig.estado = 'lista' THEN 1 ELSE 0 END) AS listos,
              COUNT(*) AS total
         FROM evt_photocall_caras c
         JOIN evt_photocall_sesiones s ON s.id = c.sesion_id AND s.evento_id = ? AND s.modo = 'recreate_art' AND s.estado != 'cancelada'
         JOIN evt_imagenes_generadas ig ON ig.sesion_id = s.id
        GROUP BY c.participante_id`
    ).bind(evento.id),
    env.DB.prepare(`SELECT estado, COUNT(*) AS n FROM evt_trabajos WHERE evento_id = ? AND tipo = ? GROUP BY estado`).bind(evento.id, TIPO),
    env.DB.prepare(
      `SELECT COUNT(*) AS n FROM evt_personajes pj JOIN evt_niveles n ON n.id = pj.nivel_id
        WHERE n.evento_id = ? AND pj.habilitado = 1`
    ).bind(evento.id),
  ]);

  const porJugador = new Map((retratos.results || []).map((r) => [r.pid, r]));
  const porAvance = new Map((avance.results || []).map((r) => [r.pid, r]));
  const lista = (jugadores.results || []).map((j) => {
    const actual = porJugador.get(j.id);
    const parametros = actual ? leer(actual.parametros_json, {}) : {};
    const suyo = porAvance.get(j.id);
    return {
      id: j.id,
      nombre: j.nombre,
      alias: j.alias,
      foto: j.consiente_foto === 1 && j.fotos > 0,
      compartir: j.consiente_whatsapp === 1,
      personaje: j.personaje || null,
      // Retratos pedidos por adelantado para este jugador, y cuantos van.
      pregenerados: suyo ? { listos: suyo.listos, total: suyo.total } : { listos: 0, total: 0 },
      retrato: actual
        ? {
            id: actual.id,
            estado: actual.estado,
            trabajo: actual.trabajo_estado,
            intentos: actual.intentos,
            error: actual.error || actual.trabajo_error || null,
            personaje: parametros.personaje || null,
            duracion_ms: actual.duracion_ms,
            generador: parametros.generador || null,
            publicacion: actual.publicacion || null,
            creada_en: actual.creada_en,
          }
        : null,
    };
  });

  return {
    ajustes: { ...opcionesDeRetratos(config), whatsapp_activo: config.whatsapp_activo === true },
    trabajos: Object.fromEntries((cuentas.results || []).map((c) => [c.estado, c.n])),
    personajes: (personajes.results && personajes.results[0] && personajes.results[0].n) || 0,
    jugadores: lista,
  };
}
