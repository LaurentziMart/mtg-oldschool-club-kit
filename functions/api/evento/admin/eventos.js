import { requireAuth, json } from "../../../_lib/auth.js";
import { nuevoId, ahora, leerJson, texto, auditar, registrar } from "../../../_lib/evento/db.js";

// GET  /api/evento/admin/eventos  -> lista de eventos de la plataforma
// POST /api/evento/admin/eventos  -> crea un evento con su torneo y niveles
//
// Todo lo configurable vive en la base de datos, no en el codigo: nombre,
// fecha, direccion, rondas, duracion, tamano del corte y visibilidad de la
// clasificacion se editan despues desde el panel.

// Escala inicial del quiz. Es la del encargo y es EDITABLE desde el panel.
const NIVELES_INICIALES = [
  { nombre: "Carne de cañón", min: 0, max: 2, orden: 1 },
  { nombre: "Criatura humilde", min: 3, max: 4, orden: 2 },
  { nombre: "Aventurero", min: 5, max: 6, orden: 3 },
  { nombre: "Criatura poderosa", min: 7, max: 8, orden: 4 },
  { nombre: "Élite", min: 9, max: 9, orden: 5 },
  { nombre: "Leyenda del evento", min: 10, max: 10, orden: 6 },
];

const INTEGRACIONES = ["agente", "comfyui", "whatsapp"];

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const { results } = await env.DB.prepare(
    `SELECT e.*,
            (SELECT COUNT(*) FROM evt_participantes p WHERE p.evento_id = e.id AND p.estado != 'excluido') AS participantes,
            (SELECT id FROM evt_torneos t WHERE t.evento_id = e.id) AS torneo_id
       FROM evt_eventos e
      ORDER BY e.creado_en DESC`
  ).all();

  return json({ eventos: results || [] });
}

export async function onRequestPost({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });

  const nombre = texto(cuerpo.nombre, 160) || "Shandalar Event";
  const fecha = texto(cuerpo.fecha, 40) || null;
  const direccion = texto(cuerpo.direccion, 300) || null;
  const zonaHoraria = texto(cuerpo.zona_horaria, 60) || "Europe/Madrid";
  const formato = texto(cuerpo.formato, 80) || "Old School 93/94";
  const eventoWebId = Number(cuerpo.evento_web_id) || null;

  const rondas = acotar(cuerpo.rondas_suizas, 1, 12, 5);
  const minutos = acotar(cuerpo.minutos_ronda, 5, 240, 50);
  const plazas = acotar(cuerpo.plazas_corte, 0, 32, 8);
  const maxJugadores = acotar(cuerpo.max_jugadores, 2, 512, 30);

  // Si se enlaza con un evento de la web, debe existir. No se modifica.
  if (eventoWebId) {
    const existe = await env.DB.prepare(`SELECT id FROM events WHERE id = ?`).bind(eventoWebId).first();
    if (!existe) return json({ error: "El evento de la web indicado no existe" }, { status: 400 });
  }

  const eventoId = nuevoId();
  const torneoId = nuevoId();
  // Semilla persistida: hace reproducible y auditable todo el emparejamiento.
  const semilla = `${eventoId}:${crypto.randomUUID()}`;

  const sentencias = [
    env.DB.prepare(
      `INSERT INTO evt_eventos (id, evento_web_id, nombre, fecha, direccion, zona_horaria, formato, estado, semilla)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'preparacion', ?)`
    ).bind(eventoId, eventoWebId, nombre, fecha, direccion, zonaHoraria, formato, semilla),

    env.DB.prepare(
      `INSERT INTO evt_torneos (id, evento_id, rondas_suizas, minutos_ronda, plazas_corte, clasificacion_visible)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(torneoId, eventoId, rondas, minutos, plazas, cuerpo.clasificacion_visible === false ? 0 : 1),

    env.DB.prepare(`INSERT INTO evt_ajustes (evento_id, clave, valor) VALUES (?, 'max_jugadores', ?)`).bind(
      eventoId,
      JSON.stringify(maxJugadores)
    ),
    env.DB.prepare(`INSERT INTO evt_ajustes (evento_id, clave, valor) VALUES (?, 'whatsapp_activo', ?)`).bind(
      eventoId,
      JSON.stringify(false)
    ),
    env.DB.prepare(`INSERT INTO evt_ajustes (evento_id, clave, valor) VALUES (?, 'photocall_activo', ?)`).bind(
      eventoId,
      JSON.stringify(false)
    ),
  ];

  for (const nivel of NIVELES_INICIALES) {
    sentencias.push(
      env.DB.prepare(
        `INSERT INTO evt_niveles (id, evento_id, nombre, aciertos_min, aciertos_max, orden) VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(nuevoId(), eventoId, nivel.nombre, nivel.min, nivel.max, nivel.orden)
    );
  }

  for (const nombreIntegracion of INTEGRACIONES) {
    sentencias.push(
      env.DB.prepare(
        `INSERT INTO evt_integraciones (id, evento_id, nombre, estado) VALUES (?, ?, ?, 'desconocido')`
      ).bind(nuevoId(), eventoId, nombreIntegracion)
    );
  }

  // batch() es atomico en D1: o se crea el evento entero o no se crea nada.
  await env.DB.batch(sentencias);

  await auditar(env, {
    eventoId,
    actor: "admin",
    accion: "evento_creado",
    entidad: "evento",
    entidadId: eventoId,
    detalle: { nombre, rondas, minutos, plazas, maxJugadores },
  });
  registrar("info", "evento_creado", { evento: eventoId, rondas, minutos });

  return json({ ok: true, id: eventoId, torneo_id: torneoId, semilla_creada: true }, { status: 201 });
}

function acotar(valor, minimo, maximo, porDefecto) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return porDefecto;
  return Math.min(maximo, Math.max(minimo, Math.round(n)));
}
