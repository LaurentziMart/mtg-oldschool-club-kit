# Kit para clubes de Magic Old School — web + plataforma de torneos

*[English version](README.en.md) · esta es la versión en castellano*

[![pruebas](https://github.com/LaurentziMart/mtg-oldschool-club-kit/actions/workflows/pruebas.yml/badge.svg)](https://github.com/LaurentziMart/mtg-oldschool-club-kit/actions/workflows/pruebas.yml)
[![licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
[![node ≥ 22](https://img.shields.io/badge/node-%E2%89%A5%2022-5FA04E?logo=node.js&logoColor=white)](https://nodejs.org)
[![gratis en Cloudflare](https://img.shields.io/badge/gratis%20en-Cloudflare-F38020?logo=cloudflare&logoColor=white)](https://dash.cloudflare.com/sign-up)
[![sin compilar](https://img.shields.io/badge/paso%20de%20compilaci%C3%B3n-ninguno-success)](#por-qu%C3%A9-sin-frameworks)

<img src="docs/img/portada.jpg" alt="La portada de la web, con el menú lateral y el titular sobre un cielo nocturno" width="100%">

Web completa y plataforma de torneos para una asociación de juego, lista para
que cualquier club la monte con su nombre. Nacida en el **Oráculo del Norte
Clandestina** (Magic: The Gathering Old School) y usada en sus torneos.

Corre entera en el **plan gratuito de Cloudflare**: cero euros al mes, sin
servidor que mantener. Sin frameworks ni paso de compilación — es HTML, CSS y
JavaScript; se edita un fichero, se recarga y ya está.

**Está pensada para que la lleve gente que no programa**, con un asistente de IA
de copiloto: las instrucciones para él y su memoria viajan dentro del
repositorio.

Incluye:

| Parte | Qué es | Dónde está |
| --- | --- | --- |
| **Web pública** | Portada, blog, eventos con formulario de inscripción, galerías, contacto. En español, inglés, euskera y catalán | `public/index.html`, `public/assets/` |
| **Panel de la web** | Crear entradas del blog, eventos y galerías; ver y aceptar inscripciones | `public/admin/` → `https://<tu-web>/admin/` |
| **Mesa de control de torneos** | Inscripción con QR personal, rondas suizas, resultados, top final, clasificación, quiz, retratos, fotos de mazos, concurso, avisos | `public/admin/evento/` → `https://<tu-web>/admin/evento/` |
| **Página del jugador** | Desde su móvil (en castellano, inglés, danés o alemán): su mesa, su rival, reloj, resultados, historial de todos sus eventos, notificaciones y un contador de vidas con moneda | `public/evento/` |
| **Servidor** | API sin servidor propio (Cloudflare Pages Functions) y base de datos SQLite (Cloudflare D1) | `functions/`, `schema.sql`, `migrations/` |
| **Generador de retratos con IA** *(opcional)* | Programa para un PC con tarjeta gráfica NVIDIA que convierte la foto del jugador en la carta que le tocó en el quiz | `agente-retratos/` |
| **Publicador de WhatsApp** *(opcional)* | Extensión de Chrome que publica emparejamientos y resultados en el grupo de WhatsApp | `extension-whatsapp/` |

**Coste:** 0 € con el plan gratuito de Cloudflare. La web queda en `https://<nombre>.pages.dev` (se puede poner un dominio propio: [docs/7-DOMINIO.md](docs/7-DOMINIO.md)).

## Arrancar

```bash
git clone <este-repositorio>
cd kit-oraculo
npm run bootstrap
```

El arranque crea el fichero `.env`, genera solas las claves aleatorias y se
para para decirte las **dos únicas cosas** que tienes que escribir tú: la
contraseña del panel y un correo de contacto. Las escribes, lo vuelves a
ejecutar y te deja la web lista para `npm run dev`.

Para publicarla en internet, [docs/1-INSTALAR.md](docs/1-INSTALAR.md).

## Por dónde empezar

1. **[docs/1-INSTALAR.md](docs/1-INSTALAR.md)**: poner la web en marcha en vuestra cuenta de Cloudflare, paso a paso.
2. **[docs/2-CAMBIAR-TEXTOS.md](docs/2-CAMBIAR-TEXTOS.md)**: cambiar el nombre, los textos, las imágenes y los colores.
3. **[docs/3-USAR-LOS-PANELES.md](docs/3-USAR-LOS-PANELES.md)**: cómo se usa el panel de la web y la mesa de control el día del torneo.
4. **[docs/4-IA-RETRATOS.md](docs/4-IA-RETRATOS.md)**: el generador de retratos (opcional, necesita un PC con GPU).
5. **[docs/5-MANTENIMIENTO.md](docs/5-MANTENIMIENTO.md)**: publicar cambios, copias de seguridad, volver atrás, problemas habituales.
6. **[docs/6-DISENO.md](docs/6-DISENO.md)**: colores, imágenes y tipografías; qué se puede tocar y qué rompe cosas.
7. **[docs/7-DOMINIO.md](docs/7-DOMINIO.md)**: elegir un dominio propio, conectarlo y poner correo del club.
8. **[docs/LIMITES-Y-RENDIMIENTO.md](docs/LIMITES-Y-RENDIMIENTO.md)**: límites del plan gratuito de Cloudflare y qué hace el código para no pasarlos (léelo antes de un torneo grande).

Referencia técnica detallada de la plataforma de torneos: [docs/EVENTO_SHANDALAR.md](docs/EVENTO_SHANDALAR.md).

## Trabajar con una IA

El repositorio está preparado para que un asistente de programación (Claude Code, Codex, Cursor, Copilot…) haga los cambios por vosotros. Las instrucciones que la IA debe seguir están en **[CLAUDE.md](CLAUDE.md)** (copia idéntica en `AGENTS.md`, el nombre que buscan otras herramientas).

Además lleva **memoria**: la carpeta [`.agente/`](.agente/LEEME.md) guarda, en
ficheros de texto versionados, lo aprendido en el proyecto — por qué se hizo
algo así, qué falló una vez y no debe repetirse, y lo propio de vuestro club.
Un asistente empieza cada conversación en blanco; esto es lo que hace que no
vuelva a proponer lo que ya se descartó hace tres meses. Viene con una docena
de recuerdos reales de los torneos en los que se usó.

Abrid el asistente en esta carpeta y pedidle cosas como:

- «Cambia el nombre de la asociación a *Club Dragón de Bilbao* y el proyecto a *club-dragon*.»
- «Cambia el texto de la portada por este: …»
- «Publica los cambios en la web.»
- «Haz una copia de seguridad de la base de datos.»
- «Recuerda que nuestros torneos son de cinco rondas, no de tres.»

## Requisitos

- **Node.js 22 o superior** ([nodejs.org](https://nodejs.org)) y **Git** ([git-scm.com](https://git-scm.com)).
- Una **cuenta gratuita de Cloudflare** ([dash.cloudflare.com](https://dash.cloudflare.com/sign-up)).
- Solo para los retratos: un PC con Windows y una NVIDIA con 16 GB de VRAM o más.

## Estructura

```
public/                  Todo lo que ve el navegador (HTML, CSS, JS, imágenes)
  index.html               Portada
  assets/js/site-data.js   Textos de la portada en los 4 idiomas  ← lo más editado
  assets/img/              Logo e imágenes
  admin/                   Panel de la web y mesa de control de torneos
  evento/                  Página del jugador (móvil)
  evento-assets/idioma.js  Traducciones de la página del jugador (inglés, danés, alemán)
  evento-assets/contador.js  Contador de vidas, moneda y fondos (funciona sin servidor)
  _routes.json             Qué direcciones pasan por el servidor (el resto es estático y gratis)
  _headers                 Caché de fuentes e imágenes en el móvil
functions/               Servidor (API)
  api/                     Una ruta por fichero
  _lib/torneo/             Motor del torneo (emparejamientos, clasificación)
  _lib/quiz/               Quiz: enigmas, personajes, crónica
  _lib/retratos/           Textos (prompts) que se mandan a la IA de retratos
schema.sql               Tablas de la web
migrations/              Tablas de la plataforma de torneos (001 a 010)
agente-retratos/         Generador de retratos (Python + ComfyUI)
extension-whatsapp/      Extensión de Chrome para WhatsApp
scripts/                 Utilidades: arranque guiado, memoria, personalizar, copias…
.agente/                 Memoria del asistente de IA (se sube a git, sin secretos)
tests/                   Pruebas automáticas
personalizar.json        Nombre de la asociación, proyecto y email
wrangler.toml            Configuración de Cloudflare
```

## Seguridad, en corto

- Ninguna contraseña ni clave está en el código: van como **secretos cifrados** en Cloudflare (ver la instalación).
- Nunca subáis a git `.env`, `.dev.vars`, `agente-retratos/config.local.json`, `extension-whatsapp/config.local.json` ni la carpeta `copias-seguridad/` (ya están en `.gitignore`).
- Las fotos de los jugadores son privadas; los teléfonos solo los ve la mesa de control.
- Si alguna vez una contraseña acaba en un commit, **no basta con borrarla**: el
  historial de git la conserva. Hay que cambiarla.

## Por qué sin frameworks

Todo es HTML, CSS y JavaScript a pelo. Ni empaquetador, ni paso de
compilación, ni una sola dependencia en producción.

No es nostalgia: es para que alguien que no programa pueda abrir un fichero,
cambiar una línea, recargar y verlo funcionar. Un paso de compilación es una
cosa más que se rompe a las 23:40 de la víspera de un torneo.

Y además tiene que caber en los **10 ms de CPU por petición** del plan
gratuito: [docs/LIMITES-Y-RENDIMIENTO.md](docs/LIMITES-Y-RENDIMIENTO.md)
cuenta lo que hace el código para no pasarse.

## Echar una mano

[CONTRIBUTING.md](CONTRIBUTING.md). Decir «el paso 4 de la guía no se
entiende» vale tanto como mandar código. Si encuentras un agujero de
seguridad, [SECURITY.md](SECURITY.md) dice cómo contarlo en privado.

## Licencia

[MIT](LICENSE). Usadlo, copiadlo y cambiadlo libremente. Si lo montáis en
vuestro club, nos alegra saberlo, pero no se lo debéis a nadie.

Las fuentes de `public/evento-assets/fuentes/` son de Pixel Sagas, gratuitas
para este uso, con su licencia al lado. Las ilustraciones son propias. No hay
nada copiado de Wizards of the Coast ni de ningún juego: *Magic: The Gathering*
es marca registrada de Wizards of the Coast, que no tiene relación con este
proyecto.
