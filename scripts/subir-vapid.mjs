// Genera un par de claves VAPID nuevo y lo sube como secretos de Cloudflare
// Pages (produccion), sin tener que copiar ni pegar nada.
//
// Guarda una copia del par en C:\ai\copias-oraculo\vapid-<fecha>.txt (fuera
// del repositorio): si se pierde y hay que generar otro, todos los jugadores
// tienen que volver a activar las notificaciones.
//
// Uso:  node scripts/subir-vapid.mjs
// Despues hay que desplegar: los secretos se aplican en el siguiente despliegue.

import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const PROYECTO = "oraculo-del-norte";
const COPIAS = "C:/ai/copias-oraculo";

const par = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const publica = Buffer.from(await crypto.subtle.exportKey("raw", par.publicKey)).toString("base64url");
const privada = (await crypto.subtle.exportKey("jwk", par.privateKey)).d;

mkdirSync(COPIAS, { recursive: true });
const copia = `${COPIAS}/vapid-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.txt`;
writeFileSync(copia, `VAPID_PUBLIC_KEY=${publica}\nVAPID_PRIVATE_KEY=${privada}\n`);
console.log(`Copia de las claves en ${copia}`);

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
for (const [nombre, valor] of [
  ["VAPID_PUBLIC_KEY", publica],
  ["VAPID_PRIVATE_KEY", privada],
]) {
  const r = spawnSync(npx, ["wrangler", "pages", "secret", "put", nombre, "--project-name", PROYECTO], {
    input: valor,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  const salida = `${r.stdout || ""}${r.stderr || ""}`;
  if (r.status !== 0) {
    console.error(`No se pudo subir ${nombre}:\n${salida}`);
    process.exit(1);
  }
  console.log(`${nombre} subida (${valor.length} caracteres).`);
}
console.log("\nListo. Ahora hay que desplegar para que se apliquen.");
