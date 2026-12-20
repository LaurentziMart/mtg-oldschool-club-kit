// Fotos de los mazos de los jugadores y su paso a la galeria de la web.
//
// - Cada jugador sube desde su pantalla hasta MAX_FOTOS_MAZO fotos de su mazo,
//   con un pie opcional (el nombre del mazo). Se guardan privadas en evt_medios.
// - Mientras estan pendientes, el jugador puede borrarlas y la mesa de control
//   puede ocultarlas (no pasaran a la galeria).
// - Terminado el evento, la mesa de control las pasa a una galeria de la web
//   del club: una por evento, creada la primera vez. La copia a `media` se hace
//   en SQL (INSERT ... SELECT), sin que los bytes pasen por el Worker, y cada
//   foto se publica en una sola transaccion con condicion sobre su estado, asi
//   que pulsar dos veces no la duplica.
// - Las tablas de la web (galleries, photos, media) solo reciben filas nuevas.

import { nuevoId, auditar, registrar, ajustes, guardarAjuste, texto } from "./db.js";
import { validarFoto, sha256Hex } from "./imagen.js";
import { comoBytes } from "./fotos.js";

export const MAX_FOTOS_MAZO = 4;
export const MAX_PIE = 80;
// Fotos por peticion al publicar: acota el trabajo de cada llamada. La mesa de
// control repite hasta que no queda ninguna.
export const LOTE_PUBLICAR = 10;

const ESTADOS_TERMINADOS = ["finalizado", "archivado"];

/** Las fotos de mazo de un jugador, sin los bytes. */
export async function fotosMazoDe(env, participanteId) {
  const { results } = await env.DB.prepare(
    `SELECT id, pie, estado, creada_en FROM evt_fotos_mazo WHERE participante_id = ? ORDER BY creada_en ASC, rowid ASC`
  )
    .bind(participanteId)
    .all();
  return results || [];
}

/**
 * Guarda una foto del mazo del jugador.
 * @param evento el evento del jugador (para no admitir fotos en uno archivado)
 */
export async function guardarFotoMazo(env, participante, evento, bytes, pie) {
  if (!evento || evento.estado === "archivado") {
    return { ok: false, status: 409, error: "Este evento ya está cerrado: no admite fotos nuevas" };
  }
  const validacion = validarFoto(bytes);
  if (!validacion.valida) return { ok: false, status: 400, error: validacion.error };
  // Se guarda la foto ya sin metadatos (ubicacion, modelo del movil...).
  bytes = validacion.bytes;

  const cuenta = await env.DB.prepare(`SELECT COUNT(*) AS n FROM evt_fotos_mazo WHERE participante_id = ?`)
    .bind(participante.id)
    .first();
  if ((cuenta?.n || 0) >= MAX_FOTOS_MAZO) {
    return { ok: false, status: 409, error: `Ya tienes ${MAX_FOTOS_MAZO} fotos de tu mazo. Borra alguna para subir otra.` };
  }

  const medioId = nuevoId();
  const id = nuevoId();
  const pieLimpio = texto(pie, MAX_PIE) || null;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO evt_medios (id, evento_id, tipo_contenido, bytes, tamano, hash_sha256, privado)
       VALUES (?, ?, 'image/jpeg', ?, ?, ?, 1)`
    ).bind(medioId, evento.id, bytes, bytes.length, await sha256Hex(bytes)),
    env.DB.prepare(
      `INSERT INTO evt_fotos_mazo (id, evento_id, participante_id, medio_id, pie, ancho, alto)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, evento.id, participante.id, medioId, pieLimpio, validacion.ancho, validacion.alto),
  ]);

  await auditar(env, {
    eventoId: evento.id,
    actor: `participante:${participante.id}`,
    accion: "foto_mazo_subida",
    entidad: "foto_mazo",
    entidadId: id,
    detalle: { ancho: validacion.ancho, alto: validacion.alto, bytes: bytes.length },
  });
  registrar("info", "foto_mazo_subida", { participante: participante.id, bytes: bytes.length });
  return { ok: true, id };
}

