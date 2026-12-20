"""Generador de retratos de Shandalar para los eventos del Oraculo del Norte.

Reclama en la web del club los retratos pendientes, los pinta con ComfyUI y
sube el resultado. Cada retrato mezcla dos imagenes de referencia: la foto del
jugador (su cara) y la ilustracion de la carta de su personaje del quiz (el
estilo). El modelo es FLUX.2 [klein] 4B, con el flujo de edicion con varias
referencias que trae ComfyUI.

No abre ningun puerto: solo hace peticiones HTTPS hacia la web del club, HTTPS
a Scryfall para las ilustraciones y HTTP a ComfyUI en este mismo equipo.

Uso, con el Python de ComfyUI (ya trae Pillow):

    C:\\ai\\ComfyUI\\venv\\Scripts\\python.exe agente.py
    ... agente.py --una-vez          reclama como mucho un retrato y termina
    ... agente.py --simulado         sin ComfyUI: montaje de prueba con Pillow
    ... agente.py --comprobar        dice si ComfyUI tiene los modelos y sale
    ... agente.py --config otra.json

Los mensajes de este programa van sin tildes a proposito: la consola de Windows
no siempre las muestra bien.
"""

import argparse
import base64
import hashlib
import io
import json
import os
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

VERSION = "0.1.0"
WORKFLOW = "retrato_flux2_klein_v1"
AQUI = os.path.dirname(os.path.abspath(__file__))
PREFIJO_ARTE = "https://cards.scryfall.io/"
SUBCARPETA = "oraculo"
# Segundos entre latidos cuando no hay retratos que pintar (el panel lo da por
# desconectado a los 120 s sin noticias).
ESPERA_SIN_TRABAJO = 60

MODELOS_POR_DEFECTO = {
    "unet": "flux-2-klein-4b-fp8.safetensors",
    "clip": "qwen_3_4b.safetensors",
    "vae": "flux2-vae.safetensors",
}


def registrar(texto):
    print(time.strftime("%H:%M:%S"), texto, flush=True)


# ---------------------------------------------------------------------------
#  Configuracion
# ---------------------------------------------------------------------------

def cargar_config(ruta):
    if not os.path.exists(ruta):
        raise SystemExit(
            "No encuentro %s. Copia config.ejemplo.json como config.local.json y pega la web "
            "y el codigo que da la mesa de control (pestana Retratos, Vincular generador)." % ruta
        )
    with open(ruta, "r", encoding="utf-8") as f:
        c = json.load(f)
    servidor = str(c.get("servidor", "")).rstrip("/")
    if not servidor.startswith("https://") and not servidor.startswith("http://127.0.0.1") and not servidor.startswith("http://localhost"):
        raise SystemExit("La web del club debe empezar por https:// (o ser http://127.0.0.1 para pruebas).")
    codigo = str(c.get("codigo", ""))
    if len(codigo) != 43:
        raise SystemExit("El codigo del generador no parece valido: copialo otra vez desde la mesa de control.")
    modelos = dict(MODELOS_POR_DEFECTO)
    modelos.update(c.get("modelos") or {})
    return {
        "servidor": servidor,
        "codigo": codigo,
        "comfyui": str(c.get("comfyui", "http://127.0.0.1:8188")).rstrip("/"),
        "carpeta_comfyui": c.get("carpeta_comfyui") or "",
        "modelos": modelos,
        "pasos": int(c.get("pasos", 8)),   # 4 era lo minimo del modelo y salian caras dobles
        "calidad_jpeg": int(c.get("calidad_jpeg", 90)),
        "agente_id": str(c.get("agente_id") or socket.gethostname())[:60],
    }


# ---------------------------------------------------------------------------
#  HTTP
# ---------------------------------------------------------------------------

class ErrorHttp(Exception):
    def __init__(self, estado, texto):
        super().__init__("HTTP %s: %s" % (estado, texto[:300]))
        self.estado = estado
        self.texto = texto


