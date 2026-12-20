/* =========================================================
   COMPARTILHAR PROJETOS — USER-MENU.JS
   Menu da conta (clique no avatar) no estilo "Agrupado por seções":
   cabeçalho com nome/e-mail, faixa de assinatura, seções
   CONTA / GANHOS / PLANO / ADMINISTRAÇÃO com ícones e botão Sair.

   - Funciona em TODAS as páginas (index + páginas estáticas),
     pois é importado por script.js e por auth-visibility.js.
   - Não troca o HTML: apenas "veste" o #userMenu que já existe,
     então os cliques (biometria, sair, etc.) continuam iguais.
   - O CSS fica aqui dentro (injetado sozinho), com versão para
     computador e para celular, claro e escuro.
   ========================================================= */

const ICONS = {
  painel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  perfil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.2 3.6-7 8-7s8 2.8 8 7"/></svg>',
  indicacoes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/></svg>',
  ranking: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.7V17c0 .6-.5 1-1.2 1.2C7.8 18.5 7 20 7 22"/><path d="M14 14.7V17c0 .6.5 1 1.2 1.2 1 .3 1.8 1.8 1.8 3.8"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>',
  planos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>',
  avaliar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z"/></svg>',
  admin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/></svg>',
  sair: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>',
};

/* Como reconhecer cada item que já existe no menu */
const ITEMS = [
  { key: "painel", match: (el) => /tentarAcessarPainel/.test(el.getAttribute("onclick") || ""), route: "/painel", section: "Conta" },
  { key: "perfil", match: (el) => el.getAttribute("href") === "#/perfil", route: "/perfil" },
  { key: "indicacoes", match: (el) => el.getAttribute("href") === "#/indicacoes", route: "/indicacoes", section: "Ganhos" },
  { key: "ranking", match: (el) => el.getAttribute("href") === "#/ranking", route: "/ranking" },
  { key: "planos", match: (el) => el.getAttribute("href") === "#/planos", route: "/planos", section: "Plano" },
  { key: "avaliar", match: (el) => el.getAttribute("href") === "#/avaliar", route: "/avaliar" },
  { key: "admin", match: (el) => /admin\.html/.test(el.getAttribute("href") || ""), section: "Administração", adminOnly: true },
];

