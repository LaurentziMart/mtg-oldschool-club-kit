// Servidor estatico minimo para las pruebas de la extension en el navegador.
// Solo sirve extension-whatsapp/ y tests/extension/, y solo en 127.0.0.1.
//
// Uso: node tests/extension/servir.mjs   ->  http://127.0.0.1:8791/tests/extension/prueba-dom.html

import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const PERMITIDOS = ["extension-whatsapp/", "tests/extension/"];
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json" };

http
  .createServer(async (req, res) => {
    const ruta = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "");
    const normal = path.posix.normalize(ruta);
    if (normal.includes("..") || !PERMITIDOS.some((p) => normal.startsWith(p))) {
      res.writeHead(404);
      return res.end("no");
    }
    try {
      const datos = await readFile(path.join(RAIZ, normal));
      res.writeHead(200, { "Content-Type": TIPOS[path.extname(normal)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(datos);
    } catch {
      res.writeHead(404);
      res.end("no encontrado");
    }
  })
  .listen(8791, "127.0.0.1", () => console.log("pruebas de la extension en http://127.0.0.1:8791/tests/extension/prueba-dom.html"));
