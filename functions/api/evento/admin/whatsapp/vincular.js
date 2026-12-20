import { requireAuth, json } from "../../../../_lib/auth.js";
import { leerJson, eventoDeTrabajo, idDePeticion, auditar, registrar } from "../../../../_lib/evento/db.js";
import { vincularAgente, desvincularAgente } from "../../../../_lib/evento/agente.js";

// POST   /api/evento/admin/whatsapp/vincular -> codigo nuevo para la extension
// DELETE /api/evento/admin/whatsapp/vincular -> desvincula la extension
//
// El codigo se muestra UNA vez y se pega en la extension de Chrome. Solo se
// guarda su hash. Generar uno nuevo invalida el anterior al instante.

export async function onRequestPost({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const cuerpo = (await leerJson(request)) || {};
  const evento = await eventoDeTrabajo(env, idDePeticion(request, cuerpo));
  if (!evento) return json({ error: "No hay evento" }, { status: 409 });

  const token = await vincularAgente(env, evento.id);
  await auditar(env, { eventoId: evento.id, actor: "admin", accion: "whatsapp_extension_vinculada" });
  registrar("info", "whatsapp_extension_vinculada", { evento: evento.id });

  return json({
    ok: true,
    codigo: token,
    servidor: new URL(request.url).origin,
    aviso: "Pegalo ahora en la extension. No se puede volver a consultar; si lo pierdes, genera otro.",
  });
}

export async function onRequestDelete({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const evento = await eventoDeTrabajo(env, idDePeticion(request));
  if (!evento) return json({ error: "No hay evento" }, { status: 409 });

  await desvincularAgente(env, evento.id);
  await auditar(env, { eventoId: evento.id, actor: "admin", accion: "whatsapp_extension_desvinculada" });
  return json({ ok: true });
}
