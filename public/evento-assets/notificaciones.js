// Notificaciones push e instalacion como app en la pantalla del jugador (/evento/).
//
// La primera vez que el jugador abre su enlace se le ofrece instalar la web
// como app (acceso directo en la pantalla de inicio): en Android y en Chrome
// con el dialogo del propio navegador; en iPhone/iPad explicando el paso de
// "Anadir a pantalla de inicio", que Safari no deja hacer desde la pagina.
//
// La primera vez que el jugador entra con su enlace personal se le ofrece
// activarlas con un boton: el permiso solo se puede pedir desde un gesto del
// usuario (Safari lo exige). Si dice "Ahora no" no se le vuelve a preguntar.
// Con el permiso ya concedido, en cada visita se renueva la suscripcion en
// silencio (y el idioma, por si lo ha cambiado).
//
// En iPhone/iPad (iOS 16.4+) las notificaciones solo funcionan con la web
// anadida a la pantalla de inicio: se explica como hacerlo.
//
// Va aparte de index.html a proposito. Solo necesita alli un contenedor
// (#aviso-notificaciones, una .card oculta) y este script con defer.

(function () {
  "use strict";

  var CLAVE_TOKEN = "oraculo_evento_token"; // la misma que usa index.html
  var CLAVE_IDIOMA = "oraculo.idioma";
  var CLAVE_DESCARTE = "oraculo_evento_notif_descartado";
  var CLAVE_SUSCRITO = "oraculo_evento_notif";
  var CLAVE_APAGADO = "oraculo_evento_notif_apagado";
  var CLAVE_INSTALAR_DESCARTE = "oraculo_evento_instalar_descartado";
  var HORAS_ENTRE_RENOVACIONES = 12;

  var TEXTOS = {
    es: {
      titulo: "Notificaciones",
      instalarTitulo: "Instala la app de tu mesa",
      instalarTexto: "Añade un acceso directo en tu pantalla de inicio: abrirás tu mesa con un toque, a pantalla completa y sin volver a escanear el QR.",
      instalar: "Instalar acceso directo",
      instalarIOS: "En iPhone o iPad: pulsa el botón Compartir (el cuadrado con la flecha) y elige «Añadir a pantalla de inicio». Después abre tu mesa desde ese icono.",
      instalada: "¡Listo! Ya tienes el acceso directo en tu pantalla de inicio.",
            texto: "Activa las notificaciones y te avisaremos en el móvil de tu mesa y tu rival en cuanto salga cada ronda, del inicio de ronda, del tiempo que queda y de cuándo tu rival envía el resultado.",
      activar: "Activar notificaciones",
      ahoraNo: "Ahora no",
      activando: "Activando…",
      hecho: "Notificaciones activadas. Te avisaremos de cada ronda.",
      denegado: "Has bloqueado las notificaciones. Si cambias de idea, permítelas para esta web en los ajustes del navegador.",
      error: "No se pudieron activar las notificaciones. Inténtalo de nuevo más tarde.",
      ios: "Para recibir avisos en iPhone o iPad (iOS 16.4 o posterior): pulsa Compartir y luego «Añadir a pantalla de inicio». Abre la web desde ese icono y activa allí las notificaciones.",
      sinSoporte: "Este navegador no admite notificaciones. Si quieres recibirlas, abre tu enlace en Chrome, Firefox o Safari.",
      ajusteTitulo: "Avisos de ronda",
      ajusteActivas: "Activados en este móvil. Te avisaremos de tu mesa y tu rival en cuanto salga cada ronda, del inicio, del tiempo que queda y de cuándo tu rival envía el resultado.",
      ajusteApagadas: "Están apagados: no te avisaremos cuando salga tu mesa ni cuando empiece la ronda. Tendrás que ir mirando esta pantalla.",
      ajusteBloqueadas: "Los avisos están bloqueados para esta web en tu navegador. Para recibirlos: toca el candado (o los tres puntos) junto a la dirección, entra en «Permisos» o «Ajustes del sitio» y permite las notificaciones. Luego vuelve y pulsa «Comprobar».",
      ajusteApagar: "Apagar los avisos",
      ajusteApagados: "Avisos apagados en este móvil.",
      ajusteComprobar: "Comprobar",
      ajusteNoApagado: "No se pudieron apagar. Inténtalo de nuevo.",
      entendido: "Entendido"
    },
    en: {
      titulo: "Notifications",
      instalarTitulo: "Install your table app",
      instalarTexto: "Add a shortcut to your home screen: you'll open your table with one tap, full screen, without scanning the QR code again.",
      instalar: "Install shortcut",
      instalarIOS: "On iPhone or iPad: tap the Share button (the square with the arrow) and choose “Add to Home Screen”. Then open your table from that icon.",
      instalada: "Done! The shortcut is now on your home screen.",
            texto: "Turn on notifications and we will tell you your table and opponent as soon as each round is out, when the round starts, how much time is left and when your opponent sends the result.",
      activar: "Turn on notifications",
      ahoraNo: "Not now",
      activando: "Turning on…",
      hecho: "Notifications are on. We will let you know about every round.",
      denegado: "You have blocked notifications. If you change your mind, allow them for this site in your browser settings.",
      error: "Notifications could not be turned on. Please try again later.",
      ios: "To get notifications on iPhone or iPad (iOS 16.4 or later): tap Share and then “Add to Home Screen”. Open the site from that icon and turn on notifications there.",
      sinSoporte: "This browser does not support notifications. To get them, open your link in Chrome, Firefox or Safari.",
      ajusteTitulo: "Round alerts",
      ajusteActivas: "On for this phone. We will tell you your table and opponent as soon as each round is out, when it starts, how much time is left and when your opponent sends the result.",
      ajusteApagadas: "They are off: we will not tell you when your table is out or when the round starts. You will have to keep checking this screen.",
      ajusteBloqueadas: "Alerts are blocked for this site in your browser. To get them: tap the padlock (or the three dots) next to the address, open “Permissions” or “Site settings” and allow notifications. Then come back and tap “Check”.",
      ajusteApagar: "Turn alerts off",
      ajusteApagados: "Alerts are off on this phone.",
      ajusteComprobar: "Check",
      ajusteNoApagado: "They could not be turned off. Please try again.",
      entendido: "Got it"
    },
    da: {
      titulo: "Notifikationer",
      instalarTitulo: "Installer appen til dit bord",
      instalarTexto: "Tilføj en genvej på din hjemmeskærm: så åbner du dit bord med ét tryk, i fuld skærm og uden at scanne QR-koden igen.",
      instalar: "Installer genvej",
      instalarIOS: "På iPhone eller iPad: tryk på Del-knappen (firkanten med pilen) og vælg “Føj til hjemmeskærm”. Åbn derefter dit bord fra det ikon.",
      instalada: "Færdig! Genvejen ligger nu på din hjemmeskærm.",
            texto: "Slå notifikationer til, så giver vi dig besked om dit bord og din modstander, så snart hver runde er klar, når runden starter, hvor meget tid der er tilbage, og når din modstander sender resultatet.",
      activar: "Slå notifikationer til",
      ahoraNo: "Ikke nu",
      activando: "Slår til…",
      hecho: "Notifikationer er slået til. Vi giver dig besked om hver runde.",
      denegado: "Du har blokeret notifikationer. Hvis du fortryder, kan du tillade dem for denne side i browserens indstillinger.",
      error: "Notifikationerne kunne ikke slås til. Prøv igen senere.",
      ios: "Sådan får du notifikationer på iPhone eller iPad (iOS 16.4 eller nyere): tryk på Del og derefter “Føj til hjemmeskærm”. Åbn siden fra det ikon, og slå notifikationer til der.",
      sinSoporte: "Denne browser understøtter ikke notifikationer. Åbn dit link i Chrome, Firefox eller Safari for at få dem.",
      ajusteTitulo: "Rundebeskeder",
      ajusteActivas: "Slået til på denne telefon. Vi giver dig besked om dit bord og din modstander, så snart hver runde er klar, når den starter, hvor meget tid der er tilbage, og når din modstander sender resultatet.",
      ajusteApagadas: "De er slået fra: vi giver dig ikke besked, når dit bord er klar, eller når runden starter. Så må du holde øje med denne skærm.",
      ajusteBloqueadas: "Beskeder er blokeret for denne side i din browser. Sådan får du dem: tryk på hængelåsen (eller de tre prikker) ved adressen, åbn “Tilladelser” eller “Indstillinger for websted”, og tillad notifikationer. Kom så tilbage og tryk “Tjek”.",
      ajusteApagar: "Slå beskeder fra",
      ajusteApagados: "Beskeder er slået fra på denne telefon.",
      ajusteComprobar: "Tjek",
      ajusteNoApagado: "De kunne ikke slås fra. Prøv igen.",
      entendido: "Forstået"
    },
    de: {
      titulo: "Benachrichtigungen",
      instalarTitulo: "Installiere die App für deinen Tisch",
      instalarTexto: "Füge eine Verknüpfung zu deinem Startbildschirm hinzu: So öffnest du deinen Tisch mit einem Tippen, im Vollbild und ohne den QR-Code erneut zu scannen.",
      instalar: "Verknüpfung installieren",
      instalarIOS: "Auf iPhone oder iPad: Tippe auf die Teilen-Taste (das Quadrat mit dem Pfeil) und wähle „Zum Home-Bildschirm“. Öffne deinen Tisch danach über dieses Symbol.",
      instalada: "Fertig! Die Verknüpfung ist jetzt auf deinem Startbildschirm.",
      texto: "Aktiviere die Benachrichtigungen, dann sagen wir dir auf dem Handy deinen Tisch und deinen Gegner, sobald jede Runde steht, wann die Runde beginnt, wie viel Zeit noch bleibt und wann dein Gegner das Ergebnis sendet.",
      activar: "Benachrichtigungen aktivieren",
      ahoraNo: "Jetzt nicht",
      activando: "Wird aktiviert…",
      hecho: "Benachrichtigungen sind aktiviert. Wir melden uns bei jeder Runde.",
      denegado: "Du hast Benachrichtigungen blockiert. Wenn du es dir anders überlegst, erlaube sie für diese Seite in den Browsereinstellungen.",
      error: "Die Benachrichtigungen konnten nicht aktiviert werden. Versuch es später noch einmal.",
      ios: "So bekommst du Benachrichtigungen auf iPhone oder iPad (iOS 16.4 oder neuer): Tippe auf Teilen und dann auf „Zum Home-Bildschirm“. Öffne die Seite über dieses Symbol und aktiviere dort die Benachrichtigungen.",
      sinSoporte: "Dieser Browser unterstützt keine Benachrichtigungen. Um sie zu bekommen, öffne deinen Link in Chrome, Firefox oder Safari.",
      ajusteTitulo: "Rundenhinweise",
      ajusteActivas: "Auf diesem Handy aktiv. Wir sagen dir deinen Tisch und deinen Gegner, sobald jede Runde steht, wann sie beginnt, wie viel Zeit noch bleibt und wann dein Gegner das Ergebnis sendet.",
      ajusteApagadas: "Sie sind aus: Wir sagen dir nicht, wenn dein Tisch feststeht oder die Runde beginnt. Dann musst du selbst auf diesen Bildschirm schauen.",
      ajusteBloqueadas: "Die Hinweise sind für diese Seite in deinem Browser blockiert. So bekommst du sie: Tippe auf das Schloss (oder die drei Punkte) neben der Adresse, öffne „Berechtigungen“ oder „Website-Einstellungen“ und erlaube Benachrichtigungen. Komm dann zurück und tippe auf „Prüfen“.",
      ajusteApagar: "Hinweise ausschalten",
      ajusteApagados: "Hinweise auf diesem Handy ausgeschaltet.",
      ajusteComprobar: "Prüfen",
      ajusteNoApagado: "Sie konnten nicht ausgeschaltet werden. Versuch es noch einmal.",
      entendido: "Verstanden"
    }
  };

  // ---------- Almacenamiento (puede fallar en modo privado) ----------
  function leer(clave) {
    try { return localStorage.getItem(clave); } catch (e) { return null; }
  }
  function guardar(clave, valor) {
    try { localStorage.setItem(clave, valor); } catch (e) {}
  }

  function idioma() {
    // El del traductor de la pagina (que tiene en cuenta el del navegador) y,
    // si no esta, el guardado.
    var v = window.Idioma && window.Idioma.actual ? window.Idioma.actual : leer(CLAVE_IDIOMA);
    return v === "en" || v === "da" || v === "de" ? v : "es";
  }
  function t(clave) { return TEXTOS[idioma()][clave]; }

  function token() {
    var v = leer(CLAVE_TOKEN);
    return v && /^(?:[A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})$/.test(v) ? v : null;
  }

  function pedir(ruta, metodo, cuerpo) {
    var cabeceras = { "Authorization": "Bearer " + token() };
    if (cuerpo) cabeceras["Content-Type"] = "application/json";
    return fetch(ruta, { method: metodo || "GET", headers: cabeceras, body: cuerpo ? JSON.stringify(cuerpo) : undefined, cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, datos: d }; }); })
      .catch(function () { return { ok: false, datos: {} }; });
  }

  // ---------- Deteccion ----------
  var ua = navigator.userAgent || "";
  var esIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var instalada = navigator.standalone === true || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  var soportado = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  // ---------- Tarjeta ----------
  function caja() { return document.getElementById("aviso-notificaciones"); }

  // La tarjeta de instalar va justo encima de la de notificaciones.
  function cajaInstalar() {
    var c = document.getElementById("aviso-instalar");
    var n = caja();
    if (!c && n && n.parentNode) {
      c = document.createElement("div");
      c.id = "aviso-instalar";
      c.className = "card hidden";
      n.parentNode.insertBefore(c, n);
    }
    return c;
  }

  function ocultar() { var c = caja(); if (c) c.classList.add("hidden"); }

  function boton(clase, texto, accion) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = clase;
    b.textContent = texto;
    b.addEventListener("click", accion);
    return b;
  }

  // Pinta la tarjeta: un texto y unos botones [clase, texto, accion].
  function pintar(texto, botones, enCaja, titulo) {
    var c = enCaja || caja();
    if (!c) return;
    c.innerHTML = "";
    var h = document.createElement("h2");
    h.textContent = titulo || t("titulo");
    var p = document.createElement("p");
    p.className = "muted";
    p.style.margin = "0";
    p.textContent = texto;
    c.appendChild(h);
    c.appendChild(p);
    if (botones && botones.length) {
      var pila = document.createElement("div");
      pila.className = "pila";
      botones.forEach(function (b) { pila.appendChild(boton(b[0], b[1], b[2])); });
      c.appendChild(pila);
    }
    c.classList.remove("hidden");
  }

  function descartar() {
    guardar(CLAVE_DESCARTE, "1");
    ocultar();
  }

  // ---------- Suscripcion ----------
  function bytesDeB64u(texto) {
    var b64 = texto.replace(/-/g, "+").replace(/_/g, "/");
    b64 += "===".slice((b64.length + 3) % 4);
    var bin = atob(b64);
    var salida = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) salida[i] = bin.charCodeAt(i);
    return salida;
  }

  function suscribir(registro, clave) {
    var opciones = { userVisibleOnly: true, applicationServerKey: bytesDeB64u(clave) };
    return registro.pushManager.getSubscription().then(function (previa) {
      if (!previa) return registro.pushManager.subscribe(opciones);
      return previa;
    }).then(null, function () {
      // Una suscripcion con otra clave del servidor (se cambiaron las VAPID): se rehace.
      return registro.pushManager.getSubscription().then(function (previa) {
        return (previa ? previa.unsubscribe() : Promise.resolve()).then(function () {
          return registro.pushManager.subscribe(opciones);
        });
      });
    });
  }

  function marcaDeSuscripcion(sus) {
    return JSON.stringify({ e: sus.endpoint, i: idioma(), t: (token() || "").slice(0, 8) });
  }

  function enviarAlServidor(sus, forzar) {
    var guardado = null;
    try { guardado = JSON.parse(leer(CLAVE_SUSCRITO) || "null"); } catch (e) { guardado = null; }
    var marca = marcaDeSuscripcion(sus);
    var reciente = guardado && guardado.m === marca && Date.now() - guardado.en < HORAS_ENTRE_RENOVACIONES * 3600 * 1000;
    if (reciente && !forzar) return Promise.resolve({ ok: true });
    return pedir("/api/evento/notificaciones", "POST", { suscripcion: sus.toJSON(), idioma: idioma() }).then(function (r) {
      if (r.ok) guardar(CLAVE_SUSCRITO, JSON.stringify({ m: marca, en: Date.now() }));
      return r;
    });
  }

  function activar(registro, clave, botonActivar, enCaja) {
    var esAjuste = !!enCaja && enCaja === cajaAjuste();
    // El permiso se pide YA, dentro del gesto del usuario (Safari lo exige).
    var permiso;
    try {
      permiso = Notification.requestPermission();
    } catch (e) {
      permiso = null;
    }
    if (!permiso || typeof permiso.then !== "function") {
      // Navegadores antiguos: version con callback.
      permiso = new Promise(function (resolver) { Notification.requestPermission(resolver); });
    }
    if (botonActivar) { botonActivar.disabled = true; botonActivar.textContent = t("activando"); }
    permiso.then(function (resultado) {
      if (resultado !== "granted") {
        guardar(CLAVE_DESCARTE, "1");
        // Desde el control de abajo no hace falta mensaje: al repintarse ya
        // explica que estan bloqueados y como desbloquearlos.
        if (esAjuste) { pintarAjuste(registro, clave); return; }
        pintar(t("denegado"), [["secundario", t("entendido"), ocultar]]);
        pintarAjuste(registro, clave);
        return;
      }
      return suscribir(registro, clave).then(function (sus) {
        return enviarAlServidor(sus, true);
      }).then(function (r) {
        if (!r.ok) throw new Error("servidor");
        guardar(CLAVE_APAGADO, "");
        if (!esAjuste) { pintar(t("hecho"), []); setTimeout(ocultar, 5000); }
        pintarAjuste(registro, clave);
      });
    }).then(null, function () {
      pintar(t("error"), [
        ["primario", t("activar"), function (ev) { activar(registro, clave, ev.currentTarget, enCaja); }],
        ["secundario", t("ahoraNo"), esAjuste ? function () { pintarAjuste(registro, clave); } : descartar]
      ], enCaja);
    });
  }

  // ---------- Control permanente (al pie de la pantalla) ----------
  // La tarjeta de arriba se ensena una vez y se va: quien dijo "Ahora no", o
  // bloqueo el permiso sin querer, se quedaba sin avisos de ronda para siempre
  // y sin ningun sitio donde volver a activarlos. Esto esta siempre a la vista
  // y dice en que estado estan.
  function cajaAjuste() { return document.getElementById("ajuste-notificaciones"); }

  function pintarAjuste(registro, clave) {
    var c = cajaAjuste();
    if (!c || !token()) return;
    if (!soportado) {
      pintar(esIOS && !instalada ? t("ios") : t("sinSoporte"), [], c, t("ajusteTitulo"));
      return;
    }
    var permiso = Notification.permission;
    if (permiso === "granted" && leer(CLAVE_APAGADO) !== "1") {
      pintar(t("ajusteActivas"), [
        ["secundario", t("ajusteApagar"), function (ev) { apagar(registro, clave, ev.currentTarget); }]
      ], c, t("ajusteTitulo"));
      return;
    }
    if (permiso === "denied") {
      // "Comprobar": tras tocar los permisos del navegador, sin recargar.
      pintar(t("ajusteBloqueadas"), [
        ["secundario", t("ajusteComprobar"), function () { pintarAjuste(registro, clave); }]
      ], c, t("ajusteTitulo"));
      return;
    }
    pintar(permiso === "granted" ? t("ajusteApagados") : t("ajusteApagadas"), [
      ["primario", t("activar"), function (ev) { activar(registro, clave, ev.currentTarget, c); }]
    ], c, t("ajusteTitulo"));
  }

  /** Quita la suscripcion de este navegador y la del servidor. */
  function apagar(registro, clave, boton) {
    var c = cajaAjuste();
    if (boton) { boton.disabled = true; boton.textContent = t("activando"); }
    var fallo = function () {
      if (boton) boton.disabled = false;
      pintar(t("ajusteNoApagado"), [
        ["secundario", t("ajusteComprobar"), function () { pintarAjuste(registro, clave); }]
      ], c, t("ajusteTitulo"));
    };
    registro.pushManager.getSubscription().then(function (sus) {
      if (!sus) return { ok: true };
      var endpoint = sus.endpoint;
      return sus.unsubscribe().then(null, function () { return true; }).then(function () {
        return pedir("/api/evento/notificaciones", "DELETE", { endpoint: endpoint });
      });
    }).then(function (r) {
      if (r && r.ok === false) { fallo(); return; }
      if (boton) boton.disabled = false;
      // El permiso del navegador sigue dado: sin esta marca, la proxima visita
      // la volveria a activar sola.
      guardar(CLAVE_APAGADO, "1");
      guardar(CLAVE_SUSCRITO, "");
      pintar(t("ajusteApagados"), [
        ["primario", t("activar"), function (ev) { activar(registro, clave, ev.currentTarget, c); }]
      ], c, t("ajusteTitulo"));
    }, fallo);
  }

  // En iOS, "Anadir a pantalla de inicio" guarda la URL que se esta viendo, y la
  // app instalada no comparte almacenamiento con Safari: se deja el token en la
  // URL (index.html lo quita al entrar) para que el icono abra la pantalla del
  // jugador ya identificada.
  function prepararParaPantallaDeInicio() {
    try {
      var tk = token();
      if (tk && !/[#&]t=/.test(location.hash || "")) history.replaceState(null, "", location.pathname + location.search + "#t=" + tk);
    } catch (e) {}
    if (!document.querySelector('link[rel="manifest"]')) {
      var enlace = document.createElement("link");
      enlace.rel = "manifest";
      enlace.href = "/evento/manifest.webmanifest";
      document.head.appendChild(enlace);
    }
    if (!document.querySelector('meta[name="apple-mobile-web-app-capable"]')) {
      var meta = document.createElement("meta");
      meta.name = "apple-mobile-web-app-capable";
      meta.content = "yes";
      document.head.appendChild(meta);
    }
  }

  // ---------- Instalar como app ----------
  var avisoInstalar = null; // el evento beforeinstallprompt, guardado para usarlo con el boton
  window.addEventListener("beforeinstallprompt", function (ev) {
    ev.preventDefault();
    avisoInstalar = ev;
    ofrecerInstalar();
  });
  window.addEventListener("appinstalled", function () {
    avisoInstalar = null;
    var c = cajaInstalar();
    if (c) { pintar(t("instalada"), [], c, t("instalarTitulo")); setTimeout(function () { c.classList.add("hidden"); }, 5000); }
  });

  function ofrecerInstalar() {
    if (!token() || instalada || leer(CLAVE_INSTALAR_DESCARTE) === "1") return;
    var c = cajaInstalar();
    if (!c) return;
    var noAhora = function () { guardar(CLAVE_INSTALAR_DESCARTE, "1"); c.classList.add("hidden"); };
    if (avisoInstalar) {
      pintar(t("instalarTexto"), [
        ["primario", t("instalar"), function () {
          var aviso = avisoInstalar;
          avisoInstalar = null;
          aviso.prompt();
          (aviso.userChoice || Promise.resolve({})).then(function (r) {
            if (r && r.outcome === "dismissed") noAhora();
          });
        }],
        ["secundario", t("ahoraNo"), noAhora]
      ], c, t("instalarTitulo"));
    } else if (esIOS) {
      // Safari no deja instalar desde la pagina: se explica y se deja el token
      // en la direccion para que el icono abra la mesa ya identificada.
      prepararParaPantallaDeInicio();
      pintar(t("instalarIOS"), [["secundario", t("entendido"), noAhora]], c, t("instalarTitulo"));
    }
  }

  function arrancar() {
    if (!token() || !caja()) return;
    ofrecerInstalar();
    // El service worker tambien hace falta para poder instalar la app, aunque
    // no haya notificaciones.
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/evento/sw.js", { scope: "/evento/" }).then(null, function () {});
    var descartado = leer(CLAVE_DESCARTE) === "1";

    pedir("/api/evento/notificaciones/clave").then(function (r) {
      // Token no valido o servidor sin claves: no se ofrece nada.
      if (!r.ok || !r.datos.clave_publica) return;
      var clave = r.datos.clave_publica;

      if (!soportado) {
        pintarAjuste(null, clave);
        if (descartado) return;
        if (esIOS && !instalada) {
          // La tarjeta de instalar ya lo explica: con la app instalada se ofrecen.
          return;
        } else {
          pintar(t("sinSoporte"), [["secundario", t("entendido"), descartar]]);
        }
        return;
      }

      navigator.serviceWorker.register("/evento/sw.js", { scope: "/evento/" }).then(function (registro) {
        pintarAjuste(registro, clave);
        var permiso = Notification.permission;
        if (permiso === "granted") {
          // Ya concedido: renovar en silencio, salvo que los haya apagado el
          // mismo desde el control de abajo.
          if (leer(CLAVE_APAGADO) === "1") return;
          suscribir(registro, clave).then(function (sus) { return enviarAlServidor(sus, false); }).then(null, function () {});
          return;
        }
        if (permiso === "denied" || descartado) return;
        // El permiso se pide solo con el boton. Antes se pedia tambien con el
        // primer toque en cualquier parte de la pantalla, y ese dialogo sin
        // venir a cuento se llevaba muchos "Bloquear" sin querer: una vez
        // bloqueado, el jugador se quedaba sin avisos de ronda.
        pintar(t("texto"), [
          ["primario", t("activar"), function (ev) { activar(registro, clave, ev.currentTarget); }],
          ["secundario", t("ahoraNo"), descartar]
        ]);
      }).then(null, function () {});
    });
  }

  // Para quien cambie el idioma de la pagina: repinta y avisa al servidor.
  window.OraculoNotificaciones = {
    actualizarIdioma: function () {
      var c = caja();
      if (c && !c.classList.contains("hidden")) { ocultar(); }
      var ci = document.getElementById("aviso-instalar");
      if (ci && !ci.classList.contains("hidden")) ofrecerInstalar();
      if (!soportado || Notification.permission !== "granted") { arrancar(); return; }
      navigator.serviceWorker.getRegistration("/evento/").then(function (registro) {
        if (!registro) return;
        pedir("/api/evento/notificaciones/clave").then(function (r) {
          if (r.ok && r.datos.clave_publica) pintarAjuste(registro, r.datos.clave_publica);
        });
        if (leer(CLAVE_APAGADO) === "1") return;
        return registro.pushManager.getSubscription().then(function (sus) { if (sus) return enviarAlServidor(sus, true); });
      }).then(null, function () {});
    }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arrancar);
  else arrancar();
})();
