# 3. Usar los paneles

Hay dos paneles y los dos usan el mismo usuario (`admin`) y contraseña (`ADMIN_PASSWORD`):

- **Panel de la web**: `https://<tu-web>/admin/` → blog, eventos, galerías e inscripciones.
- **Mesa de control de torneos**: `https://<tu-web>/admin/evento/` → todo lo del día del torneo.

## Panel de la web

Tres pestañas:

- **Blog**: entradas con título, resumen, texto e imagen.
- **Eventos**: fecha, lugar, formato, descripción y cartel. **Inscripciones** abre o cierra el formulario de la web para ese evento. El botón **Solicitudes (N)** muestra quién se ha apuntado (nombre, email, teléfono, mensaje) para confirmarlo o rechazarlo. Nadie puede apuntarse dos veces al mismo evento con el mismo email o teléfono.
- **Galerías**: álbumes de fotos (subir o pegar la dirección de la imagen).

Todo lo que se crea aquí aparece al momento en la web.

## Mesa de control: un torneo de principio a fin

Más detalle de cada parte en [EVENTO_SHANDALAR.md](EVENTO_SHANDALAR.md).

### Antes del día

1. **Eventos → Nuevo evento**: nombre, fecha, lugar, rondas suizas, minutos por ronda, Top y máximo de jugadores. Elegid el «Evento de la web» para traer a los apuntados.
2. Pestaña **Inscripción**:
   - **Apuntados en la web** → «Añadir a todos los confirmados» los pasa a la lista de jugadores.
   - **Alta manual** para quien no se apuntó por la web (nombre, alias, teléfono y email opcionales).
   - En cada jugador: **Editar** (datos y **mesa fija**, para quien tiene que jugar siempre en la misma mesa), **Foto**, **QR y enlace**.
3. **QR y enlace** da a cada jugador su enlace personal; con teléfono, abre WhatsApp con el mensaje ya escrito. Ese enlace sirve para todos los eventos en los que esté (se le reconoce por el mismo email o teléfono): desde arriba de su página elige el evento.
4. **Compartir listado con los jugadores** (opcional): un enlace con la lista de inscritos para mandar al grupo, donde cada uno puede dejar su teléfono. Los teléfonos puestos así salen marcados «lo puso el jugador»: comprobadlos antes de enviarles su enlace.

### El día del torneo

1. **Iniciar evento** (solo puede haber uno en juego a la vez). Retirad a quien no haya venido antes de la ronda 1.
2. Pestaña **Torneo**: el botón principal siempre dice lo siguiente que toca.
   - «Generar siguiente ronda» → revisad los cruces → **Publicar** (cada jugador ve su mesa y su rival en el móvil) → **Iniciar** el reloj.
   - Los jugadores comunican el resultado desde el móvil y el rival lo confirma. La mesa de control también puede ponerlo o corregirlo.
   - Al acabar el suizo, el corte (Top 8/4/2) si lo hay, y la final.
   - Al confirmar la final el torneo se cierra solo y sale la clasificación final.
3. **Corregir un resultado** nunca borra el anterior; si las rondas siguientes ya estaban emparejadas, avisa y deja «Volver a emparejar».

### Pestañas opcionales

| Pestaña | Para qué |
| --- | --- |
| **WhatsApp** | Vincular la extensión de Chrome que publica en el grupo (ver `extension-whatsapp/LEEME.md`). Cada mensaje tiene también «Copiar» para mandarlo a mano |
| **Notificaciones** | Ver cuántos jugadores las tienen activadas y mandar un aviso libre a todos. Requiere las claves VAPID (instalación, paso 6) |
| **Quiz** | Quiz de enigmas de Magic que asigna a cada jugador un personaje (6 niveles) |
| **Retratos** | Vincular el generador de retratos con IA y ver cómo va cada uno ([4-IA-RETRATOS.md](4-IA-RETRATOS.md)) |
| **Mazos** | Fotos de los mazos que suben los jugadores. Con el evento terminado, «Pasar a la galería de la web» |
| **Concurso** | Concurso de mazo original: fecha límite, fotos privadas y votación de la organización |

### Después

- El evento queda **finalizado**: los jugadores siguen viendo desde su enlace sus partidas y la clasificación final.
- **Archivar** lo quita de la lista y del menú de los jugadores.

## La página del jugador

Lo que ve cada jugador con su enlace (en castellano, inglés o danés, según su móvil):

- Su mesa, rival y el reloj de la ronda; comunicar y confirmar resultados.
- Su puntuación y, si la organización la muestra, la clasificación.
- **Historial**: todas las rondas, emparejamientos y resultados, y en los eventos pasados sus partidas y la clasificación final.
- Menú arriba con todos sus eventos.
- Su foto, las fotos de su mazo, el quiz, su retrato, el concurso y las notificaciones.

Puede instalarse como app: en el móvil, «Añadir a la pantalla de inicio».
