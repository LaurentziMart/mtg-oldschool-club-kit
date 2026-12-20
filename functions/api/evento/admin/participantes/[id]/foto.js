import { requireAuth, json } from "../../../../../_lib/auth.js";
import { guardarFoto, fotoPrincipal } from "../../../../../_lib/evento/fotos.js";

// POST /api/evento/admin/participantes/:id/foto   (cuerpo: image/jpeg)
// GET  /api/evento/admin/participantes/:id/foto   -> la foto, solo para admin
//
// Foto OPCIONAL, para el reconocimiento del photocall, tomada por el organizador
// al inscribir o mas tarde desde la ficha. El jugador tambien puede subirla el
// mismo desde su pantalla (/api/evento/mi-foto). Nunca se usa para autenticar.
//
// Privacidad (ver _lib/evento/fotos.js):
// - Exige consentimiento expreso del participante (consiente_foto = 1).
// - Se guarda como privada, separada de la tabla media del blog.
// - Solo se sirve a una sesion de administracion, sin URL publica.
// - Queda pendiente de validacion por el agente local.

export async function onRequestPost({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const participante = await env.DB.prepare(
    `SELECT id, evento_id, nombre, consiente_foto, excluido_reconocimiento FROM evt_participantes WHERE id = ?`
  )
    .bind(params.id)
    .first();
  if (!participante) return json({ error: "Participante no encontrado" }, { status: 404 });

  if (participante.consiente_foto !== 1) {
    return json(
      { error: "Esta persona no ha dado su consentimiento para la foto. Marcalo en su ficha antes de hacerla." },
      { status: 403 }
    );
  }

  const tipoDeclarado = (request.headers.get("Content-Type") || "").split(";")[0].trim();
  if (tipoDeclarado !== "image/jpeg") {
    return json({ error: "Envia la foto como image/jpeg" }, { status: 415 });
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  const guardada = await guardarFoto(env, participante, bytes, "admin");
  if (!guardada.ok) return json({ error: guardada.error }, { status: guardada.status });

  return json(
    {
      ok: true,
      foto_id: guardada.foto_id,
      estado: "pendiente_validacion",
      ancho: guardada.ancho,
      alto: guardada.alto,
      texto: "Foto guardada. La comprobacion de la cara se hara cuando el agente del photocall este encendido.",
    },
    { status: 201 }
  );
}

export async function onRequestGet({ request, params, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const fila = await fotoPrincipal(env, params.id);
  if (!fila || !fila.bytes) return json({ error: "Sin foto" }, { status: 404 });

  return new Response(fila.bytes, {
    headers: {
      "Content-Type": fila.tipo_contenido,
      // Datos personales: que no se guarden en cachés intermedias ni del navegador.
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
