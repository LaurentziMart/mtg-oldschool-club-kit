// Concurso de mazo original.
//
// - La mesa de control lo activa y fija una fecha limite (evt_ajustes, clave
//   concurso_mazo: { activo, limite }). Sin ese ajuste el jugador no ve nada.
// - Hasta la fecha limite, cada jugador puede apuntarse desde su pantalla, dar
//   el nombre de su mazo y subir hasta MAX_FOTOS_CONCURSO fotos. Pasada la
//   fecha, el servidor ya no admite cambios.
// - Las fotos son privadas: solo las ve la organizacion, nunca otro jugador, y
//   no pasan a ninguna galeria de la web.
// - Cada organizador vota un mazo (un voto por nombre; votar otro lo cambia).

import { nuevoId, auditar, registrar, ajustes, guardarAjuste, texto } from "./db.js";
import { validarFoto, sha256Hex } from "./imagen.js";
import { comoBytes } from "./fotos.js";

export const MAX_FOTOS_CONCURSO = 4;
export const MAX_NOMBRE_MAZO = 80;
export const MAX_VOTANTE = 40;
const CLAVE = "concurso_mazo";

/** Configuracion del concurso del evento: { activo, limite } o null. */
export async function configConcurso(env, eventoId) {
  const conf = (await ajustes(env, eventoId))[CLAVE];
  if (!conf || typeof conf !== "object") return null;
  const limite = conf.limite && !Number.isNaN(Date.parse(conf.limite)) ? new Date(conf.limite).toISOString() : null;
  return { activo: conf.activo === true, limite };
}

export function plazoAbierto(conf, ahora = Date.now()) {
  return Boolean(conf && conf.activo && (!conf.limite || ahora < Date.parse(conf.limite)));
}

export async function configurarConcurso(env, evento, { activo, limite }) {
  let limiteIso = null;
  if (limite) {
    const ms = Date.parse(limite);
    if (Number.isNaN(ms)) return { ok: false, status: 400, error: "Fecha límite no válida" };
    limiteIso = new Date(ms).toISOString();
  }
  await guardarAjuste(env, evento.id, CLAVE, { activo: activo === true, limite: limiteIso });
  await auditar(env, { eventoId: evento.id, actor: "admin", accion: "concurso_configurado", detalle: { activo: activo === true, limite: limiteIso } });
  return { ok: true, config: await configConcurso(env, evento.id) };
}

/**
 * Lo que ve el jugador: null si no hay concurso en este evento. Sus fotos sin
 * bytes (cada imagen se pide aparte) y nada de los demas.
 */
export async function concursoParaJugador(env, participante) {
  const conf = await configConcurso(env, participante.eventoId);
  if (!conf || !conf.activo) return null;
  const inscripcion = await env.DB.prepare(`SELECT nombre_mazo, inscrito_en FROM evt_concurso_mazo WHERE participante_id = ?`)
    .bind(participante.id)
    .first();
  const { results } = await env.DB.prepare(
    `SELECT id, creada_en FROM evt_concurso_fotos WHERE participante_id = ? ORDER BY creada_en ASC, rowid ASC`
  )
    .bind(participante.id)
    .all();
  return {
    limite: conf.limite,
    abierto: plazoAbierto(conf),
    inscrito: Boolean(inscripcion),
    nombre_mazo: inscripcion ? inscripcion.nombre_mazo : null,
    fotos: results || [],
    maximo: MAX_FOTOS_CONCURSO,
  };
}

// Todas las acciones del jugador exigen concurso activo y plazo abierto.
async function exigirPlazo(env, participante) {
  const conf = await configConcurso(env, participante.eventoId);
  if (!conf || !conf.activo) return { ok: false, status: 409, error: "No hay concurso de mazos en este evento" };
  if (!plazoAbierto(conf)) return { ok: false, status: 409, error: "El plazo del concurso ya ha terminado" };
  return { ok: true };
}

/** Apuntarse o cambiar el nombre del mazo. */
export async function apuntarAlConcurso(env, participante, nombreMazo) {
  const plazo = await exigirPlazo(env, participante);
  if (!plazo.ok) return plazo;
  const nombre = texto(nombreMazo, MAX_NOMBRE_MAZO) || null;
  await env.DB.prepare(
    `INSERT INTO evt_concurso_mazo (participante_id, evento_id, nombre_mazo) VALUES (?, ?, ?)
     ON CONFLICT (participante_id) DO UPDATE SET nombre_mazo = excluded.nombre_mazo`
  )
    .bind(participante.id, participante.eventoId, nombre)
    .run();
  await auditar(env, { eventoId: participante.eventoId, actor: `participante:${participante.id}`, accion: "concurso_apuntado", detalle: { nombre_mazo: nombre } });
  return { ok: true };
}

