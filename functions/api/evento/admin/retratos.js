import { requireAuth, json } from "../../../_lib/auth.js";
import { leerJson, texto, guardarAjuste, eventoDeTrabajo, idDePeticion, auditar } from "../../../_lib/evento/db.js";
import { generadorVinculado } from "../../../_lib/retratos/generador.js";
import { resumenRetratosAdmin, solicitarRetrato, publicarRetrato, pregenerarRetratos, LOTE_PREGENERAR } from "../../../_lib/retratos/retratos-db.js";

// GET  /api/evento/admin/retratos -> generador, ajustes y retrato de cada jugador
// POST /api/evento/admin/retratos
//   { accion: "ajustes", activos?, revision?, whatsapp? }
//   { accion: "regenerar", participante_id }   -> pinta otro retrato
//   { accion: "publicar", imagen_id }          -> lo manda (otra vez) al grupo
//   { accion: "pregenerar" }                   -> un lote de retratos por adelantado
//   { accion: "pedir_pendientes" }             -> pide el de quien tenga foto y personaje y aun no tenga retrato

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ evento: null });

  const integracion = await env.DB.prepare(
    `SELECT estado, detalle, visto_en FROM evt_integraciones WHERE evento_id = ? AND nombre = 'comfyui'`
  )
    .bind(evento.id)
    .first();
  let detalle = null;
  try {
    detalle = integracion && integracion.detalle ? JSON.parse(integracion.detalle) : null;
  } catch {
    detalle = null;
  }
  const vistoHace = integracion && integracion.visto_en
    ? Math.round((Date.now() - Date.parse(integracion.visto_en.replace(" ", "T") + "Z")) / 1000)
    : null;
  // El generador late cada 20-30 s; sin noticias en dos minutos se da por apagado.
  const conectado = vistoHace !== null && vistoHace < 120;

  return json({
    evento: { id: evento.id, nombre: evento.nombre, estado: evento.estado },
    generador: {
      vinculado: await generadorVinculado(env, evento.id),
      conectado,
      visto_hace_segundos: vistoHace,
      comfyui: conectado && detalle ? detalle.comfyui : null,
      version: detalle ? detalle.version : null,
      faltan: detalle && Array.isArray(detalle.faltan) ? detalle.faltan : [],
      detalle: detalle ? detalle.detalle : null,
    },
    ...(await resumenRetratosAdmin(env, evento)),
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function onRequestPost({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });
  const evento = await eventoDeTrabajo(env, idDePeticion(request, cuerpo));
  if (!evento) return json({ error: "No hay evento" }, { status: 409 });
  const accion = texto(cuerpo.accion, 30);

  if (accion === "ajustes") {
    const cambios = {};
    for (const [clave, ajuste] of [["activos", "retratos_activos"], ["revision", "retratos_revision"], ["whatsapp", "whatsapp_retratos"]]) {
      if (typeof cuerpo[clave] !== "boolean") continue;
      await guardarAjuste(env, evento.id, ajuste, cuerpo[clave]);
      cambios[clave] = cuerpo[clave];
    }
    if (Object.keys(cambios).length === 0) return json({ error: "No hay nada que cambiar" }, { status: 400 });
    await auditar(env, { eventoId: evento.id, actor: "admin", accion: "retratos_ajustes", detalle: cambios });
    return json({ ok: true, cambios });
  }

  if (accion === "regenerar") {
    const r = await solicitarRetrato(env, evento, texto(cuerpo.participante_id, 60), { actor: "admin", forzar: true });
    if (!r.pedido) return json({ error: motivoLegible(r.motivo), codigo: r.motivo }, { status: 409 });
    return json({ ok: true, ...r }, { status: 201 });
  }

  if (accion === "publicar") {
    const r = await publicarRetrato(env, evento, texto(cuerpo.imagen_id, 200), { actor: "admin" });
    if (!r.encolado) return json({ error: motivoLegible(r.motivo), codigo: r.motivo }, { status: 409 });
    return json({ ok: true, silenciado: r.silenciado }, { status: 201 });
  }

  // Pide por adelantado el retrato de cada personaje para quien ya tiene foto:
  // al terminar el quiz, el suyo ya esta pintado. Va por lotes; la mesa de
  // control repite mientras queden.
  if (accion === "pregenerar") {
    const r = await pregenerarRetratos(env, evento);
    if (r.pedidos > 0) {
      await auditar(env, { eventoId: evento.id, actor: "admin", accion: "retratos_pregenerados", detalle: { pedidos: r.pedidos } });
    }
    return json({ ok: true, ...r });
  }

  // Repintar los que ya estan hechos: cuando cambia el prompt o los pasos del
  // modelo y los retratos de antes han salido mal. Va por lotes como pregenerar.
  if (accion === "repintar_todo") {
    // Con lote = 1 se repinta uno solo: sirve para mirar como queda antes de
    // lanzar los cientos que puede haber.
    const pedido = Number(cuerpo.lote);
    const lote = Number.isFinite(pedido) && pedido >= 1 && pedido <= LOTE_PREGENERAR ? Math.floor(pedido) : undefined;
    const r = await pregenerarRetratos(env, evento, { rehacer: true, ...(lote ? { lote } : {}) });
    if (r.pedidos > 0) {
      await auditar(env, { eventoId: evento.id, actor: "admin", accion: "retratos_repintados", detalle: { pedidos: r.pedidos } });
    }
    return json({ ok: true, ...r });
  }

  if (accion === "pedir_pendientes") {
    const { results } = await env.DB.prepare(
      `SELECT p.id FROM evt_participantes p
         JOIN evt_participante_personaje pp ON pp.participante_id = p.id
        WHERE p.evento_id = ? AND p.estado != 'excluido' AND p.consiente_foto = 1`
    )
      .bind(evento.id)
      .all();
    let pedidos = 0;
    for (const fila of results || []) {
      const r = await solicitarRetrato(env, evento, fila.id, { actor: "admin" });
      if (r.pedido) pedidos++;
    }
    return json({ ok: true, pedidos });
  }

  return json({ error: "Accion no valida" }, { status: 400 });
}

function motivoLegible(motivo) {
  return (
    {
      sin_foto: "Este jugador no tiene foto con consentimiento.",
      sin_personaje: "Este jugador aún no ha terminado el quiz.",
      participante_ajeno: "Ese jugador no es de este evento.",
      excluido: "Ese jugador está excluido.",
      no_encontrado: "No se encuentra ese retrato.",
      no_esta_listo: "Ese retrato todavía no está pintado.",
      sin_permiso_del_jugador: "El jugador no ha aceptado que su retrato salga en el grupo.",
      whatsapp_desactivado: "WhatsApp está desactivado. Actívalo en la pestaña WhatsApp.",
      ya_encolado: "Ese retrato ya está en la cola de WhatsApp.",
    }[motivo] || "No se pudo hacer."
  );
}
