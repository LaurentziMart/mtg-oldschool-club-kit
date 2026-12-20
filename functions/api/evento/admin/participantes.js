import { requireAuth, json } from "../../../_lib/auth.js";
import { nuevoId, ahora, leerJson, texto, ajustes, eventoDeTrabajo, idDePeticion, auditar, registrar } from "../../../_lib/evento/db.js";
import { generarPin, hashearPin } from "../../../_lib/evento/pin.js";
import { emitirToken } from "../../../_lib/evento/sesion.js";
import { enlaceDeAcceso, origenPublico } from "../../../_lib/evento/token.js";
import { normalizarTelefono, normalizarEmail, sentenciaContacto } from "../../../_lib/evento/contacto.js";
import { mesasFijasDe } from "../../../_lib/evento/torneo-db.js";

// GET  /api/evento/admin/participantes  -> lista completa para el panel
// POST /api/evento/admin/participantes  -> alta presencial desde el movil
//
// El acceso del jugador es un QR PERSONAL: la respuesta de creacion trae el
// enlace con su token, que el panel pinta como QR para que lo escanee en ese
// momento. Solo se guarda el hash del token, asi que el enlace no se puede
// volver a consultar: si hace falta, se emite uno nuevo desde
// /api/evento/admin/participantes/:id/token (y el anterior deja de valer).
//
// Tambien se genera un PIN, que el esquema exige, pero no se muestra: queda
// como respaldo por si algun dia hiciera falta entrar por nombre y PIN, en
// cuyo caso el organizador lo regenera desde .../:id/pin.

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ participantes: [], evento: null });

  const { results } = await env.DB.prepare(
    `SELECT p.id, p.nombre, p.alias, p.estado, p.consiente_foto, p.consiente_whatsapp,
            p.excluido_reconocimiento, p.bloqueado_hasta, p.creado_en,
            f.id AS foto_id, f.estado AS foto_estado,
            i.estado AS quiz_estado, i.aciertos AS quiz_aciertos,
            pj.nombre AS personaje,
            c.telefono, c.email,
            -- El telefono lo dejo el propio jugador desde el listado compartido
            -- y nadie lo ha cambiado despues: conviene comprobarlo antes de
            -- mandarle su enlace.
            EXISTS (SELECT 1 FROM evt_auditoria a
                     WHERE a.entidad = 'participante' AND a.entidad_id = p.id AND a.accion = 'telefono_desde_listado'
                       AND json_extract(a.detalle_json, '$.telefono') = c.telefono) AS telefono_del_jugador,
            pw.signup_id,
            -- Tiene un QR o enlace vigente (se le puede haber dado o no).
            EXISTS (SELECT 1 FROM evt_tokens_participante t
                     WHERE t.participante_id = p.id AND t.revocado_en IS NULL) AS tiene_acceso,
            (SELECT MAX(t.ultimo_uso_en) FROM evt_tokens_participante t WHERE t.participante_id = p.id) AS ultimo_acceso_en
       FROM evt_participantes p
       LEFT JOIN evt_participantes_contacto c ON c.participante_id = p.id
       LEFT JOIN evt_participantes_web pw ON pw.participante_id = p.id
       LEFT JOIN evt_fotos f ON f.participante_id = p.id AND f.es_principal = 1 AND f.estado != 'borrada'
       LEFT JOIN evt_intentos i ON i.participante_id = p.id AND i.estado IN ('en_curso','terminado')
       LEFT JOIN evt_participante_personaje pp ON pp.participante_id = p.id
       LEFT JOIN evt_personajes pj ON pj.id = pp.personaje_id
      WHERE p.evento_id = ?
      ORDER BY p.nombre COLLATE NOCASE ASC`
  )
    .bind(evento.id)
    .all();

  const mesasFijas = await mesasFijasDe(env, evento.id);
  return json({
    evento: { id: evento.id, nombre: evento.nombre, estado: evento.estado },
    // Mesa en la que juega siempre cada jugador con mesa fija (null si no tiene).
    participantes: (results || []).map((p) => ({ ...p, mesa_fija: mesasFijas[p.id] || null })),
  });
}

