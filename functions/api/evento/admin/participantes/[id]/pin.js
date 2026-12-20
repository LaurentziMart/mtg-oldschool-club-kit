import { requireAuth, json } from "../../../../../_lib/auth.js";
import { ahora, auditar, registrar } from "../../../../../_lib/evento/db.js";
import { generarPin, hashearPin } from "../../../../../_lib/evento/pin.js";
import { revocarSesionesDe } from "../../../../../_lib/evento/sesion.js";

// POST /api/evento/admin/participantes/:id/pin -> regenera el PIN
//
// Es la unica via para recuperar el acceso de alguien que ha perdido su PIN:
// el original no se puede consultar porque solo se guarda su hash.
// Regenerar cierra las sesiones abiertas de esa persona.

export async function onRequestPost({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const pepper = env.EVENTO_PIN_PEPPER;
  if (!pepper) {
    registrar("error", "falta_pepper", {});
    return json(
      { error: "Falta el secreto EVENTO_PIN_PEPPER. Configuralo con: wrangler pages secret put EVENTO_PIN_PEPPER" },
      { status: 503 }
    );
  }

  const participante = await env.DB.prepare(
    `SELECT id, evento_id, nombre, alias, estado FROM evt_participantes WHERE id = ?`
  )
    .bind(params.id)
    .first();
  if (!participante) return json({ error: "Participante no encontrado" }, { status: 404 });

  const pin = generarPin();
  const credencial = await hashearPin(pin, pepper);

  await env.DB.prepare(
    `UPDATE evt_participantes
        SET pin_hash = ?, pin_salt = ?, pin_iteraciones = ?, pin_version = pin_version + 1,
            intentos_fallidos = 0, bloqueado_hasta = NULL, actualizado_en = ?
      WHERE id = ?`
  )
    .bind(credencial.hash, credencial.sal, credencial.iteraciones, ahora(), params.id)
    .run();

  await revocarSesionesDe(env, params.id);

  await auditar(env, {
    eventoId: participante.evento_id,
    actor: "admin",
    accion: "pin_regenerado",
    entidad: "participante",
    entidadId: params.id,
    detalle: { nombre: participante.nombre },
  });
  registrar("info", "pin_regenerado", { participante: params.id });

  return json({
    ok: true,
    id: params.id,
    nombre: participante.nombre,
    pin,
    aviso: "Nuevo PIN. Se cerraron las sesiones anteriores de esta persona.",
  });
}