/**
 * Bytes de una foto de mazo. Se filtra por jugador (su pantalla) o por evento
 * (la mesa de control): nadie ve fotos de otro evento por adivinar un id.
 */
export async function bytesFotoMazo(env, id, { participanteId = null, eventoId = null }) {
  const fila = await env.DB.prepare(
    `SELECT m.bytes, m.tipo_contenido
       FROM evt_fotos_mazo f JOIN evt_medios m ON m.id = f.medio_id
      WHERE f.id = ? AND (? IS NULL OR f.participante_id = ?) AND (? IS NULL OR f.evento_id = ?)`
  )
    .bind(id, participanteId, participanteId, eventoId, eventoId)
    .first();
  if (!fila) return null;
  return { bytes: comoBytes(fila.bytes), tipo: fila.tipo_contenido };
}

/** El jugador borra una de sus fotos. Las ya publicadas en la web no. */
export async function borrarFotoMazo(env, participante, id) {
  const fila = await env.DB.prepare(`SELECT id, medio_id, estado FROM evt_fotos_mazo WHERE id = ? AND participante_id = ?`)
    .bind(id, participante.id)
    .first();
  if (!fila) return { ok: false, status: 404, error: "Foto no encontrada" };
  if (fila.estado === "publicada") {
    return { ok: false, status: 409, error: "Esta foto ya está en la galería de la web. Pide a la organización que la quite." };
  }
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM evt_fotos_mazo WHERE id = ? AND estado != 'publicada'`).bind(id),
    env.DB.prepare(`DELETE FROM evt_medios WHERE id = ?`).bind(fila.medio_id),
  ]);
  await auditar(env, {
    eventoId: participante.eventoId,
    actor: `participante:${participante.id}`,
    accion: "foto_mazo_borrada",
    entidad: "foto_mazo",
    entidadId: id,
  });
  return { ok: true };
}

/** La mesa de control oculta o vuelve a mostrar una foto pendiente. */
export async function ocultarFotoMazo(env, evento, id, ocultar) {
  const res = await env.DB.prepare(
    `UPDATE evt_fotos_mazo SET estado = ? WHERE id = ? AND evento_id = ? AND estado = ?`
  )
    .bind(ocultar ? "oculta" : "pendiente", id, evento.id, ocultar ? "pendiente" : "oculta")
    .run();
  if (!(res.meta && res.meta.changes > 0)) {
    return { ok: false, status: 409, error: "Esa foto no se puede cambiar (¿ya está en la galería?)" };
  }
  await auditar(env, { eventoId: evento.id, actor: "admin", accion: ocultar ? "foto_mazo_oculta" : "foto_mazo_mostrada", entidad: "foto_mazo", entidadId: id });
  return { ok: true };
}

/** Lista para la mesa de control: fotos con su jugador, cuentas y galeria. */
export async function resumenMazosAdmin(env, evento) {
  const { results } = await env.DB.prepare(
    `SELECT f.id, f.pie, f.estado, f.creada_en, f.publicada_en, f.photo_id,
            p.id AS participante_id, p.nombre, p.alias
       FROM evt_fotos_mazo f JOIN evt_participantes p ON p.id = f.participante_id
      WHERE f.evento_id = ?
      ORDER BY p.nombre COLLATE NOCASE, f.creada_en`
  )
    .bind(evento.id)
    .all();
  const fotos = results || [];
  const cuentas = { pendiente: 0, oculta: 0, publicada: 0 };
  for (const f of fotos) cuentas[f.estado] = (cuentas[f.estado] || 0) + 1;
  const galeria = await galeriaDelEvento(env, evento);
  return {
    evento: { id: evento.id, nombre: evento.nombre, estado: evento.estado },
    terminado: ESTADOS_TERMINADOS.includes(evento.estado),
    galeria,
    cuentas,
    fotos,
  };
}

// La galeria de la web asociada al evento, si existe todavia (alguien pudo
// borrarla desde el panel de la web).
async function galeriaDelEvento(env, evento) {
  const conf = await ajustes(env, evento.id);
  const id = Number(conf.galeria_mazos) || null;
  if (!id) return null;
  return env.DB.prepare(`SELECT id, title, published FROM galleries WHERE id = ?`).bind(id).first();
}

function pieDeFoto(nombre, alias, pie) {
  const quien = alias || nombre;
  return pie ? `Mazo de ${quien}: ${pie}` : `Mazo de ${quien}`;
}

/**
 * Pasa a la galeria de la web un lote de fotos pendientes. Solo con el evento
 * terminado. Devuelve cuantas ha publicado y cuantas quedan.
 */
export async function publicarMazosEnGaleria(env, evento) {
  if (!ESTADOS_TERMINADOS.includes(evento.estado)) {
    return { ok: false, status: 409, error: "Las fotos de los mazos pasan a la galería cuando el evento haya terminado" };
  }

  const { results } = await env.DB.prepare(
    `SELECT f.id, f.pie, p.nombre, p.alias
       FROM evt_fotos_mazo f JOIN evt_participantes p ON p.id = f.participante_id
      WHERE f.evento_id = ? AND f.estado = 'pendiente'
      ORDER BY p.nombre COLLATE NOCASE, f.creada_en
      LIMIT ?`
  )
    .bind(evento.id, LOTE_PUBLICAR)
    .all();
  const lote = results || [];

  let galeria = await galeriaDelEvento(env, evento);
  if (lote.length === 0) return { ok: true, publicadas: 0, restantes: 0, galeria };

  if (!galeria) {
    const titulo = `Mazos · ${evento.nombre}`;
    const creada = await env.DB.prepare(`INSERT INTO galleries (title, description, published, sort_order) VALUES (?, ?, 1, 0)`)
      .bind(titulo, `Los mazos que se jugaron en ${evento.nombre}.`)
      .run();
    galeria = { id: creada.meta.last_row_id, title: titulo, published: 1 };
    await guardarAjuste(env, evento.id, "galeria_mazos", galeria.id);
    registrar("info", "galeria_mazos_creada", { evento: evento.id, galeria: galeria.id });
  }

  const ultimo = await env.DB.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS n FROM photos WHERE gallery_id = ?`)
    .bind(galeria.id)
    .first();
  let orden = ultimo?.n || 0;

  // Cada foto en su propia transaccion: si una falla, las demas siguen. Las
  // tres sentencias exigen que la foto siga pendiente, asi que dos pulsaciones
  // seguidas no la publican dos veces.
  let publicadas = 0;
  for (const f of lote) {
    const mediaId = nuevoId();
    const url = `/media-db/${mediaId}`;
    orden++;
    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO media (id, content_type, data)
           SELECT ?, m.tipo_contenido, m.bytes
             FROM evt_fotos_mazo f JOIN evt_medios m ON m.id = f.medio_id
            WHERE f.id = ? AND f.estado = 'pendiente'`
        ).bind(mediaId, f.id),
        env.DB.prepare(
          `INSERT INTO photos (gallery_id, url, caption, sort_order)
           SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM evt_fotos_mazo WHERE id = ? AND estado = 'pendiente')`
        ).bind(galeria.id, url, pieDeFoto(f.nombre, f.alias, f.pie), orden, f.id),
        env.DB.prepare(
          `UPDATE evt_fotos_mazo
              SET estado = 'publicada', publicada_en = datetime('now'),
                  photo_id = (SELECT id FROM photos WHERE url = ?)
            WHERE id = ? AND estado = 'pendiente'`
        ).bind(url, f.id),
      ]);
      publicadas++;
    } catch (e) {
      registrar("error", "foto_mazo_no_publicada", { foto: f.id, error: String(e && e.message) });
    }
  }

  const quedan = await env.DB.prepare(`SELECT COUNT(*) AS n FROM evt_fotos_mazo WHERE evento_id = ? AND estado = 'pendiente'`)
    .bind(evento.id)
    .first();

  await auditar(env, {
    eventoId: evento.id,
    actor: "admin",
    accion: "fotos_mazo_publicadas",
    entidad: "galeria",
    entidadId: String(galeria.id),
    detalle: { publicadas, restantes: quedan?.n || 0 },
  });
  return { ok: true, publicadas, restantes: quedan?.n || 0, fallidas: lote.length - publicadas, galeria };
}
