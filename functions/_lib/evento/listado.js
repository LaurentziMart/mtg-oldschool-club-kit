// Listado de participantes para compartir con los jugadores.
//
// La mesa de control genera un enlace /evento/lista/#c=<codigo> que puede
// mandar al grupo. Con el se ve la lista de inscritos (nombre o alias) y si a
// cada uno le falta el telefono, y cada jugador puede dejar el suyo para que la
// organizacion le mande por WhatsApp su enlace personal.
//
// Seguridad:
// - Sin el codigo no se ve nada, y la mesa de control puede dejar de
//   compartirlo o cambiarlo (el enlace anterior deja de valer).
// - Nunca se ensena un telefono, ni el email, ni nada mas que el nombre.
// - Cada jugador puede poner o cambiar su telefono, siempre con prefijo de
//   pais. Como cualquiera con el enlace podria cambiar el de otro, la mesa de
//   control marca los numeros puestos desde aqui ("lo puso el jugador") para
//   comprobarlos antes de mandar a ese numero el enlace personal.
// - Como mucho LIMITE_POR_IP telefonos por hora desde la misma conexion.

import { auditar, registrar, ajustes, guardarAjuste, texto, hashIp } from "./db.js";
import { generarToken } from "./token.js";
import { telefonoConPrefijo, AVISO_PREFIJO } from "./contacto.js";

const CLAVE = "listado_publico";
export const LIMITE_POR_IP = 15;
const ESTADOS_VISIBLES = ["preparacion", "inscripcion", "en_curso", "top_cut", "finalizado"];

export function formatoCodigo(codigo) {
  return typeof codigo === "string" && /^[A-Za-z0-9_-]{22}$/.test(codigo);
}

/** Estado del listado de un evento para la mesa de control. */
export async function configListado(env, eventoId) {
  const conf = (await ajustes(env, eventoId))[CLAVE];
  if (!conf || typeof conf !== "object" || !formatoCodigo(conf.codigo)) return { activo: false, codigo: null };
  return { activo: conf.activo === true, codigo: conf.codigo };
}

/** Compartir (reutiliza el codigo si ya habia uno), cambiar el enlace o dejar de compartir. */
export async function cambiarListado(env, evento, accion) {
  const actual = await configListado(env, evento.id);
  let nuevo;
  if (accion === "compartir") nuevo = { activo: true, codigo: actual.codigo || generarToken(16) };
  else if (accion === "nuevo_enlace") nuevo = { activo: true, codigo: generarToken(16) };
  else if (accion === "dejar") nuevo = { activo: false, codigo: actual.codigo };
  else return { ok: false, status: 400, error: "Accion desconocida" };
  await guardarAjuste(env, evento.id, CLAVE, nuevo);
  await auditar(env, { eventoId: evento.id, actor: "admin", accion: `listado_${accion}` });
  return { ok: true, ...nuevo };
}

// El evento cuyo listado se comparte con ese codigo, o null.
async function eventoDelCodigo(env, codigo) {
  if (!formatoCodigo(codigo)) return null;
  const { results } = await env.DB.prepare(`SELECT evento_id, valor FROM evt_ajustes WHERE clave = ?`).bind(CLAVE).all();
  for (const fila of results || []) {
    let conf = null;
    try {
      conf = JSON.parse(fila.valor);
    } catch {
      continue;
    }
    if (conf && conf.activo === true && conf.codigo === codigo) {
      const evento = await env.DB.prepare(`SELECT id, nombre, fecha, direccion, estado FROM evt_eventos WHERE id = ?`).bind(fila.evento_id).first();
      return evento && ESTADOS_VISIBLES.includes(evento.estado) ? evento : null;
    }
  }
  return null;
}

/** Lo que ve cualquiera con el enlace: nombres y si falta el telefono. */
export async function listadoPublico(env, codigo) {
  const evento = await eventoDelCodigo(env, codigo);
  if (!evento) return null;
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.nombre, p.alias, (c.telefono IS NOT NULL AND c.telefono != '') AS tiene_telefono
       FROM evt_participantes p
       LEFT JOIN evt_participantes_contacto c ON c.participante_id = p.id
      WHERE p.evento_id = ? AND p.estado != 'excluido'
      ORDER BY COALESCE(NULLIF(p.alias, ''), p.nombre) COLLATE NOCASE`
  )
    .bind(evento.id)
    .all();
  return {
    evento: { nombre: evento.nombre, fecha: evento.fecha, direccion: evento.direccion },
    participantes: (results || []).map((p) => ({
      id: p.id,
      nombre: p.alias ? `${p.alias} (${p.nombre})` : p.nombre,
      tiene_telefono: Number(p.tiene_telefono) === 1,
    })),
  };
}

/** Un jugador deja o cambia su telefono desde el listado. */
export async function telefonoDesdeListado(env, request, { codigo, participanteId, telefono }) {
  const evento = await eventoDelCodigo(env, codigo);
  if (!evento) return { ok: false, status: 404, error: "Este listado ya no está disponible" };

  const numero = telefonoConPrefijo(telefono);
  if (!numero) return { ok: false, status: 400, error: AVISO_PREFIJO };

  const ipHash = await hashIp(request, env);
  const recientes = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM evt_auditoria
      WHERE accion = 'telefono_desde_listado' AND ip_hash = ? AND creado_en > datetime('now', '-1 hour')`
  )
    .bind(ipHash)
    .first();
  if ((recientes?.n || 0) >= LIMITE_POR_IP) {
    return { ok: false, status: 429, error: "Demasiados teléfonos desde esta conexión. Prueba más tarde o habla con la organización." };
  }

  const participante = await env.DB.prepare(
    `SELECT p.id, c.telefono FROM evt_participantes p
       LEFT JOIN evt_participantes_contacto c ON c.participante_id = p.id
      WHERE p.id = ? AND p.evento_id = ? AND p.estado != 'excluido'`
  )
    .bind(texto(participanteId, 64), evento.id)
    .first();
  if (!participante) return { ok: false, status: 404, error: "Ese jugador no está en el listado" };
  if (participante.telefono === numero) return { ok: true };

  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO evt_participantes_contacto (participante_id, actualizado_en) VALUES (?, datetime('now'))`
    ).bind(participante.id),
    env.DB.prepare(`UPDATE evt_participantes_contacto SET telefono = ?, actualizado_en = datetime('now') WHERE participante_id = ?`).bind(
      numero,
      participante.id
    ),
  ]);

  await auditar(env, {
    eventoId: evento.id,
    actor: "anonimo",
    accion: "telefono_desde_listado",
    entidad: "participante",
    entidadId: participante.id,
    // Con el numero: la mesa de control lo marca como puesto por el jugador
    // mientras siga siendo ese.
    detalle: { telefono: numero, cambio: Boolean(participante.telefono) },
    ipHash,
  });
  registrar("info", "telefono_desde_listado", { evento: evento.id, participante: participante.id });
  return { ok: true };
}