def peticion(metodo, url, cuerpo=None, cabeceras=None, limite=30):
    datos = cuerpo
    cab = dict(cabeceras or {})
    if isinstance(cuerpo, (dict, list)):
        datos = json.dumps(cuerpo).encode("utf-8")
        cab.setdefault("Content-Type", "application/json")
    cab.setdefault("User-Agent", "OraculoDelNorte-retratos/%s" % VERSION)
    req = urllib.request.Request(url, data=datos, method=metodo, headers=cab)
    try:
        with urllib.request.urlopen(req, timeout=limite) as r:
            return r.status, dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        cuerpo_error = e.read().decode("utf-8", "replace")
        try:
            mensaje = json.loads(cuerpo_error).get("error") or cuerpo_error
        except ValueError:
            mensaje = cuerpo_error
        raise ErrorHttp(e.code, str(mensaje))


class Servidor:
    """La web del club."""

    def __init__(self, config):
        self.base = config["servidor"]
        self.cab = {"Authorization": "Bearer " + config["codigo"]}
        self.agente_id = config["agente_id"]

    def _json(self, metodo, ruta, cuerpo=None, limite=30):
        _, _, datos = peticion(metodo, self.base + ruta, cuerpo if cuerpo is not None else {}, self.cab, limite)
        return json.loads(datos.decode("utf-8") or "{}")

    def latido(self, estado):
        return self._json("POST", "/api/evento/generador/latido", estado)

    def reclamar(self):
        return self._json("POST", "/api/evento/generador/trabajos/reclamar", {"agente_id": self.agente_id}).get("trabajo")

    def foto(self, trabajo):
        ruta = trabajo["retrato"]["foto_url"]
        if not ruta.startswith("/api/evento/generador/trabajos/"):
            raise ValueError("Ruta de foto inesperada")
        _, cab, datos = peticion("GET", self.base + ruta, None, self.cab, 60)
        return datos

    def renovar(self, trabajo):
        return self._json("POST", "/api/evento/generador/trabajos/%s/latido" % urllib.parse.quote(trabajo["id"]))

    def resultado(self, trabajo, jpeg, informe):
        cab = dict(self.cab)
        cab["Content-Type"] = "image/jpeg"
        cab["X-Informe"] = base64.urlsafe_b64encode(json.dumps(informe).encode("utf-8")).decode("ascii").rstrip("=")
        _, _, datos = peticion("POST", self.base + "/api/evento/generador/trabajos/%s/resultado" % urllib.parse.quote(trabajo["id"]), jpeg, cab, 120)
        return json.loads(datos.decode("utf-8") or "{}")

    def fallo(self, trabajo, error, reintentable):
        return self._json(
            "POST",
            "/api/evento/generador/trabajos/%s/fallo" % urllib.parse.quote(trabajo["id"]),
            {"error": str(error)[:480], "reintentable": bool(reintentable)},
        )


# ---------------------------------------------------------------------------
#  ComfyUI
# ---------------------------------------------------------------------------

class ErrorComfy(Exception):
    def __init__(self, texto, reintentable=True):
        super().__init__(texto)
        self.reintentable = reintentable


def opciones_de_combo(info, nodo, entrada):
    """Nombres que ofrece un desplegable de /object_info (formato clasico o nuevo)."""
    try:
        valor = info[nodo]["input"]["required"][entrada]
    except (KeyError, TypeError):
        return []
    if isinstance(valor, list) and valor and isinstance(valor[0], list):
        return valor[0]
    if isinstance(valor, list) and len(valor) > 1 and isinstance(valor[1], dict):
        return valor[1].get("options", [])
    return []


