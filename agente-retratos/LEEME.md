# Generador de retratos de Shandalar

Programa para el portátil con la GPU. Pinta el **retrato de Shandalar** de cada jugador: su foto convertida en la criatura que le ha tocado en el quiz, con el estilo de la ilustración de esa carta. Lo pide la web del club al terminar el quiz; este programa lo reclama, lo pinta con ComfyUI y lo sube.

- No abre puertos: solo pregunta a la web del club (HTTPS), descarga ilustraciones de Scryfall y habla con ComfyUI en este mismo equipo.
- La foto del jugador solo pasa por aquí mientras se pinta: se borra de las carpetas de ComfyUI al terminar (si `carpeta_comfyui` está bien puesta).
- Si se cierra a mitad, el retrato vuelve a la cola y se pinta al volver a abrirlo.

## Modelo

**FLUX.2 [klein] 4B** (Black Forest Labs, licencia Apache 2.0), con la edición con varias imágenes de referencia que trae ComfyUI: imagen 1 = la foto (la cara), imagen 2 = la ilustración de la carta (el estilo). Es el flujo de la plantilla oficial «Image Edit (Flux.2 Klein 4B Distilled)», en 4 pasos.

Ficheros que necesita ComfyUI (unos 11,6 GB en total):

| Carpeta de `C:\ai\ComfyUI\models\` | Fichero | Tamaño | Origen |
| --- | --- | --- | --- |
| `diffusion_models` | `flux-2-klein-4b-fp8.safetensors` | 3,79 GB | huggingface.co/black-forest-labs/FLUX.2-klein-4b-fp8 |
| `text_encoders` | `qwen_3_4b.safetensors` | 7,49 GB | huggingface.co/Comfy-Org/vae-text-encorder-for-flux-klein-4b (`split_files/text_encoders/`) |
| `vae` | `flux2-vae.safetensors` | 0,31 GB | huggingface.co/Comfy-Org/vae-text-encorder-for-flux-klein-4b (`split_files/vae/`) |

Los tres repositorios son Apache 2.0 y no piden iniciar sesión. La plantilla de ComfyUI enlaza el VAE desde `Comfy-Org/flux2-dev`, que tiene licencia no comercial; el del repositorio de klein 4B es el mismo fichero (mismo SHA-256, `868fe7b3…`).

Instalados y probados el 16-09-2026 en la RTX 5090 Laptop: **unos 11 s por retrato** (1024×1024, 4 pasos), 120–240 KB por JPEG y unos 12 GB de VRAM.

Para comprobar que están y que ComfyUI los ve (con ComfyUI arrancado):

```
C:\ai\ComfyUI\venv\Scripts\python.exe agente.py --comprobar
```

Si se cambia de modelo (por ejemplo, a FLUX.2 [klein] 9B, que tiene licencia no comercial), basta con poner sus nombres en `modelos` de `config.local.json`.

## Poner en marcha

1. Mesa de control → pestaña **Retratos** → **Vincular generador**.
2. Copia `config.ejemplo.json` como `config.local.json` y pega la **web del club** y el **código** (el código no se sube nunca al repositorio: está en `.gitignore`).
3. Arranca ComfyUI: `C:\ai\ComfyUI\start_comfyui.bat`.
4. Arranca el generador y déjalo abierto durante el evento:

```
C:\ai\ComfyUI\venv\Scripts\python.exe C:\ai\web_oraculo\agente-retratos\agente.py
```

La pestaña **Retratos** dice si el generador está conectado, si ComfyUI tiene los modelos y cómo va cada retrato.

## Opciones

| Opción | Para qué |
| --- | --- |
| `--comprobar` | Dice si ComfyUI responde y tiene los tres modelos, y sale |
| `--una-vez` | Reclama como mucho un retrato y termina |
| `--simulado` | Sin ComfyUI ni modelos: hace un **montaje de prueba** con Pillow (la ilustración de fondo y la foto en un medallón). Sirve para probar toda la cadena; la mesa de control lo marca como «modo simulado» |
| `--config ruta` | Otro fichero de configuración |

En `config.local.json`: `pasos` (4 para el modelo destilado), `calidad_jpeg` (90) y `carpeta_comfyui` (para borrar las fotos de sus carpetas al terminar).

## Qué pasa si falla

- **ComfyUI caído o sin memoria**: el retrato vuelve a la cola con espera (1, 3 y 10 minutos) y se reintenta hasta 3 veces.
- **Falta un modelo o ComfyUI rechaza el flujo**: queda como fallido con el motivo; en la mesa de control, **Regenerar** lo vuelve a pedir cuando esté arreglado.
- **El jugador borra su foto mientras se pinta**: el generador lo detecta al renovar el plazo y lo deja.
