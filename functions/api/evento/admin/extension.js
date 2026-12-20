import { requireAuth, json } from "../../../_lib/auth.js";
import { PAQUETE_EXTENSION, PAQUETE_EXTENSION_BASE64 } from "../../../_lib/evento/extension-paquete.js";

// GET /api/evento/admin/extension         -> ZIP de la extension de WhatsApp
// GET /api/evento/admin/extension?info=1  -> version, nombre y tamano
//
// Para instalar la extension en otro portatil sin copiar la carpeta a mano.
// Solo para organizadores con sesion: no se publica en la web del club. El ZIP
// no lleva la configuracion local de nadie (ver scripts/empaquetar-extension.mjs).

export async function onRequestGet({ request, env }) {
  try {
    await requireAuth(request, env);
  } catch (resp) {
    return resp;
  }

  const { version, nombre, bytes, sha256 } = PAQUETE_EXTENSION;
  if (new URL(request.url).searchParams.has("info")) {
    return json({ version, nombre, bytes, sha256, url: "/api/evento/admin/extension" });
  }

  const binario = atob(PAQUETE_EXTENSION_BASE64);
  const zip = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) zip[i] = binario.charCodeAt(i);

  return new Response(zip, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${nombre}"`,
      "Content-Length": String(zip.length),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
