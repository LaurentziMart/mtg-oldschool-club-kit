// Genera un par de claves VAPID (P-256) para las notificaciones push.
//
// Uso:  node scripts/generar-vapid.mjs
//
// Imprime las dos claves en el formato que espera functions/_lib/evento/push.js
// (base64url: la publica es el punto sin comprimir de 65 bytes; la privada, el
// escalar d de 32 bytes) y los comandos para guardarlas como secretos de Pages.
// No escribe nada en disco: copia tu misma las lineas a .dev.vars para probar en
// local. Cambiar las claves invalida todas las suscripciones de los jugadores
// (tendran que volver a activar las notificaciones), asi que se generan una vez.

const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const publica = Buffer.from(await crypto.subtle.exportKey("raw", par.publicKey)).toString("base64url");
const privada = (await crypto.subtle.exportKey("jwk", par.privateKey)).d;

console.log(`
Claves VAPID nuevas
-------------------
VAPID_PUBLIC_KEY=${publica}
VAPID_PRIVATE_KEY=${privada}

En local: pega esas dos lineas en .dev.vars (no se sube al repositorio).

En produccion (Cloudflare Pages), guardalas como secretos. Cada comando pide el
valor: pega el de arriba.

  npx wrangler pages secret put VAPID_PUBLIC_KEY --project-name oraculo-del-norte
  npx wrangler pages secret put VAPID_PRIVATE_KEY --project-name oraculo-del-norte

Opcional, el contacto que ven los servicios push (por defecto, la URL de la web):

  npx wrangler pages secret put VAPID_SUBJECT --project-name oraculo-del-norte

Los secretos se aplican en el siguiente despliegue.
`);
