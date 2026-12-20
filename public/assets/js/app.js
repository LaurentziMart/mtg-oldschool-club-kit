(function () {
  "use strict";

  var STORAGE_KEY = "oraculo-language";
  var DEFAULT_LANG = "es";
  var languages = window.ORACULO_LANGUAGES || [];
  var shared = window.ORACULO_SHARED || {};
  var i18n = window.ORACULO_I18N || {};
  var state = {
    lang: resolveInitialLanguage()
  };

  function resolveInitialLanguage() {
    var saved = localStorage.getItem(STORAGE_KEY);
    if (saved && i18n[saved]) {
      return saved;
    }

    var browserLang = (navigator.language || DEFAULT_LANG).slice(0, 2);
    return i18n[browserLang] ? browserLang : DEFAULT_LANG;
  }

  function currentCopy() {
    return i18n[state.lang] || i18n[DEFAULT_LANG];
  }

  function readPath(source, path) {
    return path.split(".").reduce(function (value, part) {
      return value && Object.prototype.hasOwnProperty.call(value, part) ? value[part] : undefined;
    }, source);
  }

  function text(path) {
    var value = readPath(currentCopy(), path);
    return typeof value === "string" ? value : "";
  }

  function createElement(tag, className, content) {
    var element = document.createElement(tag);
    if (className) {
      element.className = className;
    }
    if (content !== undefined) {
      element.textContent = content;
    }
    return element;
  }

  function applyStaticTranslations() {
    document.documentElement.lang = state.lang;
    document.title = text("meta.title") || "Oráculo del Norte Clandestina";

    var description = document.querySelector('meta[name="description"]');
    if (description) {
      description.setAttribute("content", text("meta.description"));
    }

    document.querySelectorAll("[data-i18n]").forEach(function (node) {
      node.textContent = text(node.getAttribute("data-i18n"));
    });

    document.querySelectorAll("[data-i18n-placeholder]").forEach(function (node) {
      node.setAttribute("placeholder", text(node.getAttribute("data-i18n-placeholder")));
    });

    document.querySelectorAll("[data-i18n-alt]").forEach(function (node) {
      node.setAttribute("alt", text(node.getAttribute("data-i18n-alt")));
    });

    document.querySelectorAll("[data-i18n-aria-label]").forEach(function (node) {
      node.setAttribute("aria-label", text(node.getAttribute("data-i18n-aria-label")));
    });
  }

  function renderLanguageSwitchers() {
    document.querySelectorAll("[data-language-switcher]").forEach(function (switcher) {
      switcher.innerHTML = "";
      languages.forEach(function (language) {
        var button = createElement("button", "language-button", language.label);
        button.type = "button";
        button.setAttribute("lang", language.code);
        button.setAttribute("aria-label", text("language.changeTo") + " " + language.name);
        button.title = language.name;
        button.dataset.lang = language.code;
        if (language.code === state.lang) {
          button.classList.add("is-active");
          button.setAttribute("aria-current", "true");
        }
        button.addEventListener("click", function () {
          setLanguage(language.code);
        });
        switcher.appendChild(button);
      });
    });
  }

  function navLabel(item) {
    return text("nav." + item.id);
  }

  function createNavLink(item, mobile) {
    var link = document.createElement("a");
    link.href = item.href;
    link.className = mobile ? "mobile-nav__link" : "nav-link";
    link.dataset.section = item.id;

    var icon = createElement("span", mobile ? "mobile-nav__icon" : "nav-link__icon", item.icon);
    icon.setAttribute("aria-hidden", "true");

    var label = createElement("span", mobile ? "mobile-nav__label" : "nav-link__label", navLabel(item));

    link.appendChild(icon);
    link.appendChild(label);
    return link;
  }

  function renderNavigation() {
    var desktop = document.getElementById("desktop-nav");
    var mobile = document.getElementById("mobile-nav");
    if (desktop) {
      desktop.innerHTML = "";
      shared.navItems.forEach(function (item) {
        desktop.appendChild(createNavLink(item, false));
      });
    }
    if (mobile) {
      mobile.innerHTML = "";
      shared.navItems.forEach(function (item) {
        mobile.appendChild(createNavLink(item, true));
      });
    }
  }

  function renderGallery() {
    var grid = document.getElementById("gallery-grid");
    if (!grid) {
      return;
    }

    grid.innerHTML = "";
    shared.galleryOrder.forEach(function (id) {
      var itemCopy = readPath(currentCopy(), "gallery.items." + id);
      var media = shared.galleryMedia[id];
      if (!itemCopy || !media) {
        return;
      }

      var card = createElement("article", "gallery-card" + (media.featured ? " gallery-card--featured" : ""));
      var imageWrap = createElement("div", "gallery-card__image");
      var image = document.createElement("img");
      image.src = media.image;
      image.alt = "";
      image.loading = media.featured ? "eager" : "lazy";
      imageWrap.appendChild(image);

      var content = createElement("div", "gallery-card__content");
      content.appendChild(createElement("span", "gallery-card__tag", itemCopy.tag));
      content.appendChild(createElement("h3", "", itemCopy.title));
      content.appendChild(createElement("p", "", itemCopy.text));

      card.appendChild(imageWrap);
      card.appendChild(content);

      if (media.watcher) {
        var watcher = createElement("span", "gallery-card__watcher", "☾");
        watcher.setAttribute("aria-hidden", "true");
        card.appendChild(watcher);
      }

      grid.appendChild(card);
    });
  }

  function renderEvents() {
    var list = document.getElementById("events-list");
    if (!list) {
      return;
    }

    list.innerHTML = "";
    shared.eventOrder.forEach(function (id) {
      var eventCopy = readPath(currentCopy(), "events.items." + id);
      if (!eventCopy) {
        return;
      }

      var card = createElement("article", "event-card");
      card.appendChild(createElement("h3", "", eventCopy.title));
      card.appendChild(createElement("p", "", eventCopy.description));

      var details = document.createElement("dl");
      [
        ["date", eventCopy.date],
        ["place", eventCopy.place],
        ["format", eventCopy.format]
      ].forEach(function (row) {
        var wrapper = createElement("div", "event-card__row");
        wrapper.appendChild(createElement("dt", "", text("events.fields." + row[0])));
        wrapper.appendChild(createElement("dd", "", row[1]));
        details.appendChild(wrapper);
      });

      var cta = createElement("a", "gem-button", text("events.cta"));
      cta.href = "#contact";

      card.appendChild(details);
      card.appendChild(cta);
      list.appendChild(card);
    });
  }

  function renderSocialLinks() {
    var list = document.getElementById("social-links");
    if (!list) {
      return;
    }

    list.innerHTML = "";
    shared.socialLinks.forEach(function (item) {
      var link = document.createElement("a");
      link.className = "social-link";
      link.href = item.href;
      if (item.href.indexOf("http") === 0) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }

      var icon = createElement("span", "", item.icon);
      icon.setAttribute("aria-hidden", "true");
      link.appendChild(icon);
      link.appendChild(createElement("span", "", text("contact.socials." + item.id)));
      list.appendChild(link);
    });
  }

  function setLanguage(lang) {
    if (!i18n[lang]) {
      return;
    }
    state.lang = lang;
    localStorage.setItem(STORAGE_KEY, lang);
    renderAll();
  }

  function renderAll() {
    applyStaticTranslations();
    renderNavigation();
    renderLanguageSwitchers();
    renderGallery();
    renderEvents();
    renderSocialLinks();
    bindActiveNavigation();
    document.dispatchEvent(new CustomEvent("oraculo:rendered", { detail: { lang: state.lang } }));
  }

  function bindActiveNavigation() {
    var links = document.querySelectorAll("[data-section]");
    var sections = Array.prototype.map.call(links, function (link) {
      return document.getElementById(link.dataset.section);
    }).filter(Boolean);

    if (!("IntersectionObserver" in window) || sections.length === 0) {
      return;
    }

    if (window.__oraculoObserver) {
      window.__oraculoObserver.disconnect();
    }

    window.__oraculoObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) {
          return;
        }
        links.forEach(function (link) {
          var active = link.dataset.section === entry.target.id;
          link.classList.toggle("is-active", active);
          if (active) {
            link.setAttribute("aria-current", "page");
          } else {
            link.removeAttribute("aria-current");
          }
        });
      });
    }, {
      rootMargin: "-35% 0px -55% 0px",
      threshold: 0
    });

    sections.forEach(function (section) {
      window.__oraculoObserver.observe(section);
    });
  }

  function bindContactForm() {
    var form = document.getElementById("contact-form");
    var status = document.getElementById("form-status");
    if (!form) {
      return;
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (!form.reportValidity()) {
        return;
      }

      var data = new FormData(form);
      var body = [
        text("contact.mailIntro"),
        "",
        text("contact.nameLabel") + ": " + data.get("name"),
        text("contact.emailLabel") + ": " + data.get("email"),
        "",
        text("contact.messageLabel") + ":",
        data.get("message")
      ].join("\n");

      if (status) {
        status.textContent = text("contact.statusMailto");
      }

      window.location.href = "mailto:" + shared.contactEmail +
        "?subject=" + encodeURIComponent(text("contact.mailSubject")) +
        "&body=" + encodeURIComponent(body);
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    renderAll();
    bindContactForm();
  });
})();
