// Service worker de la pantalla del jugador (alcance /evento/).
//
// Sirve para las notificaciones push y para que la pantalla se pueda instalar
// como app (acceso directo): no guarda nada en cache y deja pasar todas las
// peticiones tal cual. El servidor manda { titulo, texto, url, etiqueta }
// cifrado (functions/_lib/evento/push.js).

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

// Algunos navegadores solo ofrecen instalar la web si el service worker
// atiende las peticiones: las deja pasar a la red sin tocarlas.
self.addEventListener("fetch", function () {});

function rutaSegura(url) {
  // Solo rutas de esta web: nunca abrir un destino externo desde un aviso.
  return typeof url === "string" && /^\/(?!\/)/.test(url) ? url : "/evento/";
}

self.addEventListener("push", function (event) {
  var datos = {};
  try {
    datos = event.data ? event.data.json() : {};
  } catch (e) {
    datos = { texto: event.data ? event.data.text() : "" };
  }
  var opciones = {
    body: datos.texto || "",
    icon: "/evento-assets/icono-192.png",
    badge: "/evento-assets/icono-192.png",
    data: { url: rutaSegura(datos.url) },
    vibrate: [200, 100, 200]
  };
  // Con etiqueta, un aviso nuevo sustituye al anterior del mismo tipo (el
  // tiempo de ronda, por ejemplo), pero vuelve a sonar.
  if (datos.etiqueta) {
    opciones.tag = datos.etiqueta;
    opciones.renotify = true;
  }
  event.waitUntil(self.registration.showNotification(datos.titulo || "Oráculo del Norte", opciones));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var destino = rutaSegura(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (ventanas) {
      for (var i = 0; i < ventanas.length; i++) {
        var v = ventanas[i];
        if (new URL(v.url).pathname.indexOf("/evento/") === 0 && "focus" in v) return v.focus();
      }
      return self.clients.openWindow ? self.clients.openWindow(destino) : null;
    })
  );
});
