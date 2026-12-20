// Copia de seguridad de la base de datos de produccion (D1) en un fichero .sql.
//
// Uso:  npm run copia
// Deja copias-seguridad/prod-<fecha>.sql (carpeta que no se sube a git).
// Hazla siempre antes de aplicar una migracion o tocar datos a mano.
//
// Para restaurar en una base vacia:
//   npx wrangler d1 execute oraculo-db --remote --file=copias-seguridad/prod-<fecha>.sql

import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = "oraculo-db";
const COPIAS = "copias-seguridad";

mkdirSync(COPIAS, { recursive: true });
const fichero = `${COPIAS}/prod-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.sql`;
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const r = spawnSync(npx, ["wrangler", "d1", "export", BASE, "--remote", "--output", fichero], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (r.status !== 0) {
  console.error("\nNo se pudo hacer la copia. ¿Has iniciado sesion con: npx wrangler login ?");
  process.exit(1);
}
console.log(`\nCopia guardada en ${fichero}`);
