import { requireAuth, json } from "../../../_lib/auth.js";
import { nuevoId, leerJson, texto, ajustes, guardarAjuste, eventoDeTrabajo, idDePeticion, auditar } from "../../../_lib/evento/db.js";
import { agenteVinculado } from "../../../_lib/evento/agente.js";
import { encolar } from "../../../_lib/evento/outbox-db.js";
import {
  claveAviso,
  mensajeAvisoTiempo,
  mensajeClasificacionFinal,
  claveClasificacionFinal,
  PLANTILLAS_POR_DEFECTO,
  plantillasDe,
} from "../../../_lib/evento/outbox.js";
import { torneoDe, estadoDelReloj, extensionesDe, mesasPendientes } from "../../../_lib/evento/torneo-db.js";
import { opcionesDeAvisos } from "../../../_lib/evento/avisos-tiempo.js";
import { clasificacionFinalDelEvento } from "../../../_lib/evento/cuadro-db.js";
import { PAQUETE_EXTENSION } from "../../../_lib/evento/extension-paquete.js";

// GET  /api/evento/admin/whatsapp  -> estado de la extension, ajustes y cola
// POST /api/evento/admin/whatsapp  -> { accion: "ajustes" | "aviso" | "aviso_tiempo" | "clasificacion_final", ... }

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ evento: null });

  const config = await ajustes(env, evento.id);
  const integracion = await env.DB.prepare(
    `SELECT estado, detalle, visto_en FROM evt_integraciones WHERE evento_id = ? AND nombre = 'whatsapp'`
  )
    .bind(evento.id)
    .first();

  let detalle = null;
  try {
    detalle = integracion && integracion.detalle ? JSON.parse(integracion.detalle) : null;
  } catch {
    detalle = null;
  }

  // Si la extension lleva un rato sin dar senales, se considera desconectada
  // aunque el ultimo latido dijera que estaba lista.
  const vistoHaceSegundos = integracion && integracion.visto_en
    ? Math.round((Date.now() - Date.parse(integracion.visto_en.replace(" ", "T") + "Z")) / 1000)
    : null;
  const conectada = vistoHaceSegundos !== null && vistoHaceSegundos < 150;

  const { results: mensajes } = await env.DB.prepare(
    `SELECT id, estado, texto, error, intentos, creado_en, enviado_en, referencia,
            CASE WHEN medio_id IS NULL THEN 0 ELSE 1 END AS con_imagen
       FROM evt_outbox WHERE evento_id = ?
      ORDER BY rowid DESC LIMIT 60`
  )
    .bind(evento.id)
    .all();

  const { results: cuentas } = await env.DB.prepare(
    `SELECT estado, COUNT(*) AS n FROM evt_outbox WHERE evento_id = ? GROUP BY estado`
  )
    .bind(evento.id)
    .all();

  return json({
    evento: { id: evento.id, nombre: evento.nombre, estado: evento.estado },
    extension: {
      vinculada: await agenteVinculado(env, evento.id),
      conectada,
      estado: conectada && integracion ? integracion.estado : "desconocido",
      visto_hace_segundos: vistoHaceSegundos,
      whatsapp: detalle ? detalle.whatsapp : null,
      grupo: detalle ? detalle.grupo : null,
      modo: detalle ? detalle.modo : null,
      version: detalle ? detalle.version : null,
      detalle: detalle ? detalle.detalle : null,
    },
    // La extension para instalar en otro portatil (o actualizar esta).
    descarga: {
      version: PAQUETE_EXTENSION.version,
      nombre: PAQUETE_EXTENSION.nombre,
      bytes: PAQUETE_EXTENSION.bytes,
      carpeta: PAQUETE_EXTENSION.carpeta,
      url: "/api/evento/admin/extension",
    },
    ajustes: {
      activo: config.whatsapp_activo === true,
      silencioso: config.whatsapp_silencioso === true,
      sabor: config.whatsapp_sabor !== false,
      pausa_segundos: Number(config.whatsapp_pausa_segundos) || 5,
      max_por_hora: Number(config.whatsapp_max_por_hora) || 60,
      avisar_emparejamientos: config.whatsapp_emparejamientos !== false,
      avisar_inicio_ronda: config.whatsapp_inicio_ronda !== false,
      avisar_clasificacion_final: config.whatsapp_clasificacion_final !== false,
      avisar_quiz: config.whatsapp_quiz !== false,
      avisar_retratos: config.whatsapp_retratos !== false,
      avisos_tiempo: opcionesDeAvisos(config),
      plantillas: plantillasDe(config),
      plantillas_por_defecto: PLANTILLAS_POR_DEFECTO,
    },
    cuentas: Object.fromEntries((cuentas || []).map((c) => [c.estado, c.n])),
    mensajes: mensajes || [],
  });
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

  const accion = texto(cuerpo.accion, 20);

  if (accion === "ajustes") {
    const cambios = {};
    for (const clave of ["activo", "silencioso", "sabor", "emparejamientos", "inicio_ronda", "tiempo", "tiempo_fin", "clasificacion_final", "quiz", "retratos"]) {
      if (typeof cuerpo[clave] === "boolean") {
        await guardarAjuste(env, evento.id, `whatsapp_${clave}`, cuerpo[clave]);
        cambios[clave] = cuerpo[clave];
      }
    }
    // Avisos automaticos de tiempo: cada cuantos minutos, y en cuantos minutos
    // finales se avisa minuto a minuto. 0 desactiva cada parte.
    for (const [clave, maximo] of [["tiempo_cada_minutos", 60], ["tiempo_ultimos_minutos", 15]]) {
      if (cuerpo[clave] === undefined) continue;
      const minutos = Math.round(Number(cuerpo[clave]));
      if (!Number.isFinite(minutos) || minutos < 0 || minutos > maximo) {
        return json({ error: `Los minutos de los avisos de tiempo deben estar entre 0 y ${maximo}` }, { status: 400 });
      }
      await guardarAjuste(env, evento.id, `whatsapp_${clave}`, minutos);
      cambios[clave] = minutos;
    }
    if (cuerpo.pausa_segundos !== undefined) {
      const pausa = Math.round(Number(cuerpo.pausa_segundos));
      if (!Number.isFinite(pausa) || pausa < 3 || pausa > 600) {
        return json({ error: "La pausa entre mensajes debe estar entre 3 y 600 segundos" }, { status: 400 });
      }
      await guardarAjuste(env, evento.id, "whatsapp_pausa_segundos", pausa);
      cambios.pausa_segundos = pausa;
    }
    if (cuerpo.max_por_hora !== undefined) {
      const maximo = Math.round(Number(cuerpo.max_por_hora));
      if (!Number.isFinite(maximo) || maximo < 1 || maximo > 120) {
        return json({ error: "El maximo por hora debe estar entre 1 y 120" }, { status: 400 });
      }
      await guardarAjuste(env, evento.id, "whatsapp_max_por_hora", maximo);
      cambios.max_por_hora = maximo;
    }
    if (cuerpo.plantillas && typeof cuerpo.plantillas === "object") {
      const actuales = plantillasDe(await ajustes(env, evento.id));
      const nuevas = { ...actuales };
      for (const [clave, valor] of Object.entries(cuerpo.plantillas)) {
        if (!(clave in PLANTILLAS_POR_DEFECTO)) continue;
        nuevas[clave] = texto(valor, 1000) || PLANTILLAS_POR_DEFECTO[clave];
      }
      await guardarAjuste(env, evento.id, "whatsapp_plantillas", nuevas);
      cambios.plantillas = Object.keys(cuerpo.plantillas);
    }

    await auditar(env, { eventoId: evento.id, actor: "admin", accion: "whatsapp_ajustes", detalle: cambios });
    return json({ ok: true, cambios });
  }

  if (accion === "aviso") {
    const mensaje = texto(cuerpo.texto, 2000);
    if (!mensaje) return json({ error: "Escribe el aviso" }, { status: 400 });
    const r = await encolar(env, evento.id, { clave: claveAviso(nuevoId()), texto: mensaje, referencia: "aviso" });
    if (!r.encolado) return json({ error: "WhatsApp esta desactivado. Activalo antes de enviar avisos." }, { status: 409 });
    await auditar(env, { eventoId: evento.id, actor: "admin", accion: "whatsapp_aviso", detalle: { longitud: mensaje.length } });
    return json({ ok: true, silenciado: r.silenciado }, { status: 201 });
  }

  if (accion === "aviso_tiempo") {
    const torneo = await torneoDe(env, evento.id);
    const ronda = torneo
      ? await env.DB.prepare(
          `SELECT * FROM evt_rondas WHERE torneo_id = ? AND estado IN ('en_curso','pausada','esperando_resultados')
            ORDER BY numero DESC LIMIT 1`
        )
          .bind(torneo.id)
          .first()
      : null;
    if (!ronda) return json({ error: "No hay ninguna ronda en juego" }, { status: 409 });

    const reloj = estadoDelReloj(ronda, await extensionesDe(env, ronda.id));
    const minutos = Math.max(0, Math.ceil(reloj.segundos_restantes / 60));
    const pendientes = (await mesasPendientes(env, ronda.id)).filter((m) => !m.en_disputa).length;
    const textoAviso = mensajeAvisoTiempo(await ajustes(env, evento.id), { ronda: ronda.numero, fase: ronda.fase, minutos, mesasPendientes: pendientes });

    const r = await encolar(env, evento.id, { clave: claveAviso(nuevoId()), texto: textoAviso, referencia: `ronda:${ronda.id}` });
    if (!r.encolado) return json({ error: "WhatsApp esta desactivado. Activalo antes de enviar avisos." }, { status: 409 });
    return json({ ok: true, texto: textoAviso, silenciado: r.silenciado }, { status: 201 });
  }

  // Volver a publicar la clasificacion final a mano: por ejemplo, despues de
  // corregir un resultado de la final. La automatica sale sola al terminar.
  if (accion === "clasificacion_final") {
    if (!["finalizado", "archivado"].includes(evento.estado)) {
      return json({ error: "La clasificación final se publica cuando el torneo ha terminado." }, { status: 409 });
    }
    const torneo = await torneoDe(env, evento.id);
    if (!torneo) return json({ error: "El evento no tiene torneo" }, { status: 409 });
    const filas = await clasificacionFinalDelEvento(env, evento, torneo);
    const textoClasificacion = mensajeClasificacionFinal(await ajustes(env, evento.id), { evento: evento.nombre, filas });
    const r = await encolar(env, evento.id, {
      clave: claveClasificacionFinal(evento.id, `manual-${nuevoId()}`),
      texto: textoClasificacion,
      referencia: `evento:${evento.id}`,
    });
    if (!r.encolado) return json({ error: "WhatsApp esta desactivado. Activalo antes de enviar avisos." }, { status: 409 });
    await auditar(env, { eventoId: evento.id, actor: "admin", accion: "whatsapp_clasificacion_final", detalle: { jugadores: filas.length } });
    return json({ ok: true, texto: textoClasificacion, silenciado: r.silenciado }, { status: 201 });
  }

  return json({ error: "Accion no valida" }, { status: 400 });
}
