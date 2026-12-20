import { requireAuth, json } from "../../../../_lib/auth.js";
import { leerJson, eventoDeTrabajo, idDePeticion, auditar, registrar } from "../../../../_lib/evento/db.js";
import { vincularGenerador, desvincularGenerador } from "../../../../_lib/retratos/generador.js";

// POST   /api/evento/admin/retratos/vincular -> codigo nuevo para el generador
// DELETE /api/evento/admin/retratos/vincular -> desvincula el generador
//
// El codigo se muestra UNA vez y se pega en agente-retratos/config.local.json.
// Sirve para TODOS los eventos: se vincula una vez y ya. Solo se guarda su
// hash. No afecta al codigo de la extension de WhatsApp.

export async function onRequestPost({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }
  const cuerpo = (await leerJson(request)) || {};
  const evento = await eventoDeTrabajo(env, idDePeticion(request, cuerpo));
  if (!evento) return json({ error: "No hay evento" }, { status: 409 });

  const token = await vincularGenerador(env);
  await auditar(env, { eventoId: evento.id, actor: "admin", accion: "generador_vinculado" });
  registrar("info", "generador_vinculado", { evento: evento.id });
  return json({
    ok: true,
    codigo: token,
    servidor: new URL(request.url).origin,
    aviso: "Pegalo ahora en la configuracion del generador. Sirve para todos los eventos. No se puede volver a consultar; si lo pierdes, genera otro.",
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
  await desvincularGenerador(env, evento.id);
  await auditar(env, { eventoId: evento.id, actor: "admin", accion: "generador_desvinculado" });
  return json({ ok: true });
}
