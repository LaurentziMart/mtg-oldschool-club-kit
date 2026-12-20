import { requireAuth, json } from "../../../../../_lib/auth.js";
import { nuevoId, ahora, enMinutos, leerJson, texto, ajustes, auditar, registrar } from "../../../../../_lib/evento/db.js";
import { estadoDelReloj, extensionesDe, mesasPendientes, guardarSnapshot, clasificacionActual } from "../../../../../_lib/evento/torneo-db.js";
import { encolar } from "../../../../../_lib/evento/outbox-db.js";
import { mensajeInicioRonda, claveInicioRonda } from "../../../../../_lib/evento/outbox.js";
import { comprobarFinDelTorneo } from "../../../../../_lib/evento/cuadro-db.js";
import { notificarInicioRonda, enSegundoPlano } from "../../../../../_lib/evento/notificaciones.js";

// POST /api/evento/admin/rondas/:id/reloj  { accion, minutos?, emparejamiento_id?, motivo? }
//
// Acciones: iniciar | pausar | reanudar | extender | esperar_resultados | cerrar
//
// El reloj es autoridad del servidor. Al llegar a cero NO se cierra ninguna
// partida automaticamente: se muestra el procedimiento de turnos adicionales
// y el organizador decide.

const ACCIONES = ["iniciar", "pausar", "reanudar", "extender", "esperar_resultados", "cerrar"];

