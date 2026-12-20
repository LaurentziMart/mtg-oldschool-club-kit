import { requireAuth, json } from "../../../../../_lib/auth.js";
import { auditar, registrar } from "../../../../../_lib/evento/db.js";
import { emitirToken, revocarTokens } from "../../../../../_lib/evento/sesion.js";
import { enlaceDeAcceso, origenPublico } from "../../../../../_lib/evento/token.js";

// POST /api/evento/admin/participantes/:id/token -> QR personal nuevo
//
// Para quien no llego a escanear su QR, cambio de movil o perdio el acceso
// (por ejemplo, porque lo abrio desde el navegador interno de otra app, que
// no conserva localStorage).
//
// Como solo se guarda el hash, el QR anterior no se puede ensenar otra vez: se
// emite uno nuevo. Pero el anterior SIGUE VALIENDO, para que la mesa de control
// pueda abrir el QR de cualquiera sin romper el enlace que ya tiene en su
// WhatsApp. Con { cortar_anteriores: true } se cortan los de antes (movil
// perdido o enlace filtrado).

export async function onRequestPost({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const participante = await env.DB.prepare(
    `SELECT id, evento_id, nombre, alias, estado FROM evt_participantes WHERE id = ?`
  )
    .bind(params.id)
    .first();
  if (!participante) return json({ error: "Participante no encontrado" }, { status: 404 });
  if (participante.estado === "excluido") {
    return json({ error: "Este participante esta excluido. Reactivalo antes de darle acceso." }, { status: 409 });
  }

  const cuerpo = await request.json().catch(() => ({}));
  const cortar = cuerpo && cuerpo.cortar_anteriores === true;
  const cortados = cortar ? await revocarTokens(env, params.id) : 0;
  const token = await emitirToken(env, params.id);
  // Para rellenar el telefono al mandarle el enlace por WhatsApp.
  const contacto = await env.DB.prepare(`SELECT telefono FROM evt_participantes_contacto WHERE participante_id = ?`)
    .bind(params.id)
    .first();

  await auditar(env, {
    eventoId: participante.evento_id,
    actor: "admin",
    accion: "qr_regenerado",
    entidad: "participante",
    entidadId: params.id,
    detalle: { nombre: participante.nombre, cortados },
  });
  registrar("info", "qr_regenerado", { participante: params.id });

  return json({
    ok: true,
    id: params.id,
    nombre: participante.nombre,
    alias: participante.alias,
    telefono: contacto ? contacto.telefono : null,
    enlace: enlaceDeAcceso(origenPublico(request, env), token),
    cortados,
    aviso: cortar
      ? (cortados ? `QR nuevo. Se han cortado ${cortados} enlace(s) anterior(es).` : "QR nuevo. No habia ningun enlace anterior que cortar.")
      : "QR nuevo. El que ya tuviera sigue valiendo.",
  });
}