const CSS = `
/* ---------- Menu da conta: computador ---------- */
#userMenu.user-menu{
  width:310px;min-width:0;padding:14px 8px 10px;border-radius:22px;gap:1px;
  top:calc(100% + 12px);
  box-shadow:0 28px 60px -14px rgba(15,36,86,.38),0 3px 10px rgba(15,36,86,.08);
  max-height:calc(100dvh - var(--header-h,72px) - 24px);overflow-y:auto;overscroll-behavior:contain;
  scrollbar-width:thin;
}
#userMenu.user-menu.open{animation:umPop .16s cubic-bezier(.2,.8,.3,1)}
@keyframes umPop{from{opacity:0;transform:translateY(-6px) scale(.98)}to{opacity:1;transform:none}}

#userMenu .um-head{display:flex;align-items:center;gap:12px;padding:2px 10px 12px}
#userMenu .um-avatar{
  width:46px;height:46px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;
  background:linear-gradient(135deg,var(--blue-vibrant-1),var(--navy-800));color:#fff;
  font-family:var(--font-display);font-weight:700;font-size:16px;letter-spacing:.02em;
}
#userMenu .um-who{min-width:0;display:flex;flex-direction:column;gap:2px}
#userMenu .um-who strong{font-family:var(--font-display);font-size:15.5px;font-weight:700;color:var(--ink-900);line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#userMenu .um-who span{font-size:12.5px;color:var(--ink-500);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

#userMenu .um-sub{
  display:flex;align-items:center;justify-content:space-between;gap:10px;
  margin:0 8px 10px;padding:10px 14px;border-radius:999px;font-size:13px;font-weight:600;line-height:1.2;
}
#userMenu .um-sub.hidden{display:none}
#userMenu .um-sub.expired{background:#ffeed8;color:#8a4a00}
#userMenu .um-sub.free{background:var(--surface-alt);color:var(--ink-600)}
#userMenu .um-sub.active{background:var(--success-bg);color:var(--success)}
#userMenu .um-sub a{
  width:auto;padding:0;border-radius:0;background:none;color:inherit;font-size:13px;font-weight:700;
  text-decoration:underline;text-underline-offset:3px;white-space:nowrap;
}
#userMenu .um-sub a:hover{background:none;color:inherit;opacity:.8}
#userMenu .um-sub a.hidden{display:none}

#userMenu .um-div{height:1px;background:var(--border);margin:0 8px 2px;flex:none}
#userMenu .um-section{
  padding:12px 12px 5px;font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--ink-500);
}

#userMenu a.um-item{
  display:flex;align-items:center;gap:12px;min-height:46px;padding:5px 8px;border-radius:14px;
  font-size:14.5px;font-weight:500;color:var(--ink-900);
}
#userMenu .um-ico{
  width:34px;height:34px;border-radius:10px;flex:none;display:flex;align-items:center;justify-content:center;
  background:var(--blue-50);color:var(--blue-600);transition:background .15s,color .15s;
}
#userMenu .um-ico svg{width:18px;height:18px}
#userMenu a.um-item:hover{background:var(--blue-50);color:var(--ink-900)}
#userMenu a.um-item:hover .um-ico{background:var(--blue-100)}
#userMenu a.um-item.is-current{background:var(--blue-100);color:var(--blue-700);font-weight:700}
#userMenu a.um-item.is-current .um-ico{background:var(--surface);color:var(--blue-600)}
#userMenu a.um-item:focus-visible,#userMenu button.um-logout:focus-visible{outline:2px solid var(--blue-500);outline-offset:1px}

#userMenu button.um-logout{
  display:flex;align-items:center;justify-content:center;gap:9px;min-height:48px;margin:10px 4px 0;width:calc(100% - 8px);
  padding:10px 14px;border-radius:14px;background:var(--danger-bg);color:var(--danger);font-size:14.5px;font-weight:600;
  transition:background .15s;
}
#userMenu button.um-logout svg{width:18px;height:18px}
#userMenu button.um-logout:hover{background:var(--danger-bg);filter:brightness(.96)}

/* ---------- Menu da conta: celular ---------- */
@media (max-width:600px){
  #userMenu.user-menu{
    position:fixed;top:calc(var(--header-h,72px) + 8px);left:12px;right:12px;width:auto;max-width:none;
    padding:16px 10px 12px;border-radius:24px;
    max-height:calc(100dvh - var(--header-h,72px) - 20px);
    box-shadow:0 30px 70px -10px rgba(8,23,54,.45),0 0 0 100vmax rgba(8,23,54,.28);
  }
  #userMenu .um-head{padding:2px 10px 14px}
  #userMenu .um-who strong{font-size:16px}
  #userMenu .um-who span{font-size:13px}
  #userMenu a.um-item{min-height:50px;font-size:15.5px;gap:14px}
  #userMenu .um-ico{width:36px;height:36px}
  #userMenu .um-section{padding-top:14px}
  #userMenu button.um-logout{min-height:52px;font-size:15.5px;padding-bottom:calc(10px + env(safe-area-inset-bottom,0px))}
}
@media (max-width:359px){
  #userMenu.user-menu{left:8px;right:8px}
  #userMenu .um-sub{font-size:12px;padding:9px 12px}
}

/* ---------- Menu hambúrguer (celular): toques maiores e Sair em destaque ---------- */
@media (max-width:960px){
  .mobile-nav a,.mobile-nav button{min-height:48px;display:flex;align-items:center}
  .mobile-nav #logoutBtnMobile{
    justify-content:center;margin-top:12px;border:none;border-radius:14px;
    background:var(--danger-bg);color:var(--danger);font-weight:700;
  }
}

/* ---------- Tema escuro ---------- */
[data-theme="dark"] #userMenu.user-menu{box-shadow:0 28px 60px -14px rgba(0,0,0,.7),0 0 0 1px rgba(255,255,255,.06)}
[data-theme="dark"] #userMenu .um-sub.expired{background:rgba(255,170,60,.14);color:#ffc57a}
[data-theme="dark"] #userMenu a.um-item.is-current{color:#c9d8ff}
[data-theme="dark"] #userMenu a.um-item.is-current .um-ico{background:rgba(255,255,255,.08)}
@media (max-width:600px){
  [data-theme="dark"] #userMenu.user-menu{box-shadow:0 30px 70px -10px rgba(0,0,0,.8),0 0 0 100vmax rgba(0,0,0,.45)}
}

@media (prefers-reduced-motion:reduce){#userMenu.user-menu.open{animation:none}}
`;

function injectStyles() {
  if (document.getElementById("um-styles")) return;
  const style = document.createElement("style");
  style.id = "um-styles";
  style.textContent = CSS;
  document.head.appendChild(style);
}