class ComfyUI:
    def __init__(self, config):
        self.base = config["comfyui"]
        self.modelos = config["modelos"]
        self.carpeta = config["carpeta_comfyui"]
        self.cliente = str(uuid.uuid4())

    def estado(self):
        """('listo' | 'sin_modelos' | 'caido', faltan, detalle)."""
        try:
            peticion("GET", self.base + "/system_stats", limite=5)
        except Exception as e:  # noqa: BLE001 - cualquier fallo es "no responde"
            return "caido", [], "ComfyUI no responde en %s (%s)" % (self.base, type(e).__name__)
        faltan = []
        for nodo, entrada, clave, carpeta in (
            ("UNETLoader", "unet_name", "unet", "diffusion_models"),
            ("CLIPLoader", "clip_name", "clip", "text_encoders"),
            ("VAELoader", "vae_name", "vae", "vae"),
        ):
            try:
                _, _, datos = peticion("GET", self.base + "/object_info/" + nodo, limite=15)
                disponibles = opciones_de_combo(json.loads(datos.decode("utf-8")), nodo, entrada)
            except Exception:  # noqa: BLE001
                disponibles = []
            if self.modelos[clave] not in disponibles:
                faltan.append("%s/%s" % (carpeta, self.modelos[clave]))
        return ("sin_modelos" if faltan else "listo"), faltan, None

    def subir_imagen(self, contenido, nombre):
        frontera = "----oraculo" + uuid.uuid4().hex
        partes = []
        for campo, valor in (("type", "input"), ("subfolder", SUBCARPETA), ("overwrite", "true")):
            partes.append(("--%s\r\nContent-Disposition: form-data; name=\"%s\"\r\n\r\n%s\r\n" % (frontera, campo, valor)).encode("utf-8"))
        partes.append(
            ("--%s\r\nContent-Disposition: form-data; name=\"image\"; filename=\"%s\"\r\nContent-Type: image/jpeg\r\n\r\n" % (frontera, nombre)).encode("utf-8")
        )
        partes.append(contenido)
        partes.append(("\r\n--%s--\r\n" % frontera).encode("utf-8"))
        _, _, datos = peticion(
            "POST", self.base + "/upload/image", b"".join(partes), {"Content-Type": "multipart/form-data; boundary=" + frontera}, 60
        )
        r = json.loads(datos.decode("utf-8"))
        return (r.get("subfolder") + "/" if r.get("subfolder") else "") + r["name"]

    def pintar(self, flujo, renovar, limite_s=600):
        try:
            _, _, datos = peticion("POST", self.base + "/prompt", {"prompt": flujo, "client_id": self.cliente}, limite=30)
        except ErrorHttp as e:
            # 400: el flujo no valida (falta un modelo o un nodo). Reintentar no lo arregla.
            raise ErrorComfy("ComfyUI rechazo el flujo: %s" % e.texto[:300], reintentable=e.estado >= 500)
        except (urllib.error.URLError, OSError) as e:
            raise ErrorComfy("ComfyUI no responde: %s" % e)
        prompt_id = json.loads(datos.decode("utf-8"))["prompt_id"]
        inicio = time.time()
        ultimo_latido = inicio
        while True:
            if time.time() - inicio > limite_s:
                raise ErrorComfy("ComfyUI tardo mas de %d s" % limite_s)
            if time.time() - ultimo_latido > 45:
                ultimo_latido = time.time()
                if not renovar():
                    raise ErrorComfy("El retrato ya no hace falta (cancelado en la web)", reintentable=False)
            try:
                _, _, datos = peticion("GET", self.base + "/history/" + prompt_id, limite=15)
            except (urllib.error.URLError, OSError, ErrorHttp) as e:
                raise ErrorComfy("Se perdio la conexion con ComfyUI: %s" % e)
            historia = json.loads(datos.decode("utf-8")).get(prompt_id)
            if historia:
                estado = historia.get("status") or {}
                if estado.get("status_str") == "error":
                    raise ErrorComfy("ComfyUI fallo al pintar: %s" % mensaje_de_error(estado), reintentable=True)
                for salida in (historia.get("outputs") or {}).values():
                    for imagen in salida.get("images") or []:
                        return imagen
                if estado.get("completed"):
                    raise ErrorComfy("ComfyUI termino sin devolver ninguna imagen")
            time.sleep(1.0)

    def descargar(self, imagen):
        consulta = urllib.parse.urlencode({"filename": imagen["filename"], "subfolder": imagen.get("subfolder", ""), "type": imagen.get("type", "temp")})
        _, _, datos = peticion("GET", self.base + "/view?" + consulta, limite=60)
        return datos

    def borrar(self, rutas):
        """Borra las fotos subidas y la imagen temporal: son datos personales."""
        if not self.carpeta or not os.path.isdir(self.carpeta):
            return
        for tipo, relativa in rutas:
            ruta = os.path.normpath(os.path.join(self.carpeta, tipo, relativa))
            if not ruta.startswith(os.path.normpath(os.path.join(self.carpeta, tipo)) + os.sep):
                continue
            try:
                os.remove(ruta)
            except OSError:
                pass


def mensaje_de_error(estado):
    for mensaje in estado.get("messages") or []:
        if isinstance(mensaje, list) and len(mensaje) > 1 and mensaje[0] == "execution_error":
            datos = mensaje[1] or {}
            return "%s: %s" % (datos.get("exception_type", "error"), str(datos.get("exception_message", ""))[:250])
    return "error sin detalle"