/** Retirarse: se borran su inscripcion, sus fotos y los votos que tuviera. */
export async function retirarDelConcurso(env, participante) {
  const plazo = await exigirPlazo(env, participante);
  if (!plazo.ok) return plazo;
  const { results } = await env.DB.prepare(`SELECT medio_id FROM evt_concurso_fotos WHERE participante_id = ?`)
    .bind(participante.id)
    .all();
  await env.DB.batch([
    ...(results || []).map((f) => env.DB.prepare(`DELETE FROM evt_medios WHERE id = ?`).bind(f.medio_id)),
    env.DB.prepare(`DELETE FROM evt_concurso_fotos WHERE participante_id = ?`).bind(participante.id),
    env.DB.prepare(`DELETE FROM evt_concurso_votos WHERE participante_id = ?`).bind(participante.id),
    env.DB.prepare(`DELETE FROM evt_concurso_mazo WHERE participante_id = ?`).bind(participante.id),
  ]);
  await auditar(env, { eventoId: participante.eventoId, actor: `participante:${participante.id}`, accion: "concurso_retirado" });
  return { ok: true };
}

export async function guardarFotoConcurso(env, participante, bytes) {
  const plazo = await exigirPlazo(env, participante);
  if (!plazo.ok) return plazo;
  const inscrito = await env.DB.prepare(`SELECT 1 AS si FROM evt_concurso_mazo WHERE participante_id = ?`).bind(participante.id).first();
  if (!inscrito) return { ok: false, status: 409, error: "Apúntate primero al concurso" };

  const validacion = validarFoto(bytes);
  if (!validacion.valida) return { ok: false, status: 400, error: validacion.error };
  // Se guarda la foto ya sin metadatos (ubicacion, modelo del movil...).
  bytes = validacion.bytes;

  const cuenta = await env.DB.prepare(`SELECT COUNT(*) AS n FROM evt_concurso_fotos WHERE participante_id = ?`)
    .bind(participante.id)
    .first();
  if ((cuenta?.n || 0) >= MAX_FOTOS_CONCURSO) {
    return { ok: false, status: 409, error: `Ya tienes ${MAX_FOTOS_CONCURSO} fotos en el concurso. Borra alguna para subir otra.` };
  }

  const medioId = nuevoId();
  const id = nuevoId();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO evt_medios (id, evento_id, tipo_contenido, bytes, tamano, hash_sha256, privado)
       VALUES (?, ?, 'image/jpeg', ?, ?, ?, 1)`
    ).bind(medioId, participante.eventoId, bytes, bytes.length, await sha256Hex(bytes)),
    env.DB.prepare(
      `INSERT INTO evt_concurso_fotos (id, evento_id, participante_id, medio_id, ancho, alto) VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(id, participante.eventoId, participante.id, medioId, validacion.ancho, validacion.alto),
  ]);
  await auditar(env, {
    eventoId: participante.eventoId,
    actor: `participante:${participante.id}`,
    accion: "concurso_foto_subida",
    entidad: "concurso_foto",
    entidadId: id,
    detalle: { ancho: validacion.ancho, alto: validacion.alto, bytes: bytes.length },
  });
  registrar("info", "concurso_foto_subida", { participante: participante.id, bytes: bytes.length });
  return { ok: true, id };
}

