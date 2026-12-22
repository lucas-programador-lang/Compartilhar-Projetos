/* Drawer do menu mobile: fechar (X, Esc, fundo), tema e dados da conta.
   O abrir/fechar pelo hambúrguer continua sendo feito por script.js / auth-visibility.js. */
(function () {
  var nav = document.getElementById("mobileNav");
  var overlay = document.getElementById("navOverlay");
  if (!nav) return;

  function fechar() {
    nav.classList.remove("open");
    document.body.classList.remove("menu-open");
    document.body.style.overflow = "";
  }
  function sincronizar() {
    var ini = document.getElementById("avatarInitial");
    var pill = document.getElementById("subPill");
    var av = document.getElementById("mnAvatar");
    var st = document.getElementById("mnStatus");
    // Copia a bolinha do topo por inteiro: foto (se houver) ou iniciais + cor
    if (ini && av) {
      av.textContent = ini.textContent;
      av.style.background = ini.style.background;
      av.style.backgroundImage = ini.style.backgroundImage;
      av.style.backgroundSize = "cover";
      av.style.backgroundPosition = "center";
    }
    if (pill && st) { st.textContent = pill.textContent; st.className = "mn-chip " + (pill.className.match(/active|expired|free/) || [""])[0]; }
    var sw = document.getElementById("mnTheme");
    if (sw) sw.setAttribute("aria-checked", document.documentElement.getAttribute("data-theme") === "dark" ? "true" : "false");
  }

  // Quando a foto é trocada ou removida, a bolinha do menu atualiza junto
  var topo = document.getElementById("avatarInitial");
  if (topo) new MutationObserver(sincronizar).observe(topo, { attributes: true, attributeFilter: ["style"], childList: true });

  if (overlay) overlay.addEventListener("click", fechar);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && nav.classList.contains("open")) fechar(); });

  var tema = document.getElementById("mnTheme");
  if (tema) {
    var alternar = function () { var t = document.getElementById("themeToggle"); if (t) t.click(); setTimeout(sincronizar, 50); };
    tema.addEventListener("click", alternar);
    tema.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); alternar(); } });
  }

  new MutationObserver(function () { if (nav.classList.contains("open")) sincronizar(); }).observe(nav, { attributes: true, attributeFilter: ["class"] });
  sincronizar();
})();
