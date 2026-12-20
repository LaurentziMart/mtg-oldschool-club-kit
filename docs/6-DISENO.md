# 6. Cambiar el diseño

El aspecto de la web no está en ningún programa de diseño ni en un panel: son
tres ficheros de texto. No hace falta compilar nada — guardas, recargas el
navegador y ya está.

Antes de tocar nada, arranca la web en tu ordenador para ver los cambios al
momento:

```bash
npm run dev
```

y abre `http://127.0.0.1:8788`.

## Los tres sitios donde vive el diseño

| Qué estás cambiando | Fichero |
| --- | --- |
| La web pública (portada, blog, galerías) | `public/assets/css/styles.css` |
| La página del jugador (el móvil) | el `<style>` de `public/evento/index.html` |
| La mesa de control (el panel) | el `<style>` de `public/admin/evento/index.html` |

Están separados a propósito: la página del jugador se abre en el móvil en mitad
de un torneo, a veces con mala cobertura, así que lleva su CSS dentro del
propio HTML para cargar de una sola vez.

## Los colores

Todos los colores salen de una lista al principio del CSS. Cambiando un valor
ahí cambia en toda la web; no hay que buscarlo en cien sitios.

En `public/assets/css/styles.css`:

```css
:root {
  --charcoal: #0b0b0c;      /* el negro del fondo */
  --gold: #d9b66f;          /* el dorado de títulos y bordes */
  --gold-bright: #f0d38c;   /* el dorado de los títulos grandes */
  --parchment: #e8dcc4;     /* el crema del texto sobre oscuro */
  --wine: #692021;          /* el rojo de los botones principales */
  --wine-bright: #9b3532;   /* ese rojo al pasar por encima */
  --leather: #2f1d16;       /* el marrón de las tarjetas */
  --line: rgba(217, 182, 111, 0.42);  /* los bordes finos */
}
```

La página del jugador tiene su propia copia, más corta, dentro de
`public/evento/index.html`. **Si cambias la paleta, cambia las dos** o el móvil
quedará de otro color que la web.

### Probar una paleta en diez segundos

En el navegador, botón derecho → *Inspeccionar* → pestaña *Elements* → pincha
en `<html>` y edita los valores de `:root` a la derecha. Verás el cambio en
vivo sin tocar el fichero. Cuando te guste, copia los valores al CSS.

### Que se siga leyendo

Un dorado claro sobre negro se lee bien; ese mismo dorado sobre crema, no. Si
aclaras los fondos, oscurece los textos. Pega el color del texto y el del fondo
en un comprobador de contraste (busca «WebAIM contrast checker») y apunta a 4.5
como mínimo: por debajo, hay gente que no lo leerá — y de noche, en un bar, eso
es casi todo el mundo.

## Las imágenes

| Qué | Dónde | Cómo tiene que ser |
| --- | --- | --- |
| Logo (y el icono de la pestaña) | `public/assets/img/logo.jpg` | Cuadrado, 512×512 va bien |
| Fondo de la portada | `public/assets/img/hero-*.jpg` | Apaisado, 1920 px de ancho |
| Fondo de la página del jugador | `public/assets/img/bg-shandalar.jpg` | Apaisado y **oscuro**: encima va texto |
| Texturas | `public/assets/img/texture-*.jpg` | Se repiten: que el borde case con el opuesto |
| Icono de la app en el móvil | `public/evento-assets/icono-180.png`, `icono-192.png`, `icono-512.png` | Cuadrados y de esos tamaños exactos |

**Sustituye el fichero por otro con el mismo nombre** y no tendrás que tocar
ningún CSS.

Dos avisos:

- **Pésalas.** Una foto de móvil son 4 MB y la página del jugador se abre con
  datos móviles en un local con mala cobertura. Pásalas por un compresor (busca
  «squoosh») y déjalas por debajo de 300 KB. Las de fondo, en `.webp`.
- **Mismo nombre, caché.** Si cambias una imagen por otra con el mismo nombre,
  los móviles que ya la tenían pueden tardar hasta un día en ver la nueva
  (`public/_headers` les dice que la guarden). Si tienes prisa, ponle un nombre
  nuevo y cambia la referencia en el CSS.

## Las letras

La web usa Georgia, que está en todos los ordenadores y no hay que descargar.
Para cambiarla, busca `font-family` en `styles.css`.

La página del jugador usa las fuentes de `public/evento-assets/fuentes/`,
declaradas con `@font-face` dentro de `public/evento/index.html`. Si añades una:

1. Déjala en esa carpeta, en `.woff2`.
2. Añade su `@font-face`.
3. **Comprueba la licencia.** Las que vienen son gratuitas para este uso; no
   todas las que encuentres por internet lo son.

## Lo que conviene no tocar

Nada es intocable, pero esto rompe cosas que no se ven:

- **`.hidden`**: el JavaScript enseña y esconde media interfaz con esa clase.
- **Los nombres de clase que empiezan por `rt-`, `cp-`, `mz-` o `cz-`**: los
  busca el JavaScript por su nombre.
- **`env(safe-area-inset-*)`** en la página del jugador: es lo que evita que el
  contenido se meta debajo de la muesca del iPhone.
- **Los tamaños de los botones del móvil**: están a 44 px de alto a propósito.
  Más pequeños y no se aciertan con el dedo jugando.

## Comprobar antes de publicar

1. **En el móvil de verdad**, no solo encogiendo la ventana del ordenador. En
   la misma red: `npm run dev:lan` te da una dirección que abrir en el teléfono.
2. **De noche y con poca luz**, que es cuando se usa.
3. Pasa las pruebas: `npm test`.
4. Publica: `npm run deploy`.

Si algo queda mal y quieres volver atrás, está en
[5-MANTENIMIENTO.md](5-MANTENIMIENTO.md): Cloudflare guarda los despliegues
anteriores y se vuelve a uno con dos clics.