def flujo_retrato(foto, arte, prompt, semilla, ancho, alto, modelos, pasos):
    """Flujo de API de ComfyUI: edicion de FLUX.2 [klein] con dos referencias.

    Es el de la plantilla oficial "Image Edit (Flux.2 Klein 4B Distilled)" con
    dos imagenes, desplegado nodo a nodo, pero con tamano de salida fijo y
    PreviewImage (carpeta temporal) en vez de SaveImage.
    """
    escala = {"upscale_method": "lanczos", "megapixels": 1.0, "resolution_steps": 1}
    return {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": modelos["unet"], "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": modelos["clip"], "type": "flux2", "device": "default"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": modelos["vae"]}},
        "4": {"class_type": "LoadImage", "inputs": {"image": foto}},
        "5": {"class_type": "LoadImage", "inputs": {"image": arte}},
        "6": {"class_type": "ImageScaleToTotalPixels", "inputs": dict(escala, image=["4", 0])},
        "7": {"class_type": "ImageScaleToTotalPixels", "inputs": dict(escala, image=["5", 0])},
        "8": {"class_type": "CLIPTextEncode", "inputs": {"clip": ["2", 0], "text": prompt}},
        "9": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["8", 0]}},
        "10": {"class_type": "VAEEncode", "inputs": {"pixels": ["6", 0], "vae": ["3", 0]}},
        "11": {"class_type": "VAEEncode", "inputs": {"pixels": ["7", 0], "vae": ["3", 0]}},
        # Imagen 1 (la foto) y despues imagen 2 (la carta), en el positivo y en el negativo.
        "12": {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["8", 0], "latent": ["10", 0]}},
        "13": {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["9", 0], "latent": ["10", 0]}},
        "14": {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["12", 0], "latent": ["11", 0]}},
        "15": {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["13", 0], "latent": ["11", 0]}},
        "16": {"class_type": "CFGGuider", "inputs": {"model": ["1", 0], "positive": ["14", 0], "negative": ["15", 0], "cfg": 1.0}},
        "17": {"class_type": "RandomNoise", "inputs": {"noise_seed": int(semilla)}},
        "18": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
        "19": {"class_type": "Flux2Scheduler", "inputs": {"steps": int(pasos), "width": int(ancho), "height": int(alto)}},
        "20": {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": int(ancho), "height": int(alto), "batch_size": 1}},
        "21": {
            "class_type": "SamplerCustomAdvanced",
            "inputs": {"noise": ["17", 0], "guider": ["16", 0], "sampler": ["18", 0], "sigmas": ["19", 0], "latent_image": ["20", 0]},
        },
        "22": {"class_type": "VAEDecode", "inputs": {"samples": ["21", 0], "vae": ["3", 0]}},
        "23": {"class_type": "PreviewImage", "inputs": {"images": ["22", 0]}},
    }


# ---------------------------------------------------------------------------
#  Imagenes
# ---------------------------------------------------------------------------

def descargar_arte(url):
    """Ilustracion de la carta desde Scryfall, guardada en cache/ (es la misma para muchos jugadores)."""
    if not url or not url.startswith(PREFIJO_ARTE):
        raise ValueError("La ilustracion no viene de Scryfall")
    carpeta = os.path.join(AQUI, "cache", "arte")
    os.makedirs(carpeta, exist_ok=True)
    ruta = os.path.join(carpeta, hashlib.sha1(url.encode("utf-8")).hexdigest() + ".jpg")
    if os.path.exists(ruta) and os.path.getsize(ruta) > 0:
        with open(ruta, "rb") as f:
            return f.read()
    _, _, datos = peticion("GET", url, None, {"Accept": "image/*"}, 60)
    with open(ruta, "wb") as f:
        f.write(datos)
    time.sleep(0.1)  # Scryfall pide no machacar su servidor
    return datos


def a_jpeg(contenido, calidad, lado_maximo=1536):
    from PIL import Image  # Pillow viene con ComfyUI

    imagen = Image.open(io.BytesIO(contenido))
    imagen = imagen.convert("RGB")
    if max(imagen.size) > lado_maximo:
        imagen.thumbnail((lado_maximo, lado_maximo), Image.LANCZOS)
    salida = io.BytesIO()
    # Sin EXIF: la web rechaza imagenes con metadatos.
    imagen.save(salida, "JPEG", quality=calidad, optimize=True, progressive=True)
    return salida.getvalue()