function initials(name) {
  return (name || "?").split(" ").filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("");
}

function fmtDate(iso) {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleDateString("pt-BR");
}

/* Monta a estrutura nova uma única vez, reaproveitando os elementos que já existem */
function buildOnce(menu) {
  if (menu.dataset.umBuilt === "1") return;
  menu.dataset.umBuilt = "1";
  injectStyles();

  const logout = menu.querySelector("#logoutBtn");
  const links = Array.from(menu.querySelectorAll("a"));
  const frag = [];

  // Cabeçalho (avatar + nome + e-mail) e faixa de assinatura
  const head = document.createElement("div");
  head.className = "um-head";
  head.innerHTML = '<span class="um-avatar" data-um="avatar"></span><div class="um-who"><strong data-um="name"></strong><span data-um="email"></span></div>';
  const sub = document.createElement("div");
  sub.className = "um-sub hidden";
  sub.innerHTML = '<span data-um="subText"></span><a href="#/planos" data-um="subLink"></a>';
  const div = document.createElement("div");
  div.className = "um-div";
  frag.push(head, sub, div);

  // Itens com ícone, separados por seção
  links.forEach((a) => {
    const def = ITEMS.find((it) => it.match(a));
    if (!def) { frag.push(a); return; }
    if (def.section) {
      const t = document.createElement("div");
      t.className = "um-section" + (def.adminOnly ? " admin-only" : "");
      t.setAttribute("role", "presentation");
      t.textContent = def.section;
      frag.push(t);
    }
    const label = a.textContent.trim();
    a.classList.add("um-item");
    a.dataset.umRoute = def.route || "";
    a.innerHTML = '<span class="um-ico" aria-hidden="true">' + ICONS[def.key] + "</span><span>" + label + "</span>";
    frag.push(a);
  });

  if (logout) {
    logout.classList.add("um-logout");
    logout.innerHTML = '<span aria-hidden="true" style="display:flex">' + ICONS.sair + "</span><span>Sair</span>";
    frag.push(logout);
  }

  menu.replaceChildren(...frag);
  menu.setAttribute("role", "menu");

  // Marca o item da página atual (no index, a rota muda sem recarregar)
  window.addEventListener("hashchange", () => markCurrent(menu));
}

function markCurrent(menu) {
  const path = (location.hash.replace(/^#/, "").split("?")[0]) || "/";
  menu.querySelectorAll("a.um-item").forEach((a) => {
    const on = !!a.dataset.umRoute && a.dataset.umRoute === path;
    a.classList.toggle("is-current", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
}

/* Chame sempre que o cabeçalho for atualizado (login, assinatura, foto…) */
export function enhanceUserMenu(user) {
  const menu = document.getElementById("userMenu");
  if (!menu || !user) return;
  buildOnce(menu);

  const $ = (k) => menu.querySelector('[data-um="' + k + '"]');

  // Avatar, nome e e-mail
  const av = $("avatar");
  if (av) {
    if (user.avatarUrl) {
      av.textContent = "";
      av.style.background = "none";
      av.style.backgroundImage = "url('" + user.avatarUrl + "')";
      av.style.backgroundSize = "cover";
      av.style.backgroundPosition = "center";
    } else {
      av.style.backgroundImage = "none";
      av.style.background = user.avatarColor || "";
      av.textContent = initials(user.name);
    }
  }
  if ($("name")) $("name").textContent = user.name || "";
  if ($("email")) $("email").textContent = user.email || "";

  // Faixa de assinatura
  const sub = menu.querySelector(".um-sub");
  const txt = $("subText");
  const link = $("subLink");
  if (sub && txt && link) {
    const s = user.subscription;
    const active = !!(s && s.active && new Date(s.expiresAt) > new Date());
    const hadOne = !!(s && s.expiresAt);
    sub.classList.remove("hidden", "active", "expired", "free");
    link.classList.remove("hidden");
    if (user.role === "admin") {
      sub.classList.add("hidden");
    } else if (active) {
      sub.classList.add("active");
      txt.textContent = "Assinatura ativa" + (fmtDate(s.expiresAt) ? " · até " + fmtDate(s.expiresAt) : "");
      link.classList.add("hidden");
    } else if (hadOne) {
      sub.classList.add("expired");
      txt.textContent = "Assinatura expirada";
      link.textContent = "Renovar";
    } else {
      sub.classList.add("free");
      txt.textContent = "Sem assinatura";
      link.textContent = "Ver planos";
    }
  }

  markCurrent(menu);
}
