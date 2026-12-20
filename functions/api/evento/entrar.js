import { json } from "../../_lib/auth.js";
import { leerJson, texto, hashIp, eventoActivo, auditar, registrar } from "../../_lib/evento/db.js";
import { verificarPin } from "../../_lib/evento/pin.js";
import {
  crearSesion,
  estaBloqueado,
  ipDemasiadosFallos,
  registrarFallo,
  registrarAcierto,
} from "../../_lib/evento/sesion.js";

// POST /api/evento/entrar  { participante_id, pin }
//
// Acceso del jugador tras escanear el QR comun. El reconocimiento facial NO
// se usa nunca para autenticar: solo para el photocall.
//
// Orden deliberado de las comprobaciones: primero las baratas (evento, IP,
// bloqueo) y solo al final el hash del PIN, que es lo unico caro en CPU. Asi
// un ataque por fuerza bruta no consume el presupuesto de 10 ms por peticion.

const ESTADOS_CON_ACCESO = ["inscripcion", "en_curso", "top_cut"];

export async function onRequestPost({ request, env }) {
  const pepper = env.EVENTO_PIN_PEPPER;
  if (!pepper) {
    registrar("error", "falta_pepper", {});
    return json({ error: "El acceso todavia no esta configurado. Avisa al organizador." }, { status: 503 });
  }

  const cuerpo = await leerJson(request);
  if (!cuerpo) return json({ error: "JSON invalido" }, { status: 400 });

  const participanteId = texto(cuerpo.participante_id, 60);
  const pin = texto(cuerpo.pin, 10);
  if (!participanteId || !pin) {
    return json({ error: "Elige tu nombre e introduce tu PIN" }, { status: 400 });
  }

  const evento = await eventoActivo(env);
  if (!evento || !ESTADOS_CON_ACCESO.includes(evento.estado)) {
    return json({ error: "El evento no admite acceso ahora mismo" }, { status: 409 });
  }

  const ipHash = await hashIp(request, env);
  if (await ipDemasiadosFallos(env, ipHash)) {
    registrar("warn", "ip_bloqueada", { ip_hash: ipHash });
    return json(
      { error: "Demasiados intentos desde esta conexion. Espera unos minutos.", codigo: "ip_bloqueada" },
      { status: 429 }
    );
  }

  const participante = await env.DB.prepare(
    `SELECT id, evento_id, nombre, alias, estado, pin_hash, pin_salt, pin_iteraciones,
            intentos_fallidos, bloqueado_hasta
       FROM evt_participantes WHERE id = ? AND evento_id = ?`
  )
    .bind(participanteId, evento.id)
    .first();

  if (!participante) {
    await auditar(env, {
      eventoId: evento.id,
      actor: "anonimo",
      accion: "login_fallido",
      detalle: { motivo: "participante_inexistente" },
      ipHash,
    });
    return json({ error: "No hemos podido validar el acceso" }, { status: 401 });
  }

  if (participante.estado === "excluido") {
    return json({ error: "Tu acceso esta desactivado. Habla con el organizador." }, { status: 403 });
  }

  if (estaBloqueado(participante)) {
    return json(
      {
        error: "Demasiados intentos fallidos. Prueba dentro de unos minutos o pide al organizador que te desbloquee.",
        codigo: "bloqueado",
        bloqueado_hasta: participante.bloqueado_hasta,
      },
      { status: 429 }
    );
  }

  const correcto = await verificarPin(pin, {
    hash: participante.pin_hash,
    sal: participante.pin_salt,
    iteraciones: participante.pin_iteraciones,
  }, pepper);

  if (!correcto) {
    const fallo = await registrarFallo(env, participante, request);
    return json(
      {
        error: fallo.minutos > 0
          ? `PIN incorrecto. Acceso bloqueado ${fallo.minutos} minuto(s).`
          : "PIN incorrecto.",
        codigo: fallo.minutos > 0 ? "bloqueado" : "pin_incorrecto",
        intentos_restantes: fallo.minutos > 0 ? 0 : Math.max(0, 5 - fallo.fallos),
      },
      { status: 401 }
    );
  }

  await registrarAcierto(env, participante, request);
  const sesion = await crearSesion(env, participante.id, request);

  const cabeceras = new Headers({ "Content-Type": "application/json; charset=utf-8" });
  for (const cookie of sesion.cookies) cabeceras.append("Set-Cookie", cookie);

  registrar("info", "sesion_iniciada", { evento: evento.id, participante: participante.id });

  return new Response(
    JSON.stringify({
      ok: true,
      participante: { id: participante.id, nombre: participante.nombre, alias: participante.alias },
      // El cliente reenvia este token en X-CSRF-Token al enviar resultados.
      csrf: sesion.csrf,
      expira: sesion.expira,
    }),
    { status: 200, headers: cabeceras }
  );
}