export async function onRequestPost({ request, params, env, waitUntil }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = (await leerJson(request)) || {};
  const accion = texto(cuerpo.accion, 30);
  if (!ACCIONES.includes(accion)) {
    return json({ error: `Accion no valida. Usa una de: ${ACCIONES.join(", ")}` }, { status: 400 });
  }

  const ronda = await env.DB.prepare(
    `SELECT r.*, t.evento_id, t.id AS torneo_id FROM evt_rondas r
       JOIN evt_torneos t ON t.id = r.torneo_id WHERE r.id = ?`
  )
    .bind(params.id)
    .first();
  if (!ronda) return json({ error: "Ronda no encontrada" }, { status: 404 });

  const momento = ahora();
  let detalle = { accion, numero: ronda.numero };

  if (accion === "iniciar") {
    if (ronda.estado !== "publicada") {
      return json({ error: `Solo se puede iniciar una ronda publicada (esta en "${ronda.estado}")` }, { status: 409 });
    }
    const extras = await extensionesDe(env, params.id);
    await env.DB.prepare(
      `UPDATE evt_rondas SET estado = 'en_curso', iniciada_en = ?, fin_previsto_en = ?, pausada_en = NULL WHERE id = ?`
    )
      .bind(momento, enMinutos(ronda.minutos + extras), params.id)
      .run();

    // Aviso al grupo. Si WhatsApp falla o esta apagado, la ronda arranca igual:
    // un error aqui se registra pero nunca hace fallar el inicio de la ronda.
    try {
      const config = await ajustes(env, ronda.evento_id);
      if (config.whatsapp_inicio_ronda !== false) {
        const torneo = await env.DB.prepare(`SELECT rondas_suizas FROM evt_torneos WHERE id = ?`).bind(ronda.torneo_id).first();
        await encolar(env, ronda.evento_id, {
          clave: claveInicioRonda(params.id, momento),
          texto: mensajeInicioRonda(config, { ronda: ronda.numero, fase: ronda.fase, rondasSuizas: torneo ? torneo.rondas_suizas : "?", minutos: ronda.minutos + extras }),
          referencia: `ronda:${params.id}`,
        });
      }
    } catch (e) {
      registrar("error", "whatsapp_encolar_inicio_fallido", { ronda: ronda.numero, error: String(e && e.message) });
    }

    // Y una notificacion push a cada jugador con su mesa (nunca lanza).
    await enSegundoPlano(waitUntil, notificarInicioRonda(env, params.id, ronda.minutos + extras));
  } else if (accion === "pausar") {
    if (ronda.estado !== "en_curso") {
      return json({ error: "Solo se puede pausar una ronda en curso" }, { status: 409 });
    }
    await env.DB.prepare(`UPDATE evt_rondas SET estado = 'pausada', pausada_en = ? WHERE id = ?`)
      .bind(momento, params.id)
      .run();
  } else if (accion === "reanudar") {
    if (ronda.estado !== "pausada" || !ronda.pausada_en) {
      return json({ error: "Esta ronda no esta pausada" }, { status: 409 });
    }
    // El tiempo en pausa no cuenta: se acumula y se descuenta del transcurrido.
    const pausadoSeg = Math.max(
      0,
      Math.round((Date.parse(momento.replace(" ", "T") + "Z") - Date.parse(ronda.pausada_en.replace(" ", "T") + "Z")) / 1000)
    );
    await env.DB.prepare(
      `UPDATE evt_rondas SET estado = 'en_curso', pausada_en = NULL, pausa_acumulada_seg = pausa_acumulada_seg + ? WHERE id = ?`
    )
      .bind(pausadoSeg, params.id)
      .run();
    detalle.segundos_en_pausa = pausadoSeg;
  } else if (accion === "extender") {
    const minutos = Number(cuerpo.minutos);
    if (!Number.isFinite(minutos) || minutos === 0 || Math.abs(minutos) > 120) {
      return json({ error: "Indica los minutos de extension (entre -120 y 120, distinto de 0)" }, { status: 400 });
    }
    const emparejamientoId = texto(cuerpo.emparejamiento_id, 60) || null;
    if (emparejamientoId) {
      const existe = await env.DB.prepare(`SELECT id FROM evt_emparejamientos WHERE id = ? AND ronda_id = ?`)
        .bind(emparejamientoId, params.id)
        .first();
      if (!existe) return json({ error: "Esa mesa no pertenece a esta ronda" }, { status: 400 });
    }
    await env.DB.prepare(
      `INSERT INTO evt_extensiones (id, ronda_id, emparejamiento_id, minutos, motivo, creado_por)
       VALUES (?, ?, ?, ?, ?, 'admin')`
    )
      .bind(nuevoId(), params.id, emparejamientoId, Math.round(minutos), texto(cuerpo.motivo, 300) || null)
      .run();

    // Una extension global mueve el fin previsto de toda la ronda.
    if (!emparejamientoId && ronda.iniciada_en) {
      const extras = await extensionesDe(env, params.id);
      const inicio = new Date(Date.parse(ronda.iniciada_en.replace(" ", "T") + "Z"));
      await env.DB.prepare(`UPDATE evt_rondas SET fin_previsto_en = ? WHERE id = ?`)
        .bind(enMinutos(ronda.minutos + extras + (ronda.pausa_acumulada_seg || 0) / 60, inicio), params.id)
        .run();
    }
    detalle = { ...detalle, minutos: Math.round(minutos), global: !emparejamientoId };
  } else if (accion === "esperar_resultados") {
    await env.DB.prepare(`UPDATE evt_rondas SET estado = 'esperando_resultados' WHERE id = ?`).bind(params.id).run();
  } else if (accion === "cerrar") {
    const pendientes = await mesasPendientes(env, params.id);
    if (pendientes.length > 0 && cuerpo.forzar !== true) {
      return json(
        {
          error: `Quedan ${pendientes.length} mesa(s) sin resultado confirmado.`,
          codigo: "resultados_pendientes",
          mesas: pendientes,
        },
        { status: 409 }
      );
    }

    await env.DB.prepare(`UPDATE evt_rondas SET estado = 'cerrada', cerrada_en = ? WHERE id = ?`)
      .bind(momento, params.id)
      .run();

    // Snapshot de la clasificacion al cerrar: historial y copia de emergencia.
    const evento = await env.DB.prepare(`SELECT * FROM evt_eventos WHERE id = ?`).bind(ronda.evento_id).first();
    const torneo = await env.DB.prepare(`SELECT * FROM evt_torneos WHERE id = ?`).bind(ronda.torneo_id).first();
    const filas = await clasificacionActual(env, evento, torneo);
    await guardarSnapshot(env, ronda.torneo_id, ronda.numero, filas);
    detalle.forzado = cuerpo.forzar === true;
    detalle.pendientes_al_cerrar = pendientes.length;

    // Si era la ultima ronda (la final, o la ultima del suizo sin corte), el
    // torneo termina aqui y sale la clasificacion final.
    const fin = await comprobarFinDelTorneo(env, ronda.evento_id, "admin");
    detalle.torneo_finalizado = fin.finalizado === true;
  }

  await auditar(env, {
    eventoId: ronda.evento_id,
    actor: "admin",
    accion: `reloj_${accion}`,
    entidad: "ronda",
    entidadId: params.id,
    detalle,
  });
  registrar("info", "reloj", { ronda: ronda.numero, accion });

  const actualizada = await env.DB.prepare(`SELECT * FROM evt_rondas WHERE id = ?`).bind(params.id).first();
  const extras = await extensionesDe(env, params.id);

  return json({ ok: true, reloj: estadoDelReloj(actualizada, extras), torneo_finalizado: detalle.torneo_finalizado === true });
}
