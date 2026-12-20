import { requireAuth, json } from "../../../../_lib/auth.js";
import { ahora, leerJson, texto, ajustes, guardarAjuste, auditar, registrar } from "../../../../_lib/evento/db.js";
import { finalizarTorneo } from "../../../../_lib/evento/cuadro-db.js";

// GET   /api/evento/admin/eventos/:id
// PATCH /api/evento/admin/eventos/:id  -> configuracion y estado del evento
//
// Transiciones de estado permitidas. Se validan en servidor para que no se
// pueda, por ejemplo, abrir el acceso de jugadores a un evento ya archivado.
// "archivado" es alcanzable desde cualquier estado: un evento puede
// abandonarse a medias (se suspende la quedada, se empieza de cero) y hay que
// poder guardarlo sin perder su historial. Es el unico estado terminal.
const TRANSICIONES = {
  preparacion: ["inscripcion", "archivado"],
  inscripcion: ["en_curso", "preparacion", "archivado"],
  en_curso: ["top_cut", "finalizado", "inscripcion", "archivado"],
  top_cut: ["finalizado", "en_curso", "archivado"],
  finalizado: ["archivado", "top_cut"],
  archivado: [],
};

export async function onRequestGet({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const evento = await env.DB.prepare(`SELECT * FROM evt_eventos WHERE id = ?`).bind(params.id).first();
  if (!evento) return json({ error: "Evento no encontrado" }, { status: 404 });

  const torneo = await env.DB.prepare(`SELECT * FROM evt_torneos WHERE evento_id = ?`).bind(params.id).first();
  const config = await ajustes(env, params.id);

  // La semilla no se expone: es material de auditoria del emparejamiento.
  const { semilla, ...publico } = evento;
  return json({ evento: publico, torneo, ajustes: config, transiciones: TRANSICIONES[evento.estado] || [] });
}

export async function onRequestPatch({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });

  const evento = await env.DB.prepare(`SELECT * FROM evt_eventos WHERE id = ?`).bind(params.id).first();
  if (!evento) return json({ error: "Evento no encontrado" }, { status: 404 });

  const cambios = [];
  const valores = [];
  const detalle = {};

  for (const [clave, maximo] of [
    ["nombre", 160],
    ["fecha", 40],
    ["direccion", 300],
    ["zona_horaria", 60],
    ["formato", 80],
  ]) {
    if (cuerpo[clave] !== undefined) {
      const valor = texto(cuerpo[clave], maximo) || null;
      if (clave === "nombre" && !valor) return json({ error: "El nombre no puede quedar vacio" }, { status: 400 });
      cambios.push(`${clave} = ?`);
      valores.push(valor);
      detalle[clave] = valor;
    }
  }

  // Enlace con un evento de la web (para tener a mano a quien se apunto alli).
  // null lo quita. El evento de la web no se modifica.
  if (cuerpo.evento_web_id !== undefined) {
    const webId = cuerpo.evento_web_id === null || cuerpo.evento_web_id === "" ? null : Number(cuerpo.evento_web_id);
    if (webId !== null) {
      if (!Number.isInteger(webId) || webId <= 0) return json({ error: "Evento de la web no valido" }, { status: 400 });
      const existe = await env.DB.prepare(`SELECT id FROM events WHERE id = ?`).bind(webId).first();
      if (!existe) return json({ error: "El evento de la web indicado no existe" }, { status: 400 });
    }
    cambios.push("evento_web_id = ?");
    valores.push(webId);
    detalle.evento_web_id = webId;
  }

  if (cuerpo.estado !== undefined && cuerpo.estado !== evento.estado) {
    const destino = texto(cuerpo.estado, 20);
    const permitidas = TRANSICIONES[evento.estado] || [];
    if (!permitidas.includes(destino)) {
      return json(
        {
          error: `No se puede pasar de "${evento.estado}" a "${destino}".`,
          transiciones_permitidas: permitidas,
        },
        { status: 409 }
      );
    }

    // Abrir el acceso exige que haya alguien a quien dar acceso.
    if (destino === "inscripcion") {
      const n = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM evt_participantes WHERE evento_id = ? AND estado != 'excluido'`
      )
        .bind(params.id)
        .first();
      if ((n?.n || 0) === 0) {
        return json({ error: "Registra al menos un participante antes de abrir el acceso" }, { status: 409 });
      }
    }

    // Solo puede haber un evento admitiendo acceso a la vez.
    if (["inscripcion", "en_curso", "top_cut"].includes(destino)) {
      const otro = await env.DB.prepare(
        `SELECT id, nombre FROM evt_eventos
          WHERE id != ? AND estado IN ('inscripcion','en_curso','top_cut') LIMIT 1`
      )
        .bind(params.id)
        .first();
      if (otro) {
        return json(
          { error: `El evento "${otro.nombre}" ya esta activo. Cierralo antes de activar este.` },
          { status: 409 }
        );
      }
    }

    cambios.push("estado = ?");
    valores.push(destino);
    detalle.estado = destino;
  }

  if (cambios.length > 0) {
    cambios.push("actualizado_en = ?");
    valores.push(ahora(), params.id);
    await env.DB.prepare(`UPDATE evt_eventos SET ${cambios.join(", ")} WHERE id = ?`)
      .bind(...valores)
      .run();
  }

  // Configuracion del torneo.
  const camposTorneo = [];
  const valoresTorneo = [];
  for (const [clave, minimo, maximo] of [
    ["rondas_suizas", 1, 12],
    ["minutos_ronda", 5, 240],
    ["plazas_corte", 0, 32],
  ]) {
    if (cuerpo[clave] !== undefined) {
      const n = Number(cuerpo[clave]);
      if (!Number.isFinite(n) || n < minimo || n > maximo) {
        return json({ error: `${clave} debe estar entre ${minimo} y ${maximo}` }, { status: 400 });
      }
      camposTorneo.push(`${clave} = ?`);
      valoresTorneo.push(Math.round(n));
      detalle[clave] = Math.round(n);
    }
  }
  if (cuerpo.clasificacion_visible !== undefined) {
    camposTorneo.push("clasificacion_visible = ?");
    valoresTorneo.push(cuerpo.clasificacion_visible === true || cuerpo.clasificacion_visible === 1 ? 1 : 0);
    detalle.clasificacion_visible = cuerpo.clasificacion_visible === true;
  }
  if (camposTorneo.length > 0) {
    valoresTorneo.push(params.id);
    await env.DB.prepare(`UPDATE evt_torneos SET ${camposTorneo.join(", ")} WHERE evento_id = ?`)
      .bind(...valoresTorneo)
      .run();
  }

  // Ajustes libres (max_jugadores, whatsapp_activo, photocall_activo...).
  if (cuerpo.ajustes && typeof cuerpo.ajustes === "object") {
    for (const [clave, valor] of Object.entries(cuerpo.ajustes)) {
      if (!/^[a-z0-9_]{1,40}$/.test(clave)) continue;
      await guardarAjuste(env, params.id, clave, valor);
      detalle[`ajuste.${clave}`] = valor;
    }
  }

  if (Object.keys(detalle).length === 0) {
    return json({ error: "No hay nada que cambiar" }, { status: 400 });
  }

  await auditar(env, {
    eventoId: params.id,
    actor: "admin",
    accion: "evento_editado",
    entidad: "evento",
    entidadId: params.id,
    detalle,
  });
  registrar("info", "evento_editado", { evento: params.id, estado: detalle.estado || evento.estado });

  // "Finalizar evento" a mano: se cierra lo que siga abierto y se publica la
  // clasificacion final, igual que cuando el torneo termina solo.
  let whatsapp = null;
  if (detalle.estado === "finalizado") {
    try {
      const torneo = await env.DB.prepare(`SELECT * FROM evt_torneos WHERE evento_id = ?`).bind(params.id).first();
      if (torneo) {
        const fin = await finalizarTorneo(env, { ...evento, estado: "finalizado" }, torneo, { actor: "admin", cambiarEstado: false });
        whatsapp = fin.whatsapp === true;
      }
    } catch (e) {
      registrar("error", "finalizar_torneo_fallido", { evento: params.id, error: String(e && e.message) });
    }
  }

  return json({ ok: true, id: params.id, estado: detalle.estado || evento.estado, clasificacion_publicada: whatsapp });
}