export async function borrarFotoConcurso(env, participante, id) {
  const plazo = await exigirPlazo(env, participante);
  if (!plazo.ok) return plazo;
  const fila = await env.DB.prepare(`SELECT medio_id FROM evt_concurso_fotos WHERE id = ? AND participante_id = ?`)
    .bind(id, participante.id)
    .first();
  if (!fila) return { ok: false, status: 404, error: "Foto no encontrada" };
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM evt_concurso_fotos WHERE id = ?`).bind(id),
    env.DB.prepare(`DELETE FROM evt_medios WHERE id = ?`).bind(fila.medio_id),
  ]);
  await auditar(env, { eventoId: participante.eventoId, actor: `participante:${participante.id}`, accion: "concurso_foto_borrada", entidad: "concurso_foto", entidadId: id });
  return { ok: true };
}

/**
 * Bytes de una foto del concurso, filtrando por jugador (su pantalla) o por
 * evento (la mesa de control): nadie ve fotos ajenas por adivinar un id.
 */
export async function bytesFotoConcurso(env, id, { participanteId = null, eventoId = null }) {
  const fila = await env.DB.prepare(
    `SELECT m.bytes, m.tipo_contenido
       FROM evt_concurso_fotos f JOIN evt_medios m ON m.id = f.medio_id
      WHERE f.id = ? AND (? IS NULL OR f.participante_id = ?) AND (? IS NULL OR f.evento_id = ?)`
  )
    .bind(id, participanteId, participanteId, eventoId, eventoId)
    .first();
  if (!fila) return null;
  return { bytes: comoBytes(fila.bytes), tipo: fila.tipo_contenido };
}

/** Galeria de la organizacion: mazos inscritos, sus fotos y los votos. */
export async function resumenConcursoAdmin(env, evento) {
  const config = await configConcurso(env, evento.id);
  const { results: inscritos } = await env.DB.prepare(
    `SELECT c.participante_id, c.nombre_mazo, c.inscrito_en, p.nombre, p.alias
       FROM evt_concurso_mazo c JOIN evt_participantes p ON p.id = c.participante_id
      WHERE c.evento_id = ?
      ORDER BY c.inscrito_en`
  )
    .bind(evento.id)
    .all();
  const { results: fotos } = await env.DB.prepare(
    `SELECT id, participante_id, creada_en FROM evt_concurso_fotos WHERE evento_id = ? ORDER BY creada_en, rowid`
  )
    .bind(evento.id)
    .all();
  const { results: votos } = await env.DB.prepare(
    `SELECT votante, participante_id, votado_en FROM evt_concurso_votos WHERE evento_id = ? ORDER BY votado_en`
  )
    .bind(evento.id)
    .all();

  const mazos = (inscritos || []).map((i) => ({
    participante_id: i.participante_id,
    nombre: i.nombre,
    alias: i.alias,
    nombre_mazo: i.nombre_mazo,
    inscrito_en: i.inscrito_en,
    fotos: (fotos || []).filter((f) => f.participante_id === i.participante_id).map((f) => ({ id: f.id, creada_en: f.creada_en })),
    votos: (votos || []).filter((v) => v.participante_id === i.participante_id).map((v) => v.votante),
  }));
  return {
    evento: { id: evento.id, nombre: evento.nombre, estado: evento.estado },
    config,
    abierto: plazoAbierto(config),
    servidor_ahora: new Date().toISOString(),
    mazos,
    votos: votos || [],
  };
}

export function limpiarVotante(nombre) {
  return texto(nombre, MAX_VOTANTE);
}

export async function votarMazo(env, evento, votante, participanteId) {
  const quien = limpiarVotante(votante);
  if (!quien) return { ok: false, status: 400, error: "Escribe tu nombre para votar" };
  const inscrito = await env.DB.prepare(`SELECT 1 AS si FROM evt_concurso_mazo WHERE participante_id = ? AND evento_id = ?`)
    .bind(participanteId, evento.id)
    .first();
  if (!inscrito) return { ok: false, status: 404, error: "Ese mazo no está en el concurso" };
  await env.DB.prepare(
    `INSERT INTO evt_concurso_votos (evento_id, votante, participante_id) VALUES (?, ?, ?)
     ON CONFLICT (evento_id, votante) DO UPDATE SET participante_id = excluded.participante_id, votado_en = datetime('now')`
  )
    .bind(evento.id, quien, participanteId)
    .run();
  await auditar(env, { eventoId: evento.id, actor: "admin", accion: "concurso_voto", detalle: { votante: quien, participante: participanteId } });
  return { ok: true };
}

export async function quitarVoto(env, evento, votante) {
  const quien = limpiarVotante(votante);
  if (!quien) return { ok: false, status: 400, error: "Falta el nombre" };
  await env.DB.prepare(`DELETE FROM evt_concurso_votos WHERE evento_id = ? AND votante = ?`).bind(evento.id, quien).run();
  await auditar(env, { eventoId: evento.id, actor: "admin", accion: "concurso_voto_quitado", detalle: { votante: quien } });
  return { ok: true };
}