def pintar_simulado(foto, arte, ancho, alto, calidad):
    """Montaje de PRUEBA sin IA: la ilustracion de fondo y la foto en un medallon."""
    from PIL import Image, ImageDraw, ImageOps

    fondo = ImageOps.fit(Image.open(io.BytesIO(arte)).convert("RGB"), (ancho, alto), Image.LANCZOS)
    fondo = Image.blend(fondo, Image.new("RGB", fondo.size, (40, 26, 12)), 0.35)
    lado = int(min(ancho, alto) * 0.62)
    cara = ImageOps.fit(ImageOps.exif_transpose(Image.open(io.BytesIO(foto))).convert("RGB"), (lado, lado), Image.LANCZOS)
    mascara = Image.new("L", (lado, lado), 0)
    ImageDraw.Draw(mascara).ellipse((0, 0, lado - 1, lado - 1), fill=255)
    x = (ancho - lado) // 2
    y = (alto - lado) // 2
    dibujo = ImageDraw.Draw(fondo)
    grosor = max(6, lado // 40)
    dibujo.ellipse((x - grosor, y - grosor, x + lado + grosor, y + lado + grosor), fill=(214, 176, 96))
    fondo.paste(cara, (x, y), mascara)
    dibujo.rectangle((0, alto - 44, ancho, alto), fill=(20, 12, 8))
    dibujo.text((16, alto - 32), "MODO SIMULADO - retrato de prueba sin IA", fill=(240, 211, 140))
    return a_jpeg(_png(fondo), calidad)


def _png(imagen):
    salida = io.BytesIO()
    imagen.save(salida, "PNG")
    return salida.getvalue()


# ---------------------------------------------------------------------------
#  Un retrato
# ---------------------------------------------------------------------------

def procesar(trabajo, servidor, comfy, config, simulado):
    r = trabajo["retrato"]
    registrar("Retrato %s: %s (intento %s de %s)" % (trabajo["id"][:8], r.get("personaje"), trabajo.get("intentos"), trabajo.get("max_intentos")))
    inicio = time.time()
    subidas = []
    temporal = None

    def renovar():
        try:
            return bool(servidor.renovar(trabajo).get("ok"))
        except ErrorHttp as e:
            return e.estado >= 500
        except (urllib.error.URLError, OSError):
            return True  # sin red un momento: se sigue; el plazo es de 10 minutos

    try:
        try:
            foto = servidor.foto(trabajo)
        except ErrorHttp as e:
            if e.estado in (404, 409, 410):
                registrar("  La foto ya no esta disponible: se deja.")
                return
            raise
        arte = descargar_arte(r.get("arte_url"))

        if simulado:
            jpeg = pintar_simulado(foto, arte, int(r["ancho"]), int(r["alto"]), config["calidad_jpeg"])
            informe = {"workflow": "simulado", "simulado": True, "version": VERSION}
        else:
            nombre = "retrato-%s" % uuid.uuid4().hex[:12]
            ruta_foto = comfy.subir_imagen(a_jpeg(foto, 95, 1536), nombre + "-foto.jpg")
            ruta_arte = comfy.subir_imagen(a_jpeg(arte, 95, 1536), nombre + "-carta.jpg")
            subidas = [("input", ruta_foto), ("input", ruta_arte)]
            flujo = flujo_retrato(ruta_foto, ruta_arte, r["prompt"], r["semilla"], r["ancho"], r["alto"], config["modelos"], config["pasos"])
            imagen = comfy.pintar(flujo, renovar)
            temporal = (imagen.get("type", "temp"), os.path.join(imagen.get("subfolder", ""), imagen["filename"]))
            jpeg = a_jpeg(comfy.descargar(imagen), config["calidad_jpeg"])
            informe = {
                "workflow": WORKFLOW,
                "modelos": [config["modelos"]["unet"], config["modelos"]["clip"], config["modelos"]["vae"]],
                "pasos": config["pasos"],
                "semilla": r["semilla"],
                "version": VERSION,
            }
        informe["duracion_ms"] = int((time.time() - inicio) * 1000)

        respuesta = servidor.resultado(trabajo, jpeg, informe)
        publicacion = (respuesta.get("publicacion") or {})
        registrar("  Listo en %.1f s (%d KB). Grupo: %s" % (
            time.time() - inicio, len(jpeg) // 1024, "en cola" if publicacion.get("encolado") else (publicacion.get("motivo") or "no")))
    except ErrorComfy as e:
        registrar("  Fallo en ComfyUI: %s" % e)
        avisar_fallo(servidor, trabajo, e, e.reintentable)
    except ErrorHttp as e:
        registrar("  La web respondio %s: %s" % (e.estado, e.texto[:200]))
        if e.estado not in (401, 404, 409):
            avisar_fallo(servidor, trabajo, e, e.estado >= 500)
    except (urllib.error.URLError, OSError) as e:
        registrar("  Error de red: %s" % e)
        avisar_fallo(servidor, trabajo, e, True)
    except Exception as e:  # noqa: BLE001 - que un retrato roto no pare el generador
        registrar("  Error inesperado: %s: %s" % (type(e).__name__, e))
        avisar_fallo(servidor, trabajo, "%s: %s" % (type(e).__name__, e), False)
    finally:
        comfy.borrar(subidas + ([temporal] if temporal else []))


def avisar_fallo(servidor, trabajo, error, reintentable):
    try:
        servidor.fallo(trabajo, error, reintentable)
    except Exception as e:  # noqa: BLE001
        registrar("  Tampoco se pudo avisar del fallo (%s); el trabajo volvera a la cola al vencer su plazo." % e)


# ---------------------------------------------------------------------------
#  Bucle
# ---------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(description="Generador de retratos de Shandalar")
    parser.add_argument("--config", default=os.path.join(AQUI, "config.local.json"))
    parser.add_argument("--una-vez", action="store_true", help="reclama como mucho un retrato y termina")
    parser.add_argument("--simulado", action="store_true", help="sin ComfyUI: montajes de prueba con Pillow")
    parser.add_argument("--comprobar", action="store_true", help="comprueba ComfyUI y los modelos y termina")
    args = parser.parse_args()

    config = cargar_config(args.config)
    servidor = Servidor(config)
    comfy = ComfyUI(config)

    if args.comprobar:
        estado, faltan, detalle = comfy.estado()
        registrar("ComfyUI: %s" % estado)
        for f in faltan:
            registrar("  Falta models/%s" % f)
        if detalle:
            registrar("  " + detalle)
        return 0 if estado == "listo" else 1

    registrar("Generador de retratos %s contra %s%s" % (VERSION, config["servidor"], " (MODO SIMULADO)" if args.simulado else ""))
    # Los pasos se leen al arrancar: asi se ve de un vistazo si el reinicio ha
    # cogido el config nuevo (con 4 salian caras dobles; ahora son 8).
    registrar("Pasos por retrato: %d · modelo %s" % (config["pasos"], config["modelos"]["unet"]))
    avisado = None
    while True:
        hubo_trabajo = False
        try:
            if args.simulado:
                estado, faltan, detalle = "simulado", [], None
            else:
                estado, faltan, detalle = comfy.estado()
            if estado != avisado:
                registrar("ComfyUI: %s%s" % (estado, (" - faltan " + ", ".join(faltan)) if faltan else (" - " + detalle if detalle else "")))
                avisado = estado
            latido = servidor.latido({"comfyui": estado, "version": VERSION, "faltan": faltan, "detalle": detalle})
            activos = (latido.get("config") or {}).get("activos", True)
            if estado in ("listo", "simulado") and activos and latido.get("pendientes", 0) > 0:
                trabajo = servidor.reclamar()
                if trabajo:
                    hubo_trabajo = True
                    procesar(trabajo, servidor, comfy, config, args.simulado)
        except ErrorHttp as e:
            registrar("La web respondio %s: %s" % (e.estado, e.texto[:200]))
            if e.estado == 401:
                registrar("Revisa el codigo en config.local.json (se invalida al generar uno nuevo).")
        except (urllib.error.URLError, OSError) as e:
            registrar("Sin conexion con la web del club: %s" % e)
        if args.una_vez:
            return 0
        try:
            # Sin trabajo, cada 60 s: corre todo el dia y cada latido cuenta en el
            # cupo diario de Cloudflare (docs/LIMITES-Y-RENDIMIENTO.md).
            time.sleep(2 if hubo_trabajo else ESPERA_SIN_TRABAJO)
        except KeyboardInterrupt:
            registrar("Hasta luego.")
            return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        registrar("Hasta luego.")
