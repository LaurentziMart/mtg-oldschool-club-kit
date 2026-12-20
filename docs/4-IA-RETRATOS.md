# 4. Retratos con IA (opcional)

Cuando un jugador termina el quiz y tiene foto, la web pide su **retrato**: su cara convertida en la criatura de la carta que le ha tocado, con el estilo de esa ilustración. Los pinta un programa que corre en un **PC con tarjeta gráfica**, no en Cloudflare. Si no hay PC con GPU, todo lo demás funciona igual y simplemente no hay retratos.

Detalle técnico completo: [agente-retratos/LEEME.md](../agente-retratos/LEEME.md).

## Cómo funciona

```
Jugador: foto + quiz ──► Web (Cloudflare) ──► cola de retratos
                                                   │  el PC pregunta cada pocos segundos (HTTPS, sin abrir puertos)
                                                   ▼
                         PC con GPU: agente.py + ComfyUI + modelo FLUX.2 klein 4B
                                                   │  sube el retrato
                                                   ▼
                         Web: el jugador lo ve en su página (y puede salir en WhatsApp)
```

- Modelo: **FLUX.2 [klein] 4B** (licencia Apache 2.0, uso comercial permitido). Unos 11 s por retrato en una RTX 5090; unos 12 GB de memoria de vídeo.
- La foto del jugador solo pasa por el PC mientras se pinta y se borra al terminar.
- Un solo código de vinculación vale para **todos los eventos**: se vincula una vez.

## Qué hace falta

- PC con Windows y NVIDIA de **16 GB de VRAM o más** (con 12 GB puede ir justo).
- Unos 20 GB libres de disco.
- **ComfyUI** instalado (manual, con entorno virtual `venv`): [github.com/comfyanonymous/ComfyUI](https://github.com/comfyanonymous/ComfyUI), apartado de instalación manual para Windows y NVIDIA. Por defecto se espera en `C:\ai\ComfyUI`.

## Instalar

1. **Los tres modelos** en las carpetas de ComfyUI (tabla con enlaces en `agente-retratos/LEEME.md`, apartado «Modelo»):
   - `models\diffusion_models\flux-2-klein-4b-fp8.safetensors`
   - `models\text_encoders\qwen_3_4b.safetensors`
   - `models\vae\flux2-vae.safetensors`
2. **Vincular**: mesa de control → pestaña **Retratos** → **Vincular generador**. Copiad el código que aparece (solo se ve una vez).
3. En `agente-retratos\`, copiad `config.ejemplo.json` como **`config.local.json`** y poned:
   - `"servidor"`: la dirección de vuestra web.
   - `"codigo"`: el código del paso 2.
   - `"carpeta_comfyui"`: dónde está ComfyUI, si no es `C:\ai\ComfyUI` (con barras dobles: `D:\\IA\\ComfyUI`).

   **`config.local.json` no se sube nunca a git ni se comparte**: el código da acceso a las fotos de los jugadores.
4. Si ComfyUI no está en `C:\ai\ComfyUI`, cambiad también la línea `set COMFYUI=…` de `agente-retratos\arrancar.bat`.
5. Comprobar: con ComfyUI arrancado, `C:\ai\ComfyUI\venv\Scripts\python.exe agente-retratos\agente.py --comprobar`.

## Usar

Doble clic en **`agente-retratos\arrancar.bat`** y dejar la ventana abierta durante el evento. Arranca ComfyUI si no lo estaba y se pone a pintar. La pestaña **Retratos** de la mesa de control dice si el generador está conectado y cómo va cada retrato; **Regenerar** vuelve a pedir uno.

Si se cierra a mitad, los retratos pendientes esperan en la cola y se pintan al volver a abrirlo.

## Calidad: qué funciona y qué no

Lo aprendido probando con fotos reales:

- **La foto importa mucho**: de frente, cara despejada, buena luz, ojos abiertos, sin gafas de sol. Con una mala foto el retrato no se parece.
- **Las cartas con una cara grande y de frente** (Merfolk Assassin, Squire, Ghazbán Ogre, Serendib Efreet, Sengir Vampire, Mahamoti Djinn, Juzám Djinn…) dan retratos que se reconocen.
- **Las cartas de cuerpo entero o de perfil** (Apprentice Wizard, Llanowar Elves, Serra Angel, Grizzly Bears) se parecen menos: el modelo copia la ilustración y la cara queda pequeña.
- El modelo no añade gafas, joyas ni pintura facial que no estén en la foto (lo pide el texto del retrato).

Para cambiar las cartas o el texto que se manda a la IA:

- Cartas de cada nivel: `functions/_lib/quiz/personajes.js`.
- Texto (prompt) general y descripción de cada carta: `functions/_lib/retratos/prompts.js` (`DESCRIPCIONES`). Cada descripción cuenta la ilustración y dice que la criatura tiene la cara de la persona de la foto.

Antes de cambiar una carta, probadla con varias fotos: las cartas de un mismo nivel deben tener un poder y un valor parecidos dentro del juego.

## Pruebas sin GPU

`agente.py --simulado` hace un montaje sencillo (la ilustración con la foto en un medallón) sin ComfyUI ni modelos. Sirve para probar toda la cadena.
