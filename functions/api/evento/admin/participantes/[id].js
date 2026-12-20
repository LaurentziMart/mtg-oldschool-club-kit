import { requireAuth, json } from "../../../../_lib/auth.js";
import { nuevoId, ahora, leerJson, texto, auditar, registrar, guardarAjuste } from "../../../../_lib/evento/db.js";
import { revocarSesionesDe } from "../../../../_lib/evento/sesion.js";
import { normalizarTelefono, normalizarEmail, sentenciaContacto } from "../../../../_lib/evento/contacto.js";
import { mesasFijasDe, olvidarClasificacionDelEvento } from "../../../../_lib/evento/torneo-db.js";

// GET    /api/evento/admin/participantes/:id
// PATCH  /api/evento/admin/participantes/:id  -> editar datos, retirar, reincorporar
//
// No hay DELETE: retirar a alguien a mitad de torneo no puede borrar su
// historial, porque los desempates de sus rivales dependen de el. Se cambia
// el estado y queda registrado en evt_bajas.

export async function onRequestGet({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const fila = await env.DB.prepare(
    `SELECT id, evento_id, nombre, alias, estado, consiente_foto, consiente_whatsapp,
            excluido_reconocimiento, intentos_fallidos, bloqueado_hasta, creado_en, actualizado_en
       FROM evt_participantes WHERE id = ?`
  )
    .bind(params.id)
    .first();

  if (!fila) return json({ error: "Participante no encontrado" }, { status: 404 });
  return json({ participante: fila });
}

export async function onRequestPatch({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });

  const actual = await env.DB.prepare(`SELECT * FROM evt_participantes WHERE id = ?`).bind(params.id).first();
  if (!actual) return json({ error: "Participante no encontrado" }, { status: 404 });

  const cambios = [];
  const valores = [];
  const detalle = {};

  if (cuerpo.nombre !== undefined) {
    const nombre = texto(cuerpo.nombre, 120);
    if (!nombre) return json({ error: "El nombre no puede quedar vacio" }, { status: 400 });
    if (nombre.toLowerCase() !== String(actual.nombre).toLowerCase()) {
      const repetido = await env.DB.prepare(
        `SELECT id FROM evt_participantes WHERE evento_id = ? AND nombre = ? COLLATE NOCASE AND id != ?`
      )
        .bind(actual.evento_id, nombre, params.id)
        .first();
      if (repetido) return json({ error: `Ya hay otro participante llamado "${nombre}"` }, { status: 409 });
    }
    cambios.push("nombre = ?");
    valores.push(nombre);
    detalle.nombre = nombre;
  }

  if (cuerpo.alias !== undefined) {
    cambios.push("alias = ?");
    valores.push(texto(cuerpo.alias, 80) || null);
    detalle.alias = true;
  }

  for (const clave of ["consiente_foto", "consiente_whatsapp", "excluido_reconocimiento"]) {
    if (cuerpo[clave] !== undefined) {
      cambios.push(`${clave} = ?`);
      valores.push(cuerpo[clave] === true || cuerpo[clave] === 1 ? 1 : 0);
      detalle[clave] = cuerpo[clave] === true || cuerpo[clave] === 1;
    }
  }

  let cambioDeEstado = null;
  if (cuerpo.estado !== undefined) {
    const estado = texto(cuerpo.estado, 20);
    if (!["activo", "retirado", "excluido"].includes(estado)) {
      return json({ error: "Estado no valido" }, { status: 400 });
    }
    if (estado !== actual.estado) {
      cambioDeEstado = estado;
      cambios.push("estado = ?");
      valores.push(estado);
      detalle.estado = estado;
    }
  }

  if (cuerpo.desbloquear === true) {
    cambios.push("intentos_fallidos = 0", "bloqueado_hasta = NULL");
    detalle.desbloqueado = true;
  }

  // Telefono de contacto: vacio lo borra. En la auditoria no se guarda el numero.
  let contacto = null;
  if (cuerpo.telefono !== undefined) {
    const vacio = cuerpo.telefono === null || String(cuerpo.telefono).trim() === "";
    const telefono = vacio ? null : normalizarTelefono(cuerpo.telefono);
    if (!vacio && !telefono) return json({ error: "El telefono no parece valido" }, { status: 400 });
    contacto = { telefono };
    detalle.telefono = telefono ? "guardado" : "borrado";
  }
  // Email: une al jugador con sus otros eventos. Vacio lo borra.
  if (cuerpo.email !== undefined) {
    const email = normalizarEmail(cuerpo.email);
    if (email === undefined) return json({ error: "El email no parece valido" }, { status: 400 });
    contacto = { ...(contacto || {}), email };
    detalle.email = email ? "guardado" : "borrado";
  }
  if (contacto) contacto = sentenciaContacto(env, params.id, contacto);

  // Mesa fija: el jugador juega siempre en esa mesa (el organizador que no se
  // mueve, alguien con problemas de movilidad...). Vacio o 0 la quita.
  let mesasFijas = null;
  if (cuerpo.mesa_fija !== undefined) {
    const vacia = cuerpo.mesa_fija === null || cuerpo.mesa_fija === "" || Number(cuerpo.mesa_fija) === 0;
    const numero = vacia ? null : Number(cuerpo.mesa_fija);
    if (!vacia && !(Number.isInteger(numero) && numero > 0 && numero <= 200)) {
      return json({ error: "La mesa fija tiene que ser un numero de mesa (1, 2, 3...)" }, { status: 400 });
    }
    mesasFijas = await mesasFijasDe(env, actual.evento_id);
    if ((mesasFijas[params.id] || null) === numero) mesasFijas = null;
    else {
      const otro = Object.entries(mesasFijas).find(([id, n]) => n === numero && id !== params.id);
      if (otro) {
        const quien = await env.DB.prepare(`SELECT nombre FROM evt_participantes WHERE id = ?`).bind(otro[0]).first();
        return json({ error: `La mesa ${numero} ya es la mesa fija de ${quien ? quien.nombre : "otro jugador"}` }, { status: 409 });
      }
      if (numero) mesasFijas[params.id] = numero;
      else delete mesasFijas[params.id];
      detalle.mesa_fija = numero;
    }
  }

  if (cambios.length === 0 && !contacto && !mesasFijas) return json({ error: "No hay nada que cambiar" }, { status: 400 });

  if (cambios.length > 0) {
    cambios.push("actualizado_en = ?");
    valores.push(ahora(), params.id);
    await env.DB.prepare(`UPDATE evt_participantes SET ${cambios.join(", ")} WHERE id = ?`)
      .bind(...valores)
      .run();
    // Nombre, alias o estado salen en la clasificacion y el historial guardados.
    await olvidarClasificacionDelEvento(env, actual.evento_id);
  }
  if (contacto) await contacto.run();
  if (mesasFijas) {
    await guardarAjuste(env, actual.evento_id, "mesas_fijas", mesasFijas);
    // El ajuste antiguo de un solo jugador ya va dentro de mesas_fijas.
    await guardarAjuste(env, actual.evento_id, "mesa_fija", null);
  }

  // Una retirada o reincorporacion deja rastro propio: el motor de torneo lo
  // necesita para justificar byes y para poder reconstruir el historial.
  if (cambioDeEstado === "retirado" || cambioDeEstado === "activo") {
    const tipo = cambioDeEstado === "retirado" ? "retirada" : "reincorporacion";
    const ronda = await rondaEnCurso(env, actual.evento_id);
    await env.DB.prepare(
      `INSERT INTO evt_bajas (id, participante_id, tipo, ronda, motivo, creado_por) VALUES (?, ?, ?, ?, ?, 'admin')`
    )
      .bind(nuevoId(), params.id, tipo, ronda, texto(cuerpo.motivo, 300) || null)
      .run();
  }

  // Excluir a alguien cierra sus sesiones abiertas de inmediato.
  if (cambioDeEstado === "excluido") {
    await revocarSesionesDe(env, params.id);
  }

  await auditar(env, {
    eventoId: actual.evento_id,
    actor: "admin",
    accion: "participante_editado",
    entidad: "participante",
    entidadId: params.id,
    detalle,
  });
  registrar("info", "participante_editado", { participante: params.id, estado: cambioDeEstado || actual.estado });

  return json({ ok: true, id: params.id, estado: cambioDeEstado || actual.estado });
}

async function rondaEnCurso(env, eventoId) {
  const fila = await env.DB.prepare(
    `SELECT r.numero FROM evt_rondas r
       JOIN evt_torneos t ON t.id = r.torneo_id
      WHERE t.evento_id = ? AND r.estado IN ('publicada','en_curso','pausada','esperando_resultados')
      ORDER BY r.numero DESC LIMIT 1`
  )
    .bind(eventoId)
    .first();
  return fila ? fila.numero : null;
}
