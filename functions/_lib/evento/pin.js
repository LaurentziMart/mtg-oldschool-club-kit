// PIN de acceso de los participantes.
//
// DECISION DE SEGURIDAD, documentada porque se desvia del encargo:
//
// El encargo pide Argon2id. El runtime de Cloudflare Workers no lo ofrece de
// forma nativa y una implementacion en JavaScript puro no cabe en el limite de
// 10 ms de CPU por peticion del plan gratuito.
//
// Ademas, un PIN de seis cifras solo tiene 10^6 combinaciones: subir las
// iteraciones apenas cambia nada frente a un atacante con GPU que haya
// conseguido la base de datos. Lo que si cambia el problema es un PEPPER
// guardado como secreto cifrado FUERA de la base de datos:
//
//   hash = PBKDF2-SHA256( HMAC-SHA256(pepper, pin), sal, iteraciones )
//
// Si se filtrara la base de datos pero no el pepper, la fuerza bruta es
// inviable. Si se filtraran ambos, las iteraciones aportan un freno modesto.
// El coste en CPU del pepper es practicamente cero.
//
// La defensa real contra el ataque en linea es la limitacion de intentos con
// bloqueo incremental, implementada en sesion.js.
//
// Medido en el equipo de desarrollo: 50 000 iteraciones ~5,4 ms;
// 100 000 ~10,5 ms (ya excede el limite). De ahi el valor elegido.

export const ITERACIONES_PIN = 50000;
export const LONGITUD_PIN = 6;

const codificador = new TextEncoder();

function base64(bytes) {
  let bin = "";
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin);
}

function desdeBase64(texto) {
  const bin = atob(texto);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// Patrones que no deben salir nunca aunque el azar los produzca: son los
// primeros que probaria cualquiera.
function esDebil(pin) {
  if (/^(\d)\1{5}$/.test(pin)) return true; // 000000, 111111...
  const digitos = pin.split("").map(Number);
  const ascendente = digitos.every((d, i) => i === 0 || d === (digitos[i - 1] + 1) % 10);
  const descendente = digitos.every((d, i) => i === 0 || d === (digitos[i - 1] + 9) % 10);
  if (ascendente || descendente) return true;
  if (/^(\d{2})\1{2}$/.test(pin)) return true; // 121212
  if (/^(\d{3})\1$/.test(pin)) return true; // 123123
  return false;
}

/**
 * Genera un PIN de seis cifras con aleatoriedad criptografica.
 * Rechaza secuencias y repeticiones evidentes.
 */
export function generarPin() {
  for (let intento = 0; intento < 50; intento++) {
    const bytes = crypto.getRandomValues(new Uint32Array(LONGITUD_PIN));
    // Modulo 10 sobre un uint32 introduce un sesgo despreciable (2^32 no es
    // multiplo de 10), pero se descarta el rango final para eliminarlo.
    let pin = "";
    let valido = true;
    for (const b of bytes) {
      const limite = Math.floor(4294967296 / 10) * 10;
      if (b >= limite) {
        valido = false;
        break;
      }
      pin += String(b % 10);
    }
    if (!valido) continue;
    if (!esDebil(pin)) return pin;
  }
  throw new Error("No se pudo generar un PIN valido");
}

async function aplicarPepper(pin, pepper) {
  if (!pepper) throw new Error("Falta EVENTO_PIN_PEPPER");
  const clave = await crypto.subtle.importKey(
    "raw",
    codificador.encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", clave, codificador.encode(String(pin))));
}

/**
 * Calcula el hash de un PIN. Nunca se guarda el PIN en claro.
 * @returns {{hash, sal, iteraciones, version}}
 */
export async function hashearPin(pin, pepper, opciones = {}) {
  const iteraciones = opciones.iteraciones || ITERACIONES_PIN;
  const sal = opciones.sal ? desdeBase64(opciones.sal) : crypto.getRandomValues(new Uint8Array(16));

  const conPepper = await aplicarPepper(pin, pepper);
  const clave = await crypto.subtle.importKey("raw", conPepper, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: iteraciones },
    clave,
    256
  );

  return {
    hash: base64(bits),
    sal: base64(sal),
    iteraciones,
    version: 1,
  };
}

/**
 * Verifica un PIN contra el hash guardado, en tiempo constante.
 */
export async function verificarPin(pin, guardado, pepper) {
  if (!guardado || !guardado.hash || !guardado.sal) return false;
  if (!/^\d{6}$/.test(String(pin || ""))) return false;

  const calculado = await hashearPin(pin, pepper, {
    sal: guardado.sal,
    iteraciones: guardado.iteraciones || ITERACIONES_PIN,
  });
  return comparacionConstante(calculado.hash, guardado.hash);
}

// Comparacion sin fugas de tiempo.
export function comparacionConstante(a, b) {
  const x = String(a);
  const y = String(b);
  if (x.length !== y.length) return false;
  let salida = 0;
  for (let i = 0; i < x.length; i++) salida |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return salida === 0;
}
