// Servidor local accesible desde los moviles de la misma red Wi-Fi.
//
//   npm.cmd run dev:lan
//
// - Escucha en todas las interfaces (no solo en 127.0.0.1).
// - Detecta la IP del portatil en la red local y se la pasa al servidor como
//   EVT_URL_PUBLICA, para que los QR de los jugadores apunten a ella.
// - En los enlaces usa un NOMBRE (192-168-0-119.nip.io) en vez de la IP:
//   WhatsApp no convierte en enlace pulsable una direccion con IP. nip.io es
//   un DNS publico que responde con la IP que lleva en el nombre, asi que el
//   movil llega igual al portatil por la Wi-Fi. Si este equipo no lo resuelve
//   (algunos routers bloquean esas respuestas), se vuelve a la IP.
// - El organizador sigue entrando por http://127.0.0.1:8788 en el portatil: la
//   cookie de sesion es Secure y el navegador solo la admite en localhost o
//   con https.
//
// Solo para pruebas en local. No toca produccion.

import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";

const PUERTO = Number(process.env.PUERTO) || 8788;

// Adaptadores virtuales (VirtualBox, VMware, Hyper-V, WSL...) tienen IPs
// privadas a las que un movil no llega: se descartan por nombre.
const VIRTUALES = /virtualbox|vmware|vethernet|hyper-v|wsl|docker|loopback|bluetooth|tailscale|zerotier/i;

function ipDeRedLocal() {
  const candidatas = [];
  for (const [nombre, direcciones] of Object.entries(networkInterfaces())) {
    for (const d of direcciones || []) {
      if (d.family !== "IPv4" || d.internal) continue;
      if (!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(d.address)) continue;
      candidatas.push({ nombre, ip: d.address, virtual: VIRTUALES.test(nombre) });
    }
  }
  // Primero la Wi-Fi, luego cualquier otra real, y solo al final las virtuales.
  const orden = (c) => (/wi-?fi|wlan|inal/i.test(c.nombre) ? 0 : 1) + (c.virtual ? 2 : 0);
  return candidatas.sort((a, b) => orden(a) - orden(b));
}

const candidatas = ipDeRedLocal();
const elegida = process.env.IP_LAN || (candidatas[0] && candidatas[0].ip);
if (!elegida) {
  console.error("No encuentro una IP de red local. Conecta el portatil a la Wi-Fi o indica IP_LAN.");
  process.exit(1);
}

// Nombre en nip.io que apunta a la IP, solo si este equipo lo resuelve a esa
// misma IP (con un limite de tiempo por si no hay Internet).
async function nombreParaEnlaces(ip) {
  if (process.env.ENLACES_CON_IP) return null;
  const nombre = `${ip.replace(/\./g, "-")}.nip.io`;
  const limite = new Promise((resolver) => setTimeout(() => resolver(null), 4000));
  const consulta = lookup(nombre, { family: 4 }).then((r) => (r.address === ip ? nombre : null), () => null);
  return Promise.race([consulta, limite]);
}

const nombre = await nombreParaEnlaces(elegida);
const publica = `http://${nombre || elegida}:${PUERTO}`;
console.log("");
console.log("  Organizador (en este portatil):  http://127.0.0.1:" + PUERTO + "/admin/evento/");
console.log("  Moviles (misma Wi-Fi):           " + publica + "/evento/");
if (nombre) {
  console.log(`  (${nombre} apunta a ${elegida}: asi WhatsApp muestra los enlaces como pulsables)`);
} else {
  console.log("  AVISO: los enlaces van con la IP y WhatsApp NO los mostrara como pulsables.");
  console.log("  El QR funciona igual. Para enlaces pulsables hace falta que nip.io resuelva en esta red.");
}
if (candidatas.length > 1) {
  console.log("  Otras IP detectadas: " + candidatas.filter((c) => c.ip !== elegida).map((c) => `${c.ip} (${c.nombre})`).join(", "));
  console.log("  Si los moviles no llegan, repite con otra:  set IP_LAN=... y vuelve a lanzarlo");
}
console.log("  Si Windows pregunta por el firewall, permite el acceso en redes privadas.");
console.log("");

const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const hijo = spawn(
  process.execPath,
  [wrangler, "pages", "dev", "public", "--ip", "0.0.0.0", "--port", String(PUERTO), "--binding", `EVT_URL_PUBLICA=${publica}`],
  { stdio: "inherit", cwd: fileURLToPath(new URL("..", import.meta.url)) }
);
hijo.on("exit", (codigo) => process.exit(codigo ?? 0));
for (const senal of ["SIGINT", "SIGTERM"]) process.on(senal, () => hijo.kill(senal));