export async function onRequestPost({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpoPrevio = await leerJson(request);
  if (!cuerpoPrevio) return json({ error: "JSON invalido" }, { status: 400 });

  const evento = await eventoDeTrabajo(env, idDePeticion(request, cuerpoPrevio));
  if (!evento) {
    return json({ error: "No hay ningun evento creado todavia" }, { status: 409 });
  }
  if (evento.estado === "finalizado" || evento.estado === "archivado") {
    return json({ error: "El evento ya esta cerrado" }, { status: 409 });
  }

  const pepper = env.EVENTO_PIN_PEPPER;
  if (!pepper) {
    registrar("error", "falta_pepper", {});
    return json(
      { error: "Falta el secreto EVENTO_PIN_PEPPER. Configuralo con: wrangler pages secret put EVENTO_PIN_PEPPER" },
      { status: 503 }
    );
  }

  const cuerpo = cuerpoPrevio;
  const nombre = texto(cuerpo.nombre, 120);
  const alias = texto(cuerpo.alias, 80) || null;
  if (!nombre) return json({ error: "El nombre es obligatorio" }, { status: 400 });

  // El nombre identifica a la persona en la pantalla de acceso, asi que no
  // puede repetirse dentro del mismo evento.
  const repetido = await env.DB.prepare(
    `SELECT id FROM evt_participantes WHERE evento_id = ? AND nombre = ? COLLATE NOCASE`
  )
    .bind(evento.id, nombre)
    .first();
  if (repetido) {
    return json({ error: `Ya hay un participante llamado "${nombre}". Usa un alias para distinguirlos.` }, { status: 409 });
  }

  // Telefono opcional: se guarda en su ficha para mandarle su enlace o avisos.
  let telefono = null;
  if (cuerpo.telefono !== undefined && cuerpo.telefono !== null && String(cuerpo.telefono).trim() !== "") {
    telefono = normalizarTelefono(cuerpo.telefono);
    if (!telefono) return json({ error: "El telefono no parece valido" }, { status: 400 });
  }

  // Email opcional: une al jugador con sus otros eventos (un solo enlace).
  const emailMesa = normalizarEmail(cuerpo.email);
  if (emailMesa === undefined) return json({ error: "El email no parece valido" }, { status: 400 });

  // Si viene de la lista de apuntados en la web, la solicitud tiene que ser del
  // evento de la web enlazado, no estar rechazada y no estar ya inscrita.
  let signupId = null;
  let emailWeb = null;
  if (cuerpo.signup_id !== undefined && cuerpo.signup_id !== null) {
    signupId = Number(cuerpo.signup_id);
    if (!Number.isInteger(signupId) || signupId <= 0) return json({ error: "Solicitud de la web no valida" }, { status: 400 });
    if (!evento.evento_web_id) return json({ error: "Este evento no esta enlazado con un evento de la web" }, { status: 409 });
    const solicitud = await env.DB.prepare(
      `SELECT s.id, s.status, s.email, t.telefono
         FROM signups s LEFT JOIN signups_telefono t ON t.signup_id = s.id
        WHERE s.id = ? AND s.event_id = ?`
    )
      .bind(signupId, evento.evento_web_id)
      .first();
    if (!solicitud || solicitud.status === "rejected") {
      return json({ error: "Esa solicitud no esta en la lista del evento de la web" }, { status: 409 });
    }
    emailWeb = solicitud.email || null;
    // El telefono que dejo en la web, salvo que la mesa escriba otro.
    if (!telefono && solicitud.telefono) telefono = solicitud.telefono;
    const yaInscrita = await env.DB.prepare(`SELECT participante_id FROM evt_participantes_web WHERE evento_id = ? AND signup_id = ?`)
      .bind(evento.id, signupId)
      .first();
    if (yaInscrita) return json({ error: "Esta persona ya esta inscrita desde la lista de la web" }, { status: 409 });
  }

  const config = await ajustes(env, evento.id);
  const maximo = Number(config.max_jugadores) || 30;
  // Quien ha dropeado deja su silla libre: no ocupa plaza del aforo, igual que
  // el excluido. Si no, un torneo de 30 con 4 drops se queda sin poder admitir
  // a nadie teniendo cuatro sitios vacios.
  const actuales = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM evt_participantes
      WHERE evento_id = ? AND estado NOT IN ('excluido','retirado')`
  )
    .bind(evento.id)
    .first();
  if ((actuales?.n || 0) >= maximo) {
    // El tope se cambia desde el boton "Tope" de Inscritos (ajuste max_jugadores).
    return json({ error: `El evento esta al maximo de ${maximo} participantes: sube el tope con el boton "Tope" de Inscritos` }, { status: 409 });
  }

  const pin = generarPin();
  const credencial = await hashearPin(pin, pepper);
  const id = nuevoId();

  const alta = env.DB.prepare(
    `INSERT INTO evt_participantes
       (id, evento_id, nombre, alias, pin_hash, pin_salt, pin_iteraciones, pin_version,
        consiente_foto, consiente_whatsapp, excluido_reconocimiento)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    evento.id,
    nombre,
    alias,
    credencial.hash,
    credencial.sal,
    credencial.iteraciones,
    credencial.version,
    cuerpo.consiente_foto === true ? 1 : 0,
    cuerpo.consiente_whatsapp === true ? 1 : 0,
    cuerpo.excluido_reconocimiento === true ? 1 : 0
  );

  // El alta, su enlace con la web y su contacto van juntos (batch atomico). Si
  // dos personas traen a la vez la misma solicitud, el indice unico hace
  // fallar la segunda.
  const sentencias = [alta];
  if (signupId) {
    sentencias.push(
      env.DB.prepare(`INSERT INTO evt_participantes_web (participante_id, evento_id, signup_id) VALUES (?, ?, ?)`).bind(id, evento.id, signupId)
    );
  }
  const contacto = sentenciaContacto(env, id, { telefono: telefono || undefined, email: emailMesa || emailWeb || undefined });
  if (contacto) sentencias.push(contacto);
  try {
    await env.DB.batch(sentencias);
  } catch (e) {
    if (!signupId) throw e;
    registrar("warn", "alta_desde_web_repetida", { evento: evento.id, error: String(e && e.message) });
    return json({ error: "Esta persona ya esta inscrita desde la lista de la web" }, { status: 409 });
  }

  // La auditoria registra el alta, NUNCA el PIN.
  await auditar(env, {
    eventoId: evento.id,
    actor: "admin",
    accion: "participante_creado",
    entidad: "participante",
    entidadId: id,
    detalle: { nombre, tieneAlias: Boolean(alias) },
  });
  registrar("info", "participante_creado", { evento: evento.id, participante: id });

  // Al traer gente de la web por adelantado no hace falta acceso todavia: se le
  // da despues con "QR y enlace" desde la lista, cuando se le vaya a mandar.
  const enlace = cuerpo.sin_acceso === true ? null : enlaceDeAcceso(origenPublico(request, env), await emitirToken(env, id));

  return json(
    {
      ok: true,
      id,
      nombre,
      alias,
      telefono,
      // Unica vez que el enlace sale del servidor: el panel lo pinta como QR.
      enlace,
      aviso: enlace ? "Que lo escanee ahora. Si se pierde, genera un QR nuevo desde su ficha." : null,
    },
    { status: 201 }
  );
}
