import { requireAuth, json } from "../../../../_lib/auth.js";
import { ahora, leerJson, texto, auditar } from "../../../../_lib/evento/db.js";

// POST /api/evento/admin/whatsapp/:id  { accion }
//
//   reenviar        -> vuelve a la cola (fallidos, silenciados o cancelados)
//   cancelar        -> no se enviara
//   marcar_enviado  -> el organizador lo mando a mano (con Copiar o Compartir)
//
// "reenviar" sobre un fallido incierto es una decision consciente del
// organizador: el panel le pide antes que mire el grupo.

export async function onRequestPost({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });
  const accion = texto(cuerpo.accion, 20);

  const mensaje = await env.DB.prepare(`SELECT id, evento_id, estado FROM evt_outbox WHERE id = ?`)
    .bind(params.id)
    .first();
  if (!mensaje) return json({ error: "Mensaje no encontrado" }, { status: 404 });

  if (accion === "reenviar") {
    if (!["fallido", "silenciado", "cancelado"].includes(mensaje.estado)) {
      return json({ error: `No se puede reenviar un mensaje en estado "${mensaje.estado}"` }, { status: 409 });
    }
    await env.DB.prepare(
      `UPDATE evt_outbox SET estado = 'pendiente', intentos = 0, error = NULL, proximo_intento_en = NULL WHERE id = ?`
    )
      .bind(params.id)
      .run();
  } else if (accion === "cancelar") {
    if (!["pendiente", "silenciado", "fallido"].includes(mensaje.estado)) {
      return json({ error: `No se puede cancelar un mensaje en estado "${mensaje.estado}"` }, { status: 409 });
    }
    await env.DB.prepare(`UPDATE evt_outbox SET estado = 'cancelado', proximo_intento_en = NULL WHERE id = ?`)
      .bind(params.id)
      .run();
  } else if (accion === "marcar_enviado") {
    if (mensaje.estado === "enviado") return json({ ok: true, estado: "enviado" });
    if (mensaje.estado === "reclamado") {
      return json({ error: "La extension esta enviando este mensaje ahora mismo" }, { status: 409 });
    }
    await env.DB.prepare(
      `UPDATE evt_outbox SET estado = 'enviado', enviado_en = ?, error = 'Enviado a mano por el organizador', proximo_intento_en = NULL WHERE id = ?`
    )
      .bind(ahora(), params.id)
      .run();
  } else {
    return json({ error: "Accion no valida" }, { status: 400 });
  }

  await auditar(env, {
    eventoId: mensaje.evento_id,
    actor: "admin",
    accion: `whatsapp_${accion}`,
    entidad: "outbox",
    entidadId: params.id,
    detalle: { estado_anterior: mensaje.estado },
  });

  const final = await env.DB.prepare(`SELECT estado FROM evt_outbox WHERE id = ?`).bind(params.id).first();
  return json({ ok: true, estado: final.estado });
}
