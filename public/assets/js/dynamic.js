/**
 * Contenido dinámico del Oráculo del Norte.
 * Lee blog, eventos y galerías desde la API (/api/*) servida por Cloudflare Functions + D1.
 *
 * - Si la API responde, sustituye eventos y galería por el contenido de la base de datos
 *   y rellena la bitácora (blog).
 * - Si la API no está disponible (p. ej. abriendo index.html como archivo local),
 *   deja el contenido estático de site-data.js intacto.
 */
(function () {
  "use strict";

  var DEFAULT_LANG = "es";
  var cache = { posts: undefined, events: undefined, galleries: undefined };
  var loaded = false;

  function currentLang() {
    var i18n = window.ORACULO_I18N || {};
    var saved = null;
    try {
      saved = localStorage.getItem("oraculo-language");
    } catch (e) {}
    if (saved && i18n[saved]) return saved;
    var browser = (navigator.language || DEFAULT_LANG).slice(0, 2);
    return i18n[browser] ? browser : DEFAULT_LANG;
  }

  function label(path) {
    var i18n = window.ORACULO_I18N || {};
    var copy = i18n[currentLang()] || i18n[DEFAULT_LANG] || {};
    return path.split(".").reduce(function (v, p) {
      return v && Object.prototype.hasOwnProperty.call(v, p) ? v[p] : undefined;
    }, copy) || "";
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  // ---------- COMPARTIR + ENLACES PROFUNDOS ----------
  function scrollToId(id) {
    var e = document.getElementById(id);
    if (e) e.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function toast(msg) {
    var t = document.getElementById("oraculo-toast");
    if (!t) { t = el("div", "oraculo-toast"); t.id = "oraculo-toast"; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add("is-visible");
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove("is-visible"); }, 2200);
  }

  function shareUrl(type, id) {
    return location.origin + location.pathname + "?" + type + "=" + id;
  }

  function shareItem(type, id, title) {
    var url = shareUrl(type, id);
    if (navigator.share) {
      navigator.share({ title: title || document.title, url: url }).catch(function () {});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(
        function () { toast(label("share.copied")); },
        function () { window.prompt("Copia el enlace:", url); }
      );
    } else {
      window.prompt("Copia el enlace:", url);
    }
  }

  function shareButton(type, id, title) {
    var b = el("button", "share-btn", "⤴ " + label("share.button"));
    b.type = "button";
    b.setAttribute("aria-label", label("share.button"));
    b.addEventListener("click", function (e) { e.stopPropagation(); shareItem(type, id, title); });
    return b;
  }

  function highlight(node) {
    node.classList.add("share-highlight");
    setTimeout(function () { node.classList.remove("share-highlight"); }, 2600);
  }

  var deepLinkDone = false;
  function handleDeepLink() {
    if (deepLinkDone) return;
    var params;
    try { params = new URLSearchParams(location.search); } catch (e) { return; }
    var galeria = params.get("galeria"), evento = params.get("evento"), entrada = params.get("entrada");
    if (!galeria && !evento && !entrada) return;
    deepLinkDone = true;
    setTimeout(function () {
      if (galeria && Array.isArray(cache.galleries)) {
        var g = cache.galleries.filter(function (x) { return String(x.id) === String(galeria); })[0];
        if (g && (g.photos || []).length) { scrollToId("gallery"); openLightbox(g, 0); return; }
      }
      if (entrada && Array.isArray(cache.posts)) {
        var p = cache.posts.filter(function (x) { return String(x.id) === String(entrada); })[0];
        if (p) { scrollToId("blog"); openPost(p, true); return; }
      }
      if (evento) {
        var ecard = document.querySelector('.event-card[data-event-id="' + evento + '"]');
        if (ecard) { scrollToId("events"); ecard.scrollIntoView({ behavior: "smooth", block: "center" }); highlight(ecard); }
      }
    }, 350);
  }

  function fetchJSON(url) {
    return fetch(url, { credentials: "same-origin" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .catch(function () {
        return null;
      });
  }

  // ---------- BLOG ----------
  function renderBlog() {
    var list = document.getElementById("blog-list");
    if (!list) return;
    var posts = cache.posts;

    // API no disponible o vacía
    if (posts === null || (Array.isArray(posts) && posts.length === 0)) {
      list.innerHTML = "";
      list.appendChild(el("p", "blog-empty", label("blog.empty")));
      return;
    }
    if (!Array.isArray(posts)) return; // aún cargando

    list.innerHTML = "";
    posts.forEach(function (post) {
      var card = el("article", "blog-card");
      card.dataset.postId = post.id;

      if (post.cover_image) {
        var media = el("div", "blog-card__media");
        var img = document.createElement("img");
        img.src = post.cover_image;
        img.alt = "";
        img.loading = "lazy";
        media.appendChild(img);
        card.appendChild(media);
      }

      var content = el("div", "blog-card__content");
      if (post.created_at) {
        content.appendChild(el("span", "blog-card__date", formatDate(post.created_at)));
      }
      content.appendChild(el("h3", "blog-card__title", post.title));
      if (post.excerpt) content.appendChild(el("p", "blog-card__excerpt", post.excerpt));

      // Título clicable + botón "Leer más": abren la entrada completa.
      var titleEl = content.querySelector(".blog-card__title");
      if (titleEl) {
        titleEl.style.cursor = "pointer";
        titleEl.addEventListener("click", function () { openPost(post); });
      }

      var readMore = el("button", "stone-link blog-card__toggle", label("blog.readMore"));
      readMore.type = "button";
      readMore.addEventListener("click", function () { openPost(post); });

      content.appendChild(readMore);
      content.appendChild(shareButton("entrada", post.id, post.title));

      card.appendChild(content);
      list.appendChild(card);
    });
  }

  function formatDate(iso) {
    // iso viene como "YYYY-MM-DD HH:MM:SS" desde SQLite
    var d = new Date(String(iso).replace(" ", "T") + "Z");
    if (isNaN(d.getTime())) return "";
    try {
      return d.toLocaleDateString(currentLang(), { year: "numeric", month: "long", day: "numeric" });
    } catch (e) {
      return d.toISOString().slice(0, 10);
    }
  }

  // ---------- EVENTOS (sobrescribe el estático si hay datos en BD) ----------
  function renderEvents() {
    var events = cache.events;
    if (!Array.isArray(events) || events.length === 0) return; // deja el estático
    var listNode = document.getElementById("events-list");
    if (!listNode) return;

    listNode.innerHTML = "";
    events.forEach(function (ev) {
      var card = el("article", "event-card");
      card.dataset.eventId = ev.id;
      card.appendChild(el("h3", "", ev.title));
      if (ev.description) card.appendChild(el("p", "", ev.description));

      var dl = document.createElement("dl");
      [
        ["date", ev.event_date],
        ["place", ev.place],
        ["format", ev.format]
      ].forEach(function (row) {
        if (!row[1]) return;
        var wrap = el("div", "event-card__row");
        wrap.appendChild(el("dt", "", label("events.fields." + row[0])));
        wrap.appendChild(el("dd", "", row[1]));
        dl.appendChild(wrap);
      });

      card.appendChild(dl);
      if (ev.closed) {
        card.appendChild(el("span", "event-card__closed", label("events.closed")));
      } else {
        var cta = el("button", "gem-button", label("events.cta"));
        cta.type = "button";
        cta.addEventListener("click", function () { openSignup(ev); });
        card.appendChild(cta);
      }
      card.appendChild(shareButton("evento", ev.id, ev.title));
      listNode.appendChild(card);
    });
  }

  // ---------- GALERÍA: una portada por categoría; al pulsar, se navega ----------
  function renderGallery() {
    var galleries = cache.galleries;
    if (!Array.isArray(galleries) || galleries.length === 0) return;
    var grid = document.getElementById("gallery-grid");
    if (!grid) return;

    var withPhotos = galleries.filter(function (g) { return (g.photos || []).length > 0; });
    if (!withPhotos.length) return;

    grid.innerHTML = "";
    withPhotos.forEach(function (gal, i) {
      var cover = gal.photos[0];
      var card = el("article", "gallery-card gallery-card--cover" + (i === 0 ? " gallery-card--featured" : ""));
      card.dataset.galleryId = gal.id;
      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");
      card.setAttribute("aria-label", "Abrir galería " + (gal.title || ""));

      var imageWrap = el("div", "gallery-card__image");
      var img = document.createElement("img");
      img.src = cover.url;
      img.alt = gal.title || "";
      img.loading = i === 0 ? "eager" : "lazy";
      imageWrap.appendChild(img);

      var content = el("div", "gallery-card__content");
      var count = gal.photos.length;
      content.appendChild(el("span", "gallery-card__tag", count + (count === 1 ? " foto" : " fotos")));
      if (gal.title) content.appendChild(el("h3", "", gal.title));
      if (gal.description) content.appendChild(el("p", "", gal.description));

      content.appendChild(shareButton("galeria", gal.id, gal.title));

      var enter = el("span", "gallery-card__enter", "⤢");
      enter.setAttribute("aria-hidden", "true");

      card.appendChild(imageWrap);
      card.appendChild(content);
      card.appendChild(enter);
      card.addEventListener("click", function () { openLightbox(gal, 0); });
      card.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openLightbox(gal, 0); }
      });
      grid.appendChild(card);
    });
  }

  // ---------- VISOR (lightbox) con navegación entre fotos ----------
  var lb = null;
  function ensureLightbox() {
    if (lb) return lb;
    var overlay = el("div", "lightbox");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.hidden = true;
    overlay.innerHTML =
      '<button class="lightbox__close" type="button" aria-label="Cerrar">✕</button>' +
      '<button class="lightbox__nav lightbox__nav--prev" type="button" aria-label="Anterior">‹</button>' +
      '<figure class="lightbox__stage"><img class="lightbox__img" alt=""><figcaption class="lightbox__cap"></figcaption></figure>' +
      '<button class="lightbox__nav lightbox__nav--next" type="button" aria-label="Siguiente">›</button>' +
      '<div class="lightbox__counter"></div>';
    document.body.appendChild(overlay);
    lb = {
      overlay: overlay,
      img: overlay.querySelector(".lightbox__img"),
      cap: overlay.querySelector(".lightbox__cap"),
      counter: overlay.querySelector(".lightbox__counter"),
      prev: overlay.querySelector(".lightbox__nav--prev"),
      next: overlay.querySelector(".lightbox__nav--next"),
      photos: [], index: 0, title: ""
    };
    overlay.querySelector(".lightbox__close").addEventListener("click", closeLightbox);
    lb.prev.addEventListener("click", function (e) { e.stopPropagation(); step(-1); });
    lb.next.addEventListener("click", function (e) { e.stopPropagation(); step(1); });
    overlay.addEventListener("click", function (e) { if (e.target === overlay) closeLightbox(); });
    document.addEventListener("keydown", function (e) {
      if (overlay.hidden) return;
      if (e.key === "Escape") closeLightbox();
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
    });
    return lb;
  }
  function showPhoto() {
    var p = lb.photos[lb.index];
    if (!p) return;
    lb.img.src = p.url;
    lb.img.alt = p.caption || lb.title || "";
    lb.cap.textContent = p.caption || "";
    lb.cap.style.display = p.caption ? "" : "none";
    lb.counter.textContent = lb.index + 1 + " / " + lb.photos.length + (lb.title ? " · " + lb.title : "");
    var multi = lb.photos.length > 1;
    lb.prev.style.display = multi ? "" : "none";
    lb.next.style.display = multi ? "" : "none";
  }
  function step(delta) {
    if (!lb || !lb.photos.length) return;
    lb.index = (lb.index + delta + lb.photos.length) % lb.photos.length;
    showPhoto();
  }
  function openLightbox(gallery, startIndex) {
    ensureLightbox();
    lb.photos = gallery.photos || [];
    lb.title = gallery.title || "";
    lb.index = startIndex || 0;
    if (!lb.photos.length) return;
    lb.overlay.hidden = false;
    document.body.style.overflow = "hidden";
    showPhoto();
  }
  function closeLightbox() {
    if (!lb) return;
    lb.overlay.hidden = true;
    lb.img.removeAttribute("src");
    document.body.style.overflow = "";
  }

  // ---------- ENTRADA COMPLETA (vista de detalle del blog) ----------
  var postOverlay = null;
  var postPushed = false;

  function removePostOverlay() {
    if (!postOverlay) return;
    postOverlay.remove();
    postOverlay = null;
    document.body.style.overflow = "";
  }

  function closePost() {
    if (!postOverlay) return;
    removePostOverlay();
    if (postPushed) { postPushed = false; try { history.back(); } catch (e) {} }
    else { try { history.replaceState(null, "", location.pathname); } catch (e) {} }
  }

  function openPost(post, fromDeepLink) {
    if (!post) return;
    removePostOverlay();

    var overlay = el("div", "post-modal");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    var article = el("article", "post-article");
    var close = el("button", "post-article__close", "✕");
    close.type = "button";
    close.setAttribute("aria-label", label("blog.back"));
    close.addEventListener("click", closePost);
    article.appendChild(close);

    if (post.cover_image) {
      var media = el("div", "post-article__media");
      var img = document.createElement("img");
      img.src = post.cover_image; img.alt = "";
      media.appendChild(img);
      article.appendChild(media);
    }
    if (post.created_at) article.appendChild(el("p", "post-article__date", formatDate(post.created_at)));
    article.appendChild(el("h1", "post-article__title", post.title));

    var bodyWrap = el("div", "post-article__body");
    String(post.body || "").split(/\n{2,}/).forEach(function (para) {
      var t = para.trim();
      if (t) bodyWrap.appendChild(el("p", "", t));
    });
    article.appendChild(bodyWrap);

    if (post.gallery_id && Array.isArray(cache.galleries)) {
      var linked = cache.galleries.filter(function (g) { return g.id === post.gallery_id; })[0];
      if (linked && (linked.photos || []).length) {
        var gbtn = el("button", "gem-button", "❖ " + label("blog.viewGallery") + " " + linked.title);
        gbtn.type = "button";
        gbtn.addEventListener("click", function () { openLightbox(linked, 0); });
        article.appendChild(gbtn);
      }
    }

    var actions = el("div", "post-article__actions");
    var back = el("button", "stone-link", "← " + label("blog.back"));
    back.type = "button";
    back.addEventListener("click", closePost);
    actions.appendChild(back);
    actions.appendChild(shareButton("entrada", post.id, post.title));
    article.appendChild(actions);

    overlay.appendChild(article);
    overlay.addEventListener("click", function (e) { if (e.target === overlay) closePost(); });
    document.body.appendChild(overlay);
    document.body.style.overflow = "hidden";
    postOverlay = overlay;

    var already = false;
    try { already = new URLSearchParams(location.search).get("entrada") === String(post.id); } catch (e) {}
    if (fromDeepLink || already) {
      postPushed = false;
    } else {
      try { history.pushState({ entrada: post.id }, "", location.pathname + "?entrada=" + post.id); postPushed = true; }
      catch (e) { postPushed = false; }
    }
  }

  window.addEventListener("popstate", function () {
    removePostOverlay();
    postPushed = false;
    var entradaNow = null;
    try { entradaNow = new URLSearchParams(location.search).get("entrada"); } catch (e) {}
    if (entradaNow && Array.isArray(cache.posts)) {
      var p = cache.posts.filter(function (x) { return String(x.id) === entradaNow; })[0];
      if (p) openPost(p, true);
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && postOverlay) closePost();
  });

  // ---------- FORMULARIO DE SOLICITUD DE ASISTENCIA ----------
  var signupOverlay = null;

  function sLabel(k) { return label("events.signup." + k); }

  // Telefono de la solicitud: con + o 00 se manda tal cual; si no, con el
  // prefijo de pais elegido.
  function telefonoConPrefijo(prefijo, numero) {
    var n = String(numero || "").trim();
    if (/^(\+|00)/.test(n.replace(/[\s().-]/g, ""))) return n;
    return prefijo ? prefijo + " " + n : n;
  }

  function field(labelText, name, type, required, textarea) {
    var wrap = el("div", "field");
    var id = "signup-" + name;
    var lab = el("label", "", labelText);
    lab.setAttribute("for", id);
    var input = document.createElement(textarea ? "textarea" : "input");
    input.id = id; input.name = name;
    if (!textarea) input.type = type || "text";
    if (required) input.required = true;
    if (textarea) input.rows = 4;
    wrap.appendChild(lab);
    wrap.appendChild(input);
    return wrap;
  }

  function closeSignup() {
    if (signupOverlay) { signupOverlay.remove(); signupOverlay = null; document.body.style.overflow = ""; }
  }

  function openSignup(ev) {
    closeSignup();
    var overlay = el("div", "signup-modal");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    var box = el("div", "signup-box");
    var close = el("button", "signup-box__close", "✕");
    close.type = "button"; close.setAttribute("aria-label", sLabel("close"));
    close.addEventListener("click", closeSignup);
    box.appendChild(close);

    box.appendChild(el("h3", "signup-box__title", sLabel("title")));
    box.appendChild(el("p", "signup-box__event", ev.title + (ev.event_date ? " · " + ev.event_date : "")));
    box.appendChild(el("p", "signup-box__intro", sLabel("intro")));

    var form = document.createElement("form");
    form.className = "signup-form";
    form.appendChild(field(sLabel("name"), "name", "text", true, false));
    form.appendChild(field(sLabel("email"), "email", "email", true, false));
    var phone = field(sLabel("phone"), "phone", "tel", true, false);
    phone.querySelector("input").setAttribute("inputmode", "tel");
    phone.querySelector("input").setAttribute("autocomplete", "tel");
    phone.querySelector("input").maxLength = 20;
    phone.querySelector("input").placeholder = "600 123 456";
    // Prefijo de pais obligatorio (vienen jugadores de fuera): selector delante
    // del numero; con "+…" el numero se escribe entero con su prefijo.
    var prefijo = document.createElement("select");
    prefijo.name = "phone_prefix";
    prefijo.setAttribute("aria-label", "+");
    prefijo.style.cssText = "font:inherit;flex:none;max-width:8rem";
    [["+34", "🇪🇸 +34"], ["+45", "🇩🇰 +45"], ["+49", "🇩🇪 +49"], ["+44", "🇬🇧 +44"], ["+33", "🇫🇷 +33"], ["+351", "🇵🇹 +351"], ["", "+…"]].forEach(function (o) {
      var op = document.createElement("option");
      op.value = o[0];
      op.textContent = o[1];
      prefijo.appendChild(op);
    });
    var entradaTel = phone.querySelector("input");
    var filaTel = document.createElement("div");
    filaTel.style.cssText = "display:flex;gap:0.4rem;align-items:stretch";
    entradaTel.parentNode.insertBefore(filaTel, entradaTel);
    filaTel.appendChild(prefijo);
    filaTel.appendChild(entradaTel);
    entradaTel.style.flex = "1";
    entradaTel.style.minWidth = "0";
    prefijo.addEventListener("change", function () { entradaTel.placeholder = prefijo.value ? "600 123 456" : "+45 12 34 56 78"; });
    form.appendChild(phone);
    form.appendChild(field(sLabel("message"), "message", "text", false, true));

    var status = el("p", "signup-box__status");
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");

    var submit = el("button", "gem-button gem-button--wine", sLabel("submit"));
    submit.type = "submit";
    form.appendChild(submit);
    form.appendChild(status);

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!form.reportValidity()) return;
      submit.disabled = true;
      status.textContent = sLabel("sending");
      fetch("/api/events/" + ev.id + "/signups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ name: form.name.value, email: form.email.value, phone: telefonoConPrefijo(form.phone_prefix.value, form.phone.value), message: form.message.value })
      })
        .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          if (res.ok) {
            box.innerHTML = "";
            var c2 = el("button", "signup-box__close", "✕");
            c2.type = "button"; c2.addEventListener("click", closeSignup);
            box.appendChild(c2);
            box.appendChild(el("h3", "signup-box__title", sLabel("title")));
            box.appendChild(el("p", "signup-box__success", sLabel("success")));
          } else {
            status.textContent = (res.d && res.d.error) || sLabel("error");
            submit.disabled = false;
          }
        })
        .catch(function () { status.textContent = sLabel("error"); submit.disabled = false; });
    });

    box.appendChild(form);
    overlay.appendChild(box);
    overlay.addEventListener("click", function (e) { if (e.target === overlay) closeSignup(); });
    document.body.appendChild(overlay);
    document.body.style.overflow = "hidden";
    signupOverlay = overlay;
    var first = form.querySelector("input");
    if (first) first.focus();
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && signupOverlay) closeSignup();
  });

  function renderAll() {
    renderBlog();
    renderEvents();
    renderGallery();
  }

  function load() {
    if (loaded) return;
    loaded = true;
    Promise.all([
      fetchJSON("/api/posts"),
      fetchJSON("/api/events"),
      fetchJSON("/api/galleries")
    ]).then(function (res) {
      cache.posts = res[0] ? res[0].posts : null;
      cache.events = res[1] ? res[1].events : null;
      cache.galleries = res[2] ? res[2].galleries : null;
      renderAll();
      handleDeepLink();
    });
  }

  // Re-render de etiquetas (idioma) cuando app.js redibuja; el contenido de BD no cambia.
  document.addEventListener("oraculo:rendered", function () {
    renderAll();
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", load);
  } else {
    load();
  }
})();
