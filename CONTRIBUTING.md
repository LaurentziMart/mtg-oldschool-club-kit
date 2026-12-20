# Contribuir

Gracias por pasarte. Este proyecto nació para un club y se publicó para que
otros no tuvieran que escribirlo de nuevo, así que cualquier ayuda cuenta —
también si no programas.

## Si no programas

Esto es tan útil como el código:

- **«No entiendo este paso».** Si una guía de `docs/` te deja atascado, abre
  una incidencia y di dónde. Una instalación que falla en el paso 4 es un
  fallo del proyecto, no tuyo.
- **Traducciones.** La web pública va en castellano, inglés, euskera y catalán;
  la página del jugador en castellano, inglés, danés y alemán. Si hablas
  alguno y ves algo que suena raro, dilo.
- **Contar cómo os fue.** Si lo montáis en vuestro club, nos interesa saber
  qué sobró, qué faltó y qué se rompió el día del torneo. Eso es lo que
  mejora el kit.

## Si programas

```bash
npm run bootstrap   # crea el .env, genera las claves, prepara la base local
npm run dev         # http://127.0.0.1:8788
npm test            # 331 pruebas
```

Las reglas que sigue el código, y que sigue también el asistente de IA, están
en [AGENTS.md](AGENTS.md). En corto:

- **JavaScript sin frameworks ni paso de compilación.** Módulos ES en el
  servidor, ES5 en `public/evento-assets/`. No añadas dependencias sin una
  razón de peso: ahora mismo no hay ninguna en producción.
- **Las migraciones solo añaden.** `CREATE TABLE IF NOT EXISTS` en un fichero
  nuevo de `migrations/`. Nunca `DROP` ni renombrar: al otro lado hay bases de
  datos con los torneos de alguien.
- **Los 10 ms de CPU de Cloudflare mandan.** Lee
  [docs/LIMITES-Y-RENDIMIENTO.md](docs/LIMITES-Y-RENDIMIENTO.md) antes de tocar
  algo que se consulte a menudo.
- **Comentarios en castellano, sin tildes**, como los que ya hay.
- `npm test` tiene que pasar.

## Antes de mandar un cambio grande

Abre una incidencia primero y cuéntalo. Es más rápido para los dos que
descubrir al final que no encaja.

## Lo que este proyecto no va a hacer

Para que nadie pierda el tiempo:

- **No se va a añadir un framework** ni un paso de compilación. Parte de la
  gracia es que una persona que no programa pueda abrir un fichero, cambiar
  una línea y ver el resultado.
- **No va a depender de servicios de pago.** Si algo no cabe en el plan
  gratuito de Cloudflare, no entra.
- **No va a guardar datos de jugadores que no haga falta guardar.** Un club no
  es una empresa de datos.
