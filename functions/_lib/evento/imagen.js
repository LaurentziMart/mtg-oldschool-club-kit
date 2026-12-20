// Validacion del contenido REAL de una imagen subida.
//
// No basta con fiarse del Content-Type ni de la extension: se comprueban los
// bytes magicos y, en JPEG, se leen las dimensiones de la cabecera SOF sin
// decodificar la imagen (en Workers no hay librerias de imagen y decodificar
// consumiria CPU que no tenemos).
//
// El movil ya entrega la foto como JPEG reescalado y orientado, porque la pasa
// por un canvas antes de subirla. Aqui se comprueba igualmente, y ademas se le
// quitan los metadatos (ver limpiarJpeg): el Safari del iPhone escribe un Exif
// propio al exportar el lienzo.

export const MAX_BYTES = 1.5 * 1024 * 1024; // muy por debajo del limite por fila de D1
export const MAX_LADO = 2048;
export const MIN_LADO = 240;

export function tipoPorBytes(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  return null;
}

/**
 * Dimensiones de un JPEG leyendo el marcador SOF. Devuelve null si la
 * estructura no es valida, lo que tambien sirve para rechazar ficheros
 * corruptos o que solo empiezan como un JPEG.
 */
export function dimensionesJpeg(bytes) {
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marcador = bytes[i + 1];
    // Marcadores sin longitud.
    if (marcador === 0xd8 || marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) {
      i += 2;
      continue;
    }
    const longitud = (bytes[i + 2] << 8) | bytes[i + 3];
    if (longitud < 2) return null;
    // SOF0..SOF15 salvo DHT (C4), JPG (C8) y DAC (CC).
    const esSof = marcador >= 0xc0 && marcador <= 0xcf && marcador !== 0xc4 && marcador !== 0xc8 && marcador !== 0xcc;
    if (esSof) {
      const alto = (bytes[i + 5] << 8) | bytes[i + 6];
      const ancho = (bytes[i + 7] << 8) | bytes[i + 8];
      if (!ancho || !alto) return null;
      return { ancho, alto };
    }
    i += 2 + longitud;
  }
  return null;
}

// Presencia de metadatos EXIF/XMP (segmento APP1).
export function tieneExif(bytes) {
  let i = 2;
  while (i + 4 < bytes.length && bytes[i] === 0xff) {
    const marcador = bytes[i + 1];
    if (marcador === 0xda) return false; // empieza la imagen: ya no hay cabeceras
    const longitud = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marcador === 0xe1) return true;
    i += 2 + longitud;
  }
  return false;
}

// Segmentos de cabecera que SE QUEDAN: JFIF (APP0), el perfil de color ICC
// (APP2) y el de Adobe (APP14). Dicen como se ven los colores, no de donde
// sale la foto.
const CABECERAS_QUE_SE_QUEDAN = new Set([0xe0, 0xe2, 0xee]);

/**
 * Quita los metadatos de un JPEG sin tocar la imagen: Exif y XMP (APP1, donde
 * van la ubicacion, el modelo del movil y la miniatura), IPTC/Photoshop
 * (APP13), comentarios (COM) y el resto de APPn. Solo se copian trozos de
 * bytes: no se decodifica nada, asi que apenas gasta CPU.
 *
 * Antes la foto con metadatos se rechazaba, pero el Safari del iPhone escribe
 * un Exif propio al exportar el lienzo y dejaba a los iPhone sin poder subir
 * ninguna foto. Quitarlos aqui cumple lo mismo (no se guarda ni un dato del
 * dispositivo) sin cerrarle la puerta a nadie.
 *
 * @returns los bytes limpios, o null si la estructura no se entiende.
 */
export function limpiarJpeg(bytes) {
  const trozos = [bytes.subarray(0, 2)];
  let quitados = 0;
  let i = 2;

  while (i + 1 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marcador = bytes[i + 1];
    // Relleno entre segmentos: 0xff repetido.
    if (marcador === 0xff) {
      i += 1;
      continue;
    }
    // Marcadores sin longitud.
    if (marcador === 0xd8 || marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) {
      trozos.push(bytes.subarray(i, i + 2));
      i += 2;
      continue;
    }
    // SOS: a partir de aqui van los datos de la imagen, que se copian tal cual.
    if (marcador === 0xda) {
      trozos.push(bytes.subarray(i));
      if (quitados === 0) return bytes;
      const salida = new Uint8Array(trozos.reduce((n, t) => n + t.length, 0));
      let p = 0;
      for (const t of trozos) {
        salida.set(t, p);
        p += t.length;
      }
      return salida;
    }
    if (i + 4 > bytes.length) return null;
    const longitud = (bytes[i + 2] << 8) | bytes[i + 3];
    if (longitud < 2 || i + 2 + longitud > bytes.length) return null;
    const esMetadato = (marcador >= 0xe0 && marcador <= 0xef && !CABECERAS_QUE_SE_QUEDAN.has(marcador)) || marcador === 0xfe;
    if (esMetadato) quitados++;
    else trozos.push(bytes.subarray(i, i + 2 + longitud));
    i += 2 + longitud;
  }
  // Un JPEG siempre llega hasta el comienzo de la imagen (SOS).
  return null;
}

export function validarFoto(bytes) {
  if (!bytes || bytes.length === 0) return { valida: false, error: "No se recibio ninguna imagen" };
  if (bytes.length > MAX_BYTES) return { valida: false, error: "La foto pesa demasiado (maximo 1,5 MB)" };

  const tipo = tipoPorBytes(bytes);
  if (tipo !== "image/jpeg") {
    return { valida: false, error: "La foto debe llegar como JPEG. Vuelve a hacerla desde el panel." };
  }

  const dim = dimensionesJpeg(bytes);
  if (!dim) return { valida: false, error: "La imagen esta danada o no es un JPEG valido" };
  if (dim.ancho > MAX_LADO || dim.alto > MAX_LADO) {
    return { valida: false, error: `La foto es demasiado grande (maximo ${MAX_LADO} px por lado)` };
  }
  if (dim.ancho < MIN_LADO || dim.alto < MIN_LADO) {
    return { valida: false, error: "La foto es demasiado pequena para reconocer una cara" };
  }
  // Los metadatos no se rechazan: se quitan. Quien llama guarda `bytes`, que
  // son los limpios (los mismos si la foto no traia ninguno).
  const limpios = limpiarJpeg(bytes);
  if (!limpios) return { valida: false, error: "La imagen esta danada o no es un JPEG valido" };

  return { valida: true, tipo, ...dim, bytes: limpios, metadatos_quitados: limpios !== bytes };
}

export async function sha256Hex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  let hex = "";
  for (const b of digest) hex += b.toString(16).padStart(2, "0");
  return hex;
}
