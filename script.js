/* =========================================================
   COMPARTILHAR PROJETOS — SCRIPT.JS (v26 - Código Completo e Corrigido)
   ========================================================= */

import { auth } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";
import {
  getDB, onDBChange, updateUserProfile, addProject, updateProject, addPost, addComment, addReply, addWithdrawalRequest, markNotificationRead, enviarNotificacaoPush, addPlatformReview, addProjectReview,
  enviarMensagemSuporte, escutarChatUsuario, marcarChatLidoUser, escutarPresencaAdmin, notificarDigitacao, reabrirChatUsuario, encerrarChatUsuario, registrarVisualizacao, toggleLike, setUserPresenceOnline
} from "./db-sync.js";
import { uid, nowISO } from "./seed.js";
import { enhanceUserMenu } from "./user-menu.js";

(function () {
  "use strict";

  const WORKER_URL = "https://api.compartilhar-projetos.com.br";
  const PLANS = {
    pTeste: { id: "pTeste", name: "Plano Teste", price: 5, days: 2 },
    p4: { id: "p4", name: "Plano 4 Dias", price: 10, days: 4 },
    p7: { id: "p7", name: "Plano 7 Dias", price: 20, days: 7 },
    pMensal: { id: "pMensal", name: "Plano Mensal", price: 50, days: 30 },
  };
  const COMMISSION_RATE = 0.3;
  const MIN_WITHDRAW = 10;

  // VARIÁVEIS GLOBAIS
  let db = null;
  let firebaseUser = null;
  let authReady = false;
  let dbReady = false;
  let chatListenerUnsubscribe = null;
  let pendingImages = [];
  let notifBellBound = false;
  let pendingDataRender = false;
  let qrCodeLibPromise = null;
  let audioCtx = null;

  // =========================================================
  // FUNÇÕES UTILITÁRIAS E DE USUÁRIO
  // =========================================================
  function currentUser() {
    if (!firebaseUser || !db || !db.myProfile) return null;
    return db.myProfile.id === firebaseUser.uid ? db.myProfile : null;
  }
  
  function logoutUser() { return signOut(auth); }
  function isSubscriptionActive(user) { return !!(user && user.subscription && user.subscription.active && new Date(user.subscription.expiresAt) > new Date()); }
  function canPublish(user) { return user && (user.role === "admin" || isSubscriptionActive(user)); }

  function escapeHtml(str) { return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"); }
  function fmtDate(iso) { return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }); }
  function fmtDateTime(iso) { const d = new Date(iso); return d.toLocaleDateString("pt-BR") + " às " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); }

  function timeAgo(isoString) {
    const seconds = Math.round((new Date() - new Date(isoString)) / 1000);
    const minutes = Math.round(seconds / 60);
    const hours = Math.round(minutes / 60);
    const days = Math.round(hours / 24);
    if (seconds < 60) return "Agora mesmo"; if (minutes < 60) return `Há ${minutes} min`; if (hours < 24) return `Há ${hours} h`; if (days === 1) return "Ontem"; if (days < 7) return `Há ${days} dias`;
    return fmtDate(isoString);
  }

  function fmtBRL(v) { return (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
  function initials(name) { return (name || "?").split(" ").filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join(""); }
  // Usado em toda bolha de avatar do site: se a pessoa tem avatarUrl (foto
  // de perfil), mostra a foto cobrindo o círculo; senão, volta pro
  // comportamento de sempre (iniciais + cor de fundo).
  function avatarVisual(user) {
    if (user && user.avatarUrl) return { style: `background-image:url('${user.avatarUrl}');background-size:cover;background-position:center;`, text: "" };
    return { style: `background:${(user && user.avatarColor) || "#888"}`, text: initials(user ? user.name : "?") };
  }
  
  function toast(msg, type) {
    const stack = document.getElementById("toastStack"); if (!stack) return;
    const icon = type === "success" ? "✓" : type === "error" ? "✕" : "i";
    const el = document.createElement("div");
    el.className = "toast" + (type ? " " + type : "");
    el.innerHTML = `<span class="toast-icon">${icon}</span><span class="toast-text">${escapeHtml(msg)}</span>`;
    stack.appendChild(el); setTimeout(() => { el.classList.add("leaving"); setTimeout(() => el.remove(), 220); }, 3600);
  }

  // Copia um texto no computador, no celular e dentro do app Android.
  // Tenta a área de transferência moderna e, se o navegador recusar,
  // usa o método antigo (campo escondido + execCommand).
  function copiarTexto(texto, mensagem) {
    const ok = () => toast(mensagem || "Copiado!", "success");
    const reserva = () => {
      const campo = document.createElement("textarea");
      campo.value = texto; campo.setAttribute("readonly", "");
      campo.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
      document.body.appendChild(campo); campo.focus(); campo.select(); campo.setSelectionRange(0, texto.length);
      let copiou = false;
      try { copiou = document.execCommand("copy"); } catch (e) { copiou = false; }
      campo.remove();
      if (copiou) ok(); else toast("Não consegui copiar. Toque e segure o link para copiar.", "error");
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(texto).then(ok).catch(reserva);
    else reserva();
  }

  // Abre o "compartilhar" do celular/app; se não existir, copia o link.
  function compartilharConteudo(titulo, texto, url) {
    if (typeof Android !== "undefined" && Android.compartilhar) { Android.compartilhar(titulo, texto, url); return; }
    if (navigator.share) {
      navigator.share({ title: titulo, text: texto, url }).catch((err) => { if (err && err.name !== "AbortError") copiarTexto(url, "Link copiado!"); });
      return;
    }
    copiarTexto(url, "Link copiado!");
  }

  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }
  function categoryName(id) { const c = db.categories.find((c) => c.id === id); return c ? c.name : "Geral"; }
  function userById(id) { return (db.publicProfiles || []).find((u) => u.id === id); }
  function getStarSvg(size, isFull) { return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${isFull ? '#facc15' : 'none'}" stroke="${isFull ? '#facc15' : '#475569'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block; flex-shrink:0;"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`; }
  function getPfStarSvg(isFull) { return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="${isFull ? "#ffd257" : "none"}" stroke="${isFull ? "#ffd257" : "rgba(255,255,255,.6)"}" stroke-width="1.4" stroke-linejoin="round"><path d="M12 2.8l2.85 5.9 6.45.9-4.7 4.5 1.15 6.4L12 17.4l-5.75 3.1 1.15-6.4L2.7 9.6l6.45-.9z"/></svg>`; }
  function fileToDataURL(file) { return new Promise((res, rej) => { const reader = new FileReader(); reader.onload = () => res(reader.result); reader.onerror = rej; reader.readAsDataURL(file); }); }
  // Versão com compressão para fotos do chat de suporte: redimensiona
  // para no máximo 1280px no lado maior e reexporta como JPEG a 70% de
  // qualidade, para não sobrecarregar o Realtime Database com fotos de
  // celular de vários MB.
  // Tela de recorte de foto de perfil: a pessoa arrasta pra posicionar e
  // usa um controle de zoom, igual Instagram/Facebook. Devolve uma
  // Promise com a data: URL já recortada (quadrada, JPEG) pronta pra
  // salvar, ou null se a pessoa cancelar.
  function openAvatarCropper(file) {
    return new Promise((resolve, reject) => {
      const VIEWPORT = 260; // tamanho exibido na tela, em px
      const OUTPUT = 480;   // tamanho final exportado, em px (quadrado)

      let overlay = qs("#avatarCropOverlay");
      if (!overlay) {
        overlay = document.createElement("div");
        overlay.className = "confirm-overlay";
        overlay.id = "avatarCropOverlay";
        overlay.innerHTML = `<div class="confirm-box" style="max-width:340px">
          <h3>Ajustar foto</h3>
          <p style="margin-bottom:14px">Arraste a foto pra posicionar e use o controle pra dar zoom.</p>
          <div id="avatarCropViewport" style="width:${VIEWPORT}px;height:${VIEWPORT}px;border-radius:50%;overflow:hidden;margin:0 auto 16px;position:relative;background:#15151a;touch-action:none;cursor:grab;">
            <img id="avatarCropImg" alt="" draggable="false" style="position:absolute;max-width:none;max-height:none;user-select:none;pointer-events:none;">
          </div>
          <input type="range" id="avatarCropZoom" min="100" max="300" value="100" style="width:100%;margin-bottom:20px">
          <div class="confirm-actions"><button class="btn btn-ghost btn-block" id="avatarCropCancelBtn" type="button">Cancelar</button><button class="btn btn-primary btn-block" id="avatarCropConfirmBtn" type="button">Usar esta foto</button></div>
        </div>`;
        document.body.appendChild(overlay);
      }

      const viewport = qs("#avatarCropViewport", overlay);
      const img = qs("#avatarCropImg", overlay);
      const zoomSlider = qs("#avatarCropZoom", overlay);
      const confirmBtn = qs("#avatarCropConfirmBtn", overlay);
      const cancelBtn = qs("#avatarCropCancelBtn", overlay);

      let naturalW = 0, naturalH = 0, baseScale = 1, offsetX = 0, offsetY = 0;
      let dragging = false, dragStartX = 0, dragStartY = 0, offsetStartX = 0, offsetStartY = 0;

      function currentScale() { return baseScale * (parseInt(zoomSlider.value, 10) / 100); }

      function clamp() {
        const scale = currentScale();
        const dispW = naturalW * scale, dispH = naturalH * scale;
        const minX = VIEWPORT - dispW, minY = VIEWPORT - dispH;
        offsetX = Math.min(0, Math.max(minX, offsetX));
        offsetY = Math.min(0, Math.max(minY, offsetY));
      }

      function applyTransform() {
        const scale = currentScale();
        img.style.width = (naturalW * scale) + "px";
        img.style.height = (naturalH * scale) + "px";
        img.style.left = offsetX + "px";
        img.style.top = offsetY + "px";
      }

      function pointFromEvent(e) {
        if (e.touches && e.touches[0]) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
        return { x: e.clientX, y: e.clientY };
      }

      function onDragStart(e) {
        dragging = true; viewport.style.cursor = "grabbing";
        const p = pointFromEvent(e); dragStartX = p.x; dragStartY = p.y;
        offsetStartX = offsetX; offsetStartY = offsetY;
      }
      function onDragMove(e) {
        if (!dragging) return;
        e.preventDefault();
        const p = pointFromEvent(e);
        offsetX = offsetStartX + (p.x - dragStartX);
        offsetY = offsetStartY + (p.y - dragStartY);
        clamp(); applyTransform();
      }
      function onDragEnd() { dragging = false; viewport.style.cursor = "grab"; }

      viewport.addEventListener("mousedown", onDragStart);
      window.addEventListener("mousemove", onDragMove);
      window.addEventListener("mouseup", onDragEnd);
      viewport.addEventListener("touchstart", onDragStart, { passive: true });
      viewport.addEventListener("touchmove", onDragMove, { passive: false });
      viewport.addEventListener("touchend", onDragEnd);

      zoomSlider.addEventListener("input", () => {
        // Mantém o ponto que está no centro do círculo fixo enquanto o
        // zoom muda, em vez de recentralizar do zero (fica mais natural).
        const scaleBefore = currentScale();
        const centerImgX = (VIEWPORT / 2 - offsetX) / scaleBefore;
        const centerImgY = (VIEWPORT / 2 - offsetY) / scaleBefore;
        const scaleAfter = baseScale * (parseInt(zoomSlider.value, 10) / 100);
        offsetX = VIEWPORT / 2 - centerImgX * scaleAfter;
        offsetY = VIEWPORT / 2 - centerImgY * scaleAfter;
        clamp(); applyTransform();
      });

      function cleanup() {
        viewport.removeEventListener("mousedown", onDragStart);
        window.removeEventListener("mousemove", onDragMove);
        window.removeEventListener("mouseup", onDragEnd);
        viewport.removeEventListener("touchstart", onDragStart);
        viewport.removeEventListener("touchmove", onDragMove);
        viewport.removeEventListener("touchend", onDragEnd);
        confirmBtn.onclick = null; cancelBtn.onclick = null;
        overlay.classList.remove("open");
      }

      confirmBtn.onclick = () => {
        const scale = currentScale();
        // Região da imagem original (em pixels de verdade) que está
        // visível dentro do círculo agora — é só isso que vai pro recorte.
        const sourceX = (0 - offsetX) / scale;
        const sourceY = (0 - offsetY) / scale;
        const sourceSize = VIEWPORT / scale;
        const canvas = document.createElement("canvas");
        canvas.width = OUTPUT; canvas.height = OUTPUT;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, sourceX, sourceY, sourceSize, sourceSize, 0, 0, OUTPUT, OUTPUT);
        const durl = canvas.toDataURL("image/jpeg", 0.85);
        cleanup(); resolve(durl);
      };
      cancelBtn.onclick = () => { cleanup(); resolve(null); };

      const reader = new FileReader();
      reader.onload = () => {
        img.onload = () => {
          naturalW = img.naturalWidth; naturalH = img.naturalHeight;
          baseScale = Math.max(VIEWPORT / naturalW, VIEWPORT / naturalH);
          zoomSlider.value = "100";
          offsetX = (VIEWPORT - naturalW * baseScale) / 2;
          offsetY = (VIEWPORT - naturalH * baseScale) / 2;
          applyTransform();
          overlay.classList.add("open");
        };
        img.onerror = () => reject(new Error("Não foi possível abrir essa imagem."));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error("Falha ao ler o arquivo."));
      reader.readAsDataURL(file);
    });
  }

  function fileToCompressedDataURL(file, maxSize = 1280, quality = 0.7) {
      return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
              const img = new Image();
              img.onload = () => {
                  let { width, height } = img;
                  if (width > maxSize || height > maxSize) {
                      if (width > height) { height = Math.round(height * (maxSize / width)); width = maxSize; }
                      else { width = Math.round(width * (maxSize / height)); height = maxSize; }
                  }
                  const canvas = document.createElement("canvas");
                  canvas.width = width; canvas.height = height;
                  const ctx = canvas.getContext("2d");
                  ctx.drawImage(img, 0, 0, width, height);
                  resolve(canvas.toDataURL("image/jpeg", quality));
              };
              img.onerror = reject;
              img.src = reader.result;
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
      });
  }
  function sanitizeText(str) { return escapeHtml(str).slice(0, 5000); }
  
  const LINK_PATTERN = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\s*[(\[]?\s*\.\s*[)\]]?\s*(com|net|org|br|io|me|co|app|dev|xyz|info|shop|site|online|link|click)\b/i;
  function containsLink(str) { return LINK_PATTERN.test(str || ""); }
  function friendlyError(err, fallbackMsg) { const raw = (err && err.message) || String(err || ""); if (/permission_denied/i.test(raw) || /PERMISSION_DENIED/.test(raw)) return fallbackMsg || "Erro de permissão."; return raw || fallbackMsg; }

  const PROHIBITED_TERMS = [ "cassino", "casino", "aposta", "apostas", "bet365", "betano", "roleta", "blaze", "jogo do tigrinho", "sportsbook", "bookmaker" ];
  function normalizeForMatch(str) { return (str || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
  function findProhibitedTerm(text) { const normalized = normalizeForMatch(text); return PROHIBITED_TERMS.find((term) => normalized.includes(normalizeForMatch(term))) || null; }
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  function isPlausibleContact(contact) { const trimmed = (contact || "").trim(); if (EMAIL_PATTERN.test(trimmed)) return true; const digits = onlyDigits(trimmed); if (digits.length === 10 || digits.length === 11) return true; if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return true; return false; }
  function moderateProject(data) {
    if (findProhibitedTerm(data.title) || findProhibitedTerm(data.description)) return { status: "rejected", rejectReason: "categoria" };
    if (!isPlausibleContact(data.contact)) return { status: "rejected", rejectReason: "contato" };
    return { status: "pending", rejectReason: null };
  }

  function onlyDigits(str) { return (str || "").replace(/\D/g, ""); }
  function isValidDocument(str) { const digits = onlyDigits(str); return digits.length === 11 || digits.length === 14; }

  // =========================================================
  // PAGAMENTOS PIX E COMISSÕES
  // =========================================================
  function ensureQRCodeLib() {
    if (window.QRCode) return Promise.resolve();
    if (qrCodeLibPromise) return qrCodeLibPromise;
    qrCodeLibPromise = new Promise((resolve, reject) => { const script = document.createElement("script"); script.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"; script.onload = () => resolve(); script.onerror = () => reject(new Error("Falha ao carregar gerador de QR Code")); document.head.appendChild(script); });
    return qrCodeLibPromise;
  }

  function renderQRCode(container, text) { container.innerHTML = ""; ensureQRCodeLib().then(() => { new QRCode(container, { text: text || "", width: 220, height: 220, correctLevel: window.QRCode.CorrectLevel.M, }); }).catch(() => { container.innerHTML = `<span class="muted" style="font-size:12px;display:block;padding:12px">Não foi possível gerar o QR Code. Use o código copia e cola abaixo.</span>`; }); }

  async function startPixPayment(planId, documentOverride) {
    const user = currentUser(); if (!user) throw new Error("Você precisa entrar na sua conta.");
    const plan = PLANS[planId]; if (!plan) throw new Error("Plano inválido.");
    const document = documentOverride || user.document; if (!document) throw new Error("Informe seu CPF ou CNPJ antes de continuar.");
    const response = await fetch(`${WORKER_URL}/create-pix`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: user.id, planId: plan.id, client: { name: user.name, email: user.email, phone: user.phone || "(11) 99999-9999", document } }) });
    const data = await response.json(); if (!response.ok) throw new Error(data.error || "Erro ao gerar cobrança Pix"); return data;
  }

  function showDocumentModal() {
    const existing = qs(".modal-overlay"); if (existing) existing.remove();
    return new Promise((resolve, reject) => {
      const overlay = document.createElement("div"); overlay.className = "modal-overlay open";
      overlay.innerHTML = `<div class="modal-box" style="max-width:400px"><button type="button" class="modal-close" id="documentCancelBtn" aria-label="Fechar">×</button><h2>Falta só um passo</h2><p class="sub">Para gerar seu Pix, precisamos do seu CPF ou CNPJ (exigido pelo meio de pagamento).</p><form id="documentForm"><div class="field"><label>CPF ou CNPJ</label><input name="document" inputmode="numeric" placeholder="Somente números" required></div><div class="field-error" id="documentError" style="display:none"></div><button class="btn btn-primary btn-block" type="submit">Continuar</button></form></div>`;
      document.body.appendChild(overlay);
      const form = qs("#documentForm", overlay); const errorEl = qs("#documentError", overlay);
      form.addEventListener("submit", async (e) => {
        e.preventDefault(); const digits = onlyDigits(new FormData(form).get("document"));
        if (!isValidDocument(digits)) { errorEl.textContent = "Informe um CPF ou CNPJ válido."; errorEl.style.display = "block"; return; }
        try { await updateUserProfile(currentUser().id, { document: digits }); } catch (err) { }
        overlay.remove(); resolve(digits);
      });
      qs("#documentCancelBtn", overlay).addEventListener("click", () => { overlay.remove(); reject(new Error("cancelado")); });
    });
  }

  function showPixModal({ pix }) {
    const overlay = document.createElement("div"); overlay.className = "modal-overlay open";
    overlay.innerHTML = `
      <style>
        .modal-overlay.open { align-items: flex-start !important; overflow-y: auto !important; padding: 30px 20px !important; }
        .pix-modal-wrapper { display: block !important; margin: auto !important; max-height: none !important; }
        #pixQrCode img, #pixQrCode canvas { width: 220px !important; height: 220px !important; min-width: 220px !important; min-height: 220px !important; aspect-ratio: 1 / 1 !important; margin: 0 auto !important; }
      </style>
      <div class="modal-box pix-modal-wrapper" style="max-width:400px;text-align:center;">
        <button type="button" class="modal-close" id="pixCloseBtn" aria-label="Fechar">×</button>
        <h2>Pague com Pix para ativar sua assinatura</h2>
        <div id="pixQrCode" style="margin:16px auto; display:flex; align-items:center; justify-content:center;">
          <span class="muted" style="font-size:12px">Gerando QR Code…</span>
        </div>
        <textarea readonly style="width:100%;font-size:11px;padding:8px" rows="4">${pix.code || ""}</textarea>
        <button id="pixCopyBtn" class="btn btn-primary btn-sm mt-2">Copiar código</button>
        <p class="muted mt-2" style="font-size:13px">Assim que o pagamento for confirmado, sua assinatura ativa automaticamente — não precisa recarregar a página.</p>
      </div>`;
    document.body.appendChild(overlay); renderQRCode(qs("#pixQrCode", overlay), pix.code);
    let handled = false; let stopWatching = null;
    const unsubscribe = onDBChange(() => {
      const user = currentUser();
      if (user && isSubscriptionActive(user) && !handled) { handled = true; overlay.remove(); toast("Pagamento confirmado — assinatura ativa!", "success"); Promise.resolve().then(() => { if (typeof stopWatching === "function") stopWatching(); }); render({ navigation: true }); }
    });
    stopWatching = unsubscribe;
    qs("#pixCopyBtn", overlay).addEventListener("click", () => { copiarTexto(pix.code || "", "Código copiado!"); });
    qs("#pixCloseBtn", overlay).addEventListener("click", () => { overlay.remove(); handled = true; if (typeof stopWatching === "function") stopWatching(); });
  }

  function availableCommission(userId) {
    const earned = db.commissions.filter((c) => c.referrerId === userId && (c.status === "available" || c.status === "pending")).reduce((s, c) => (c.status === "available" ? s + c.amount : s), 0);
    const withdrawn = db.withdrawals.filter((w) => w.userId === userId && (w.status === "approved" || w.status === "pending")).reduce((s, w) => s + w.amount, 0);
    return Math.max(0, Math.round((earned - withdrawn) * 100) / 100);
  }
  function pendingCommission(userId) { return db.commissions.filter((c) => c.referrerId === userId && c.status === "pending").reduce((s, c) => s + c.amount, 0); }
  function totalEarnings(userId) { return db.commissions.filter((c) => c.referrerId === userId).reduce((s, c) => s + c.amount, 0); }
  function lastPixKey(userId) { const mine = db.withdrawals.filter((w) => w.userId === userId).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); return mine.length ? mine[0].pixKey || "" : ""; }

  // =========================================================
  // AÇÕES DA PLATAFORMA (PROJETOS, COMUNIDADE, SAQUE)
  // =========================================================
  // Sobe cada foto (já comprimida como data: URL) pro R2 via worker.js e
  // devolve as URLs públicas reais. É isso que faz a prévia de
  // compartilhamento (Open Graph) conseguir mostrar a foto do projeto —
  // uma data: URL nunca funcionaria como og:image.
  async function uploadProjectImages(dataUrls) {
    if (!dataUrls || dataUrls.length === 0) return [];
    if (!auth.currentUser) throw new Error("Você precisa estar logado.");
    const idToken = await auth.currentUser.getIdToken();
    const uploads = dataUrls.map(async (durl) => {
      const res = await fetch(`${WORKER_URL}/upload-project-image`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + idToken }, body: JSON.stringify({ imageDataUrl: durl }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || "Falha ao enviar imagem.");
      return data.url;
    });
    return Promise.all(uploads);
  }

  async function publishProject(data) {
    const user = currentUser(); if (!user) throw new Error("Você precisa entrar na sua conta.");
    if (!canPublish(user)) throw new Error("Sua assinatura não está ativa. Assine um plano para publicar.");
    const moderation = moderateProject(data);
    const project = { id: uid("pj"), title: sanitizeText(data.title.trim()), description: sanitizeText(data.description.trim()), images: (data.images || []).slice(0, 6), categoryId: data.categoryId, link: data.link.trim(), ownerName: sanitizeText(data.ownerName.trim()), contact: sanitizeText(data.contact.trim()), ownerId: user.id, createdAt: nowISO(), status: moderation.status };
    const saved = await addProject(project);
    if (moderation.status === "rejected") { try { await fetch(`${WORKER_URL}/notify-auto-rejection`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + await auth.currentUser.getIdToken() }, body: JSON.stringify({ projectId: project.id, rejectReason: moderation.rejectReason }) }); } catch (err) {} }
    return saved;
  }

  async function resendProject(projectId, data) {
    const user = currentUser(); if (!user) throw new Error("Você precisa entrar na sua conta.");
    const existing = db.projects.find((p) => p.id === projectId); if (!existing || existing.ownerId !== user.id) throw new Error("Projeto não encontrado.");
    const moderation = moderateProject(data);
    // Sem fallback pras fotos antigas aqui: pendingImages já chega completo
    // e correto do form (fotos mantidas + novas), incluindo o caso da
    // pessoa ter removido todas de propósito — nesse caso data.images
    // vem [] mesmo, e é isso que deve ser salvo.
    const updates = { title: sanitizeText(data.title.trim()), description: sanitizeText(data.description.trim()), images: (data.images || []).slice(0, 6), categoryId: data.categoryId, link: data.link.trim(), ownerName: sanitizeText(data.ownerName.trim()), contact: sanitizeText(data.contact.trim()), status: moderation.status };
    const saved = await updateProject(projectId, updates);
    if (moderation.status === "rejected") { try { await fetch(`${WORKER_URL}/notify-auto-rejection`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + await auth.currentUser.getIdToken() }, body: JSON.stringify({ projectId, rejectReason: moderation.rejectReason }) }); } catch (err) {} }
    return saved;
  }

  function createPost(content) {
    const user = currentUser();
    if (!user) throw new Error("Entre na sua conta para publicar.");
    if (!content || content.trim().length < 2) throw new Error("Escreva algo antes de publicar.");
    if (containsLink(content)) throw new Error("Não é permitido incluir links nas publicações da comunidade.");
    const post = { id: uid("post"), authorId: user.id, content: sanitizeText(content.trim()), createdAt: nowISO(), comments: [] };
    return addPost(post);
  }

  function createComment(postId, content) {
    const user = currentUser();
    if (!user) throw new Error("Entre na sua conta para comentar.");
    if (!content || !content.trim()) throw new Error("Escreva um comentário.");
    if (containsLink(content)) throw new Error("Não é permitido incluir links nos comentários.");
    const post = db.posts.find((p) => p.id === postId);
    if (!post) throw new Error("Publicação não encontrada.");
    const comment = { id: uid("cm"), authorId: user.id, content: sanitizeText(content.trim()), createdAt: nowISO(), replies: [] };
    const resultado = addComment(postId, comment);
    if (post.authorId && post.authorId !== user.id) {
      enviarNotificacaoPush({ targetUserId: post.authorId, title: "Novo comentário", body: `${user.name} comentou na sua publicação.`, data: { tipo: "comentario", postId }, });
    }
    return resultado;
  }

  function createReply(postId, commentId, content) {
    const user = currentUser();
    if (!user) throw new Error("Entre na sua conta para responder.");
    if (!content || !content.trim()) throw new Error("Escreva uma resposta.");
    if (containsLink(content)) throw new Error("Não é permitido incluir links nas respostas.");
    const post = db.posts.find((p) => p.id === postId);
    const comment = post && post.comments.find((c) => c.id === commentId);
    if (!comment) throw new Error("Comentário não encontrado.");
    const reply = { id: uid("rp"), authorId: user.id, content: sanitizeText(content.trim()), createdAt: nowISO() };
    const resultado = addReply(postId, commentId, reply);
    if (comment.authorId && comment.authorId !== user.id) {
      enviarNotificacaoPush({ targetUserId: comment.authorId, title: "Nova resposta", body: `${user.name} respondeu ao seu comentário.`, data: { tipo: "resposta", postId }, });
    }
    return resultado;
  }

  async function togglePinPost(postId) {
    const user = currentUser();
    if (!user || user.role !== "admin") throw new Error("Apenas administradores podem fixar publicações.");
    const idToken = await auth.currentUser.getIdToken();
    const res = await fetch(`${WORKER_URL}/admin/toggle-pin-post`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + idToken }, body: JSON.stringify({ postId }) });
    let data = null; try { data = await res.json(); } catch {}
    if (!res.ok) throw new Error((data && data.message) || "Falha ao fixar publicação.");
    return data;
  }

  function handleToggleLike(postId) {
    const user = currentUser();
    if (!user) throw new Error("Entre na sua conta para curtir.");
    const post = db.posts.find((p) => p.id === postId);
    if (!post) throw new Error("Publicação não encontrada.");
    const currentlyLiked = !!(post.likes && post.likes[user.id]);
    return toggleLike(postId, user.id, currentlyLiked);
  }

  function requestWithdrawal(amount, pixKey) {
    const user = currentUser(); if (!user) throw new Error("Entre na sua conta.");
    const available = availableCommission(user.id);
    if (!pixKey || !pixKey.trim()) throw new Error("Informe sua chave Pix para receber o saque.");
    if (amount < MIN_WITHDRAW) throw new Error(`O saque mínimo é ${fmtBRL(MIN_WITHDRAW)}.`);
    if (amount > available) throw new Error("Valor solicitado maior que o saldo disponível.");
    return addWithdrawalRequest({ id: uid("wd"), userId: user.id, amount, pixKey: sanitizeText(pixKey.trim()), status: "pending", createdAt: nowISO() });
  }

  function myNotifications(userId) { return db.notifications.filter((n) => n.userId === userId && !n.resolved).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); }
  function unreadNotificationsCount(userId) { return myNotifications(userId).filter((n) => !n.read).length; }

  // =========================================================
  // UI GERAL E ROTEAMENTO
  // =========================================================
  function bindThemeToggle() {
    const themeToggle = qs("#themeToggle");
    const themeIcon = qs("#themeIcon");
    if (!themeToggle || !themeIcon) return;

    const iconSun = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>`;
    const iconMoon = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>`;

    if (document.documentElement.getAttribute('data-theme') === 'dark') { themeIcon.innerHTML = iconSun; } else { themeIcon.innerHTML = iconMoon; }

    themeToggle.addEventListener('click', () => {
      const currentTheme = document.documentElement.getAttribute('data-theme');
      if (currentTheme === 'dark') {
        document.documentElement.removeAttribute('data-theme');
        localStorage.setItem('theme', 'light');
        themeIcon.innerHTML = iconMoon;
      } else {
        document.documentElement.setAttribute('data-theme', 'dark');
        localStorage.setItem('theme', 'dark');
        themeIcon.innerHTML = iconSun;
      }
    });
  }

  function bindGlobalUI() {
    bindThemeToggle();
    const avatarBtn = qs("#avatarBtn"); const userMenu = qs("#userMenu");
    if (avatarBtn) { avatarBtn.addEventListener("click", (e) => { e.stopPropagation(); userMenu.classList.toggle("open"); }); document.addEventListener("click", () => userMenu.classList.remove("open")); }
    ["logoutBtn", "logoutBtnMobile"].forEach((id) => { const btn = qs("#" + id); if (btn) { btn.addEventListener("click", async () => { await logoutUser(); toast("Você saiu da sua conta."); navigate("/"); }); } });
    const hamburger = qs("#hamburgerBtn"); const mobileNav = qs("#mobileNav");
    if (hamburger && mobileNav) { 
        hamburger.addEventListener("click", (e) => { 
            e.stopPropagation();
            if (mobileNav.classList.contains("open")) {
                mobileNav.classList.remove("open"); document.body.style.overflow = ""; document.body.classList.remove("menu-open");
            } else {
                mobileNav.classList.add("open"); document.body.style.overflow = "hidden"; document.body.classList.add("menu-open"); 
            }
        });
        qsa("#mobileNav a, #mobileNav button").forEach((el) => { 
            el.addEventListener("click", () => { mobileNav.classList.remove("open"); document.body.style.overflow = ""; document.body.classList.remove("menu-open"); }); 
        }); 
    }
  }

  function ensureNotificationBell() {
    let btn = document.getElementById("notifBellBtn"); if (btn) return btn;
    const host = qs(".header-user-actions"); if (!host) return null;
    btn = document.createElement("button"); btn.id = "notifBellBtn"; btn.type = "button"; btn.className = "btn-icon"; btn.setAttribute("aria-label", "Notificações"); btn.style.position = "relative";
    btn.innerHTML = `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg><span id="notifBellCount" class="badge badge-danger" style="display:none;position:absolute;top:-4px;right:-4px;padding:1px 5px;font-size:10px;min-width:16px;text-align:center"></span>`;
    const avatarBtn = qs("#avatarBtn", host); if (avatarBtn) host.insertBefore(btn, avatarBtn); else host.appendChild(btn);
    return btn;
  }

  function refreshNotificationBell(user) {
    const btn = ensureNotificationBell(); if (!btn) return;
    if (!user) { btn.style.display = "none"; return; }
    btn.style.display = ""; const count = unreadNotificationsCount(user.id); const countEl = qs("#notifBellCount", btn);
    if (countEl) { countEl.textContent = count > 9 ? "9+" : String(count); countEl.style.display = count > 0 ? "inline-block" : "none"; }
    if (!notifBellBound) { notifBellBound = true; btn.addEventListener("click", (e) => { e.stopPropagation(); navigate("/painel"); setTimeout(() => { const section = document.getElementById("notificationsSection"); if (section) section.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60); }); }
  }

  function refreshHeader() {
    const user = currentUser();
    document.body.classList.toggle("is-guest", !user); document.body.classList.toggle("is-admin", !!user && user.role === "admin");
    
    const existingWidget = document.getElementById("supportWidget");
    if (user && user.role !== "admin") {
        if (!existingWidget) initSupportChatWidget(user);
    } else if (existingWidget) {
        existingWidget.remove();
        if (chatListenerUnsubscribe) { chatListenerUnsubscribe(); chatListenerUnsubscribe = null; }
    }

    if (user) {
      const avatarEl = qs("#avatarInitial");
      if (user.avatarUrl) { avatarEl.textContent = ""; avatarEl.style.background = "none"; avatarEl.style.backgroundImage = `url('${user.avatarUrl}')`; avatarEl.style.backgroundSize = "cover"; avatarEl.style.backgroundPosition = "center"; }
      else { avatarEl.style.backgroundImage = "none"; avatarEl.style.background = user.avatarColor || ""; avatarEl.textContent = initials(user.name); }
      const pill = qs("#subPill"); const active = isSubscriptionActive(user);
      pill.textContent = active ? "Assinatura ativa" : "Sem assinatura"; pill.className = "sub-pill " + (active ? "active" : "free");
      enhanceUserMenu(user);
    }
    qsa(".main-nav a, .mobile-nav a").forEach((a) => { a.classList.toggle("active", a.getAttribute("href") === "#" + currentRoute().path); });
    refreshNotificationBell(user);
  }

  function currentRoute() {
    const hash = location.hash.replace(/^#/, "") || "/"; const [path, query] = hash.split("?"); const params = {};
    (query || "").split("&").forEach((pair) => { if (!pair) return; const [k, v] = pair.split("="); params[decodeURIComponent(k)] = decodeURIComponent(v || ""); });
    return { path: path || "/", params };
  }
  function navigate(path) { location.hash = path; }

  const PROTECTED_ROUTES = ["/painel", "/perfil", "/indicacoes", "/publicar", "/avaliar"];
  function hasActiveFormField() { const el = document.activeElement; const app = qs("#app"); if (!el || !app || !app.contains(el)) return false; const tag = el.tagName; return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT"; }

  function render(opts) {
    const isNavigation = !!(opts && opts.navigation);
    if (!authReady || !dbReady) { const app = qs("#app"); if (app) app.innerHTML = `<div class="section text-center"><div class="container"><p class="muted">Carregando…</p></div></div>`; return; }
    refreshHeader();
    if (!isNavigation && hasActiveFormField()) { pendingDataRender = true; return; }
    pendingDataRender = false;
    const { path, params } = currentRoute(); const app = qs("#app"); const user = currentUser();
    if (PROTECTED_ROUTES.some((p) => path.startsWith(p)) && !user) { location.href = "login.html?redirect=" + encodeURIComponent(path.replace(/^\//, "").split("?")[0] || "painel"); return; }

    let seg = path.split("/").filter(Boolean); let html = "";
    if (path === "/" || path === "") html = viewHome();
    else if (path === "/explorar") html = viewExplore(params);
    else if (seg[0] === "projeto" && seg[1]) { html = viewProjectDetail(seg[1]); registrarVisualizacao(seg[1]); }
    else if (path === "/publicar") html = viewPublish(params);
    else if (path === "/comunidade") html = viewCommunity();
    else if (path === "/planos") html = viewPlans();
    else if (path === "/painel") html = viewDashboard();
    else if (path === "/perfil") html = viewProfile();
    else if (path === "/indicacoes") html = viewReferrals();
    else if (path === "/ranking") html = viewRanking();
    else if (path === "/avaliar") html = viewPlatformReview();
    else html = view404();

    app.innerHTML = html;
    if (isNavigation) { window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" }); }
    bindPageEvents(path);
    // No menu flutuante do celular, deixa a página atual sempre visível
    const barra = qs(".dash-sidebar"); const atual = barra && qs(".side-link.active", barra);
    if (atual) barra.scrollLeft = atual.offsetLeft - (barra.clientWidth - atual.offsetWidth) / 2;
    if (typeof Android !== "undefined" && Android.atualizarRota) { Android.atualizarRota(path); }
  }

  document.addEventListener("focusout", () => { if (!pendingDataRender) return; setTimeout(() => { if (!hasActiveFormField()) render({ navigation: false }); }, 0); });
  function debounce(fn, ms) { let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); }; }

  // =========================================================
  // CHAT FLUTUANTE DE SUPORTE
  // =========================================================
  function confirmActionUser(message, opts) {
      opts = opts || {};
      return new Promise((resolve) => {
          let overlay = qs("#confirmOverlay");
          if (!overlay) {
              overlay = document.createElement("div"); overlay.className = "confirm-overlay"; overlay.id = "confirmOverlay";
              overlay.innerHTML = `<div class="confirm-box"><div class="confirm-icon" id="confirmIcon">!</div><h3 id="confirmTitle">Confirmar</h3><p id="confirmMessage">Tem certeza?</p><div class="confirm-actions"><button class="btn btn-ghost btn-block" id="confirmCancelBtn" type="button">Cancelar</button><button class="btn btn-danger btn-block" id="confirmOkBtn" type="button">Confirmar</button></div></div>`;
              document.body.appendChild(overlay);
          }
          const box = overlay.querySelector(".confirm-box");
          qs("#confirmTitle", overlay).textContent = opts.title || "Confirmar ação";
          qs("#confirmMessage", overlay).textContent = message;
          qs("#confirmOkBtn", overlay).textContent = opts.confirmLabel || "Confirmar";
          qs("#confirmCancelBtn", overlay).textContent = opts.cancelLabel || "Cancelar";
          box.classList.toggle("is-neutral", !!opts.neutral);
          qs("#confirmIcon", overlay).textContent = opts.neutral ? "?" : "!";
          overlay.classList.add("open");
          
          function settle(result) {
              overlay.classList.remove("open");
              qs("#confirmOkBtn", overlay).removeEventListener("click", onOk);
              qs("#confirmCancelBtn", overlay).removeEventListener("click", onCancel);
              resolve(result);
          }
          function onOk() { settle(true); }
          function onCancel() { settle(false); }
          qs("#confirmOkBtn", overlay).addEventListener("click", onOk);
          qs("#confirmCancelBtn", overlay).addEventListener("click", onCancel);
      });
  }

  function formatChatDate(isoString) {
      const date = new Date(isoString);
      const today = new Date();
      const yesterday = new Date();
      yesterday.setDate(today.getDate() - 1);
      if (date.toDateString() === today.toDateString()) return "Hoje";
      if (date.toDateString() === yesterday.toDateString()) return "Ontem";
      return date.toLocaleDateString("pt-BR");
  }

  function playSupportSound(type) {
      try {
          if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          const osc = audioCtx.createOscillator(); const gain = audioCtx.createGain();
          osc.connect(gain); gain.connect(audioCtx.destination); osc.type = "sine";
          if (type === "send") { osc.frequency.setValueAtTime(700, audioCtx.currentTime); osc.frequency.exponentialRampToValueAtTime(900, audioCtx.currentTime + 0.08); } 
          else { osc.frequency.setValueAtTime(500, audioCtx.currentTime); osc.frequency.exponentialRampToValueAtTime(650, audioCtx.currentTime + 0.1); }
          gain.gain.setValueAtTime(0.08, audioCtx.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);
          osc.start(audioCtx.currentTime); osc.stop(audioCtx.currentTime + 0.15);
      } catch (e) {}
  }

  function initSupportChatWidget(user) {
      setUserPresenceOnline(user.id);
      const existing = document.getElementById("supportWidget");
      if (existing) existing.remove();
      if (chatListenerUnsubscribe) { chatListenerUnsubscribe(); chatListenerUnsubscribe = null; }

      if (!user || user.role === "admin") return;

      const hiddenKey = `supportChatEnded_${user.id}`;
      let isChatClosed = localStorage.getItem(hiddenKey) === "1";

      const widget = document.createElement("div");
      widget.id = "supportWidget";
      widget.className = "support-widget";
      
      widget.innerHTML = `
          <style>
            .support-bubble-btn {
                position: fixed; bottom: 24px; right: 24px; z-index: 9998;
                width: 60px; height: 60px; border-radius: 50%;
                background: linear-gradient(135deg, #2f63e0 0%, #1a49d6 100%);
                color: #fff; border: none;
                box-shadow: 0 8px 24px rgba(47, 99, 224, 0.4), inset 0 2px 4px rgba(255,255,255,0.2);
                cursor: pointer; display: flex; align-items: center; justify-content: center;
                transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
                animation: floatBubble 3s ease-in-out infinite;
            }
            .support-bubble-btn:hover {
                transform: scale(1.08) translateY(-4px);
                box-shadow: 0 12px 28px rgba(47, 99, 224, 0.5), inset 0 2px 4px rgba(255,255,255,0.3);
                animation: none;
            }
            @keyframes floatBubble { 0% { transform: translateY(0px); } 50% { transform: translateY(-6px); } 100% { transform: translateY(0px); } }
            .support-bubble-btn .badge-unread {
                position: absolute; top: -2px; right: -2px;
                background: #ef4444; color: white; border-radius: 50%;
                width: 20px; height: 20px; font-size: 11px;
                display: flex; align-items: center; justify-content: center;
                font-weight: bold; border: 2px solid #1a49d6;
                animation: pulseRed 2s infinite;
            }
            @keyframes pulseRed { 0% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.7); } 70% { box-shadow: 0 0 0 6px rgba(239, 68, 68, 0); } 100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0); } }
            
            #supportBody { display: flex; flex-direction: column; gap: 12px; }
            .chat-msg {
                max-width: 85%; padding: 10px 14px; border-radius: 16px;
                font-size: 13.5px; line-height: 1.45; word-break: break-word;
                box-shadow: 0 2px 5px rgba(0,0,0,0.1);
            }
            .user-sent {
                background: var(--blue-600, #1a49d6); color: #ffffff;
                align-self: flex-end; border-bottom-right-radius: 4px;
            }
            .admin-received {
                background: var(--surface-alt, #f1f5fd); color: var(--ink-900, #03070f);
                border: 1px solid var(--border-color, #dde4f3);
                align-self: flex-start; border-bottom-left-radius: 4px;
            }
          </style>

          <div class="support-window" id="supportWindow">
              <div class="support-header">
                  <div class="support-header-info">
                      <span class="support-avatar">CP</span>
                      <div>
                          <h4>Suporte ao Criador</h4>
                          <p id="supportStatusText"><span class="support-status-dot" style="background:#94a3b8"></span>Ausente</p>
                      </div>
                  </div>
                  <div class="support-header-actions">
                      <button type="button" class="support-icon-btn support-end-btn" id="endChatBtnUser">Encerrar</button>
                      <button type="button" class="support-close" id="closeChatBtn" aria-label="Fechar">&times;</button>
                  </div>
              </div>
              <div class="support-welcome" id="supportWelcome">
                  <div class="support-welcome-hero">
                      <h3>Como podemos ajudar?</h3>
                      <p>Veja as respostas rápidas ou envie uma mensagem.</p>
                  </div>
                  <div class="support-faq-head">
                      <span>Perguntas frequentes</span>
                  </div>
                  <div class="support-faq-list" id="supportFaqList">
                      <div class="support-faq-item">
                          <button type="button" class="support-faq-q">O que é o Compartilhar Projetos?<span class="support-faq-plus" aria-hidden="true"></span></button>
                          <div class="support-faq-a">Uma plataforma por assinatura para publicar e descobrir projetos. Também tem programa de indicação e ranking mensal.<button type="button" class="support-faq-help">Ainda com dúvida? Fale com o suporte</button></div>
                      </div>
                      <div class="support-faq-item">
                          <button type="button" class="support-faq-q">Como funciona o pagamento?<span class="support-faq-plus" aria-hidden="true"></span></button>
                          <div class="support-faq-a">Só por Pix. Escolha um plano, gere o QR Code e pague. A assinatura é ativada automaticamente após a confirmação.<button type="button" class="support-faq-help">Ainda com dúvida? Fale com o suporte</button></div>
                      </div>
                      <div class="support-faq-item">
                          <button type="button" class="support-faq-q">Meu projeto foi rejeitado, e agora?<span class="support-faq-plus" aria-hidden="true"></span></button>
                          <div class="support-faq-a">Você recebe uma notificação com o motivo. Corrija o mesmo projeto e reenvie, sem publicar do zero.<button type="button" class="support-faq-help">Ainda com dúvida? Fale com o suporte</button></div>
                      </div>
                      <div class="support-faq-item">
                          <button type="button" class="support-faq-q">Como recebo minha comissão de indicação?<span class="support-faq-plus" aria-hidden="true"></span></button>
                          <div class="support-faq-a">Ela aparece no seu painel quando o indicado assina um plano. Peça o saque (mínimo de R$ 10,00). Após a aprovação, o valor vai por Pix.<button type="button" class="support-faq-help">Ainda com dúvida? Fale com o suporte</button></div>
                      </div>
                  </div>
                  <button class="support-start-chat-btn" id="startNewChatBtn" type="button">Enviar mensagem</button>
              </div>
              <div class="support-body" id="supportBody" style="padding-top: 0; display:none;">
                  <!-- Mensagens entram aqui -->
              </div>
              <div class="support-restart" id="supportRestart" style="display:none; flex-direction:column; align-items:center; justify-content:center; flex:1;">
                  <h4 style="margin-bottom: 8px;">Atendimento Encerrado</h4>
                  <p class="muted text-center" style="font-size:13px; margin-bottom: 16px; padding: 0 20px;">A conversa de suporte foi encerrada. Precisa de mais ajuda?</p>
                  <button class="btn btn-primary btn-sm" id="restartChatBtn" type="button">Iniciar novo chat</button>
              </div>
              <div class="support-note" id="supportNote" style="display:none">O chat encerra após 5 min sem atividade</div>
              <div class="support-attach-preview" id="supportAttachPreview" style="display:none"></div>
              <form class="support-footer" id="supportForm">
                  <label class="support-attach-btn" title="Anexar foto">
                      <input type="file" id="supportImageInput" accept="image/*" multiple hidden>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><path d="M21 15l-5-5L5 21"></path></svg>
                  </label>
                  <input type="text" id="supportInput" placeholder="Escreva sua mensagem" aria-label="Sua mensagem" autocomplete="off">
                  <button type="submit" aria-label="Enviar">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
                  </button>
              </form>
          </div>
          <div class="support-nudge" id="supportNudge" hidden>
              <div class="support-nudge-row">
                  <span class="support-nudge-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14a2 2 0 0 1 2-2h1v6H6a2 2 0 0 1-2-2zM20 14a2 2 0 0 0-2-2h-1v6h1a2 2 0 0 0 2-2zM18 18c0 2-2 3-5 3"/></svg></span>
                  <div class="support-nudge-text"><strong id="supportNudgeTitle"></strong><p id="supportNudgeSub"></p></div>
                  <button type="button" class="support-nudge-close" id="supportNudgeClose" aria-label="Dispensar">&times;</button>
              </div>
              <button type="button" class="support-nudge-action" id="supportNudgeAction"></button>
          </div>
          <button type="button" class="support-bubble-btn" id="openChatBtn" aria-label="Abrir suporte">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14a2 2 0 0 1 2-2h1v6H6a2 2 0 0 1-2-2zM20 14a2 2 0 0 0-2-2h-1v6h1a2 2 0 0 0 2-2zM18 18c0 2-2 3-5 3"/></svg>
              <span class="badge-unread" id="chatUnreadBadge" style="display: none;">!</span>
          </button>
      `;
      document.body.appendChild(widget);

      const fab = document.getElementById("openChatBtn");
      const chatWin = document.getElementById("supportWindow");
      const closeBtn = document.getElementById("closeChatBtn");
      const endBtnUser = document.getElementById("endChatBtnUser");
      const form = document.getElementById("supportForm");
      const input = document.getElementById("supportInput");
      const body = document.getElementById("supportBody");
      const badge = document.getElementById("chatUnreadBadge");
      const restartBox = document.getElementById("supportRestart");
      const restartBtn = document.getElementById("restartChatBtn");
      const statusText = document.getElementById("supportStatusText");
      const welcomeBox = document.getElementById("supportWelcome");
      const startNewChatBtn = document.getElementById("startNewChatBtn");

      // Controla qual "tela" do widget está visível: boas-vindas (FAQ),
      // ou a conversa em si (que por sua vez pode estar aberta ou
      // encerrada/aguardando reinício — ver applyChatState).
      function showWelcomeScreen() {
          welcomeBox.style.display = "flex";
          body.style.display = "none"; form.style.display = "none"; restartBox.style.display = "none";
          document.getElementById("supportNote").style.display = "none";
      }
      function showChatScreen() {
          welcomeBox.style.display = "none";
          applyChatState(isChatClosed);
      }

      // Balão acima do botão: convite (só na primeira visita) ou aviso de resposta
      const nudge = document.getElementById("supportNudge");
      const seenKey = "supportNudgeSeen";
      let nudgeKind = null, nudgeTimer, replyDismissed = false;
      function hideNudge() { clearTimeout(nudgeTimer); nudge.hidden = true; nudgeKind = null; }
      function showNudge(kind) {
          clearTimeout(nudgeTimer);
          nudgeKind = kind;
          const reply = kind === "reply";
          nudge.classList.toggle("is-first", !reply);
          document.getElementById("supportNudgeTitle").textContent = reply ? "Resposta do suporte" : "Dúvidas sobre os planos?";
          document.getElementById("supportNudgeSub").textContent = reply ? "Há uma mensagem nova para você." : "Veja como funcionam o Pix e a assinatura.";
          document.getElementById("supportNudgeAction").textContent = reply ? "Abrir conversa" : "Ver respostas";
          nudge.hidden = false;
          if (!reply) nudgeTimer = setTimeout(hideNudge, 8000);
      }
      document.getElementById("supportNudgeClose").addEventListener("click", () => {
          if (nudgeKind === "reply") replyDismissed = true;
          hideNudge();
      });
      document.getElementById("supportNudgeAction").addEventListener("click", () => {
          const reply = nudgeKind === "reply";
          fab.click();
          if (reply) startNewChatBtn.click();
      });
      if (!localStorage.getItem(seenKey)) { localStorage.setItem(seenKey, "1"); showNudge("first"); }

      // FAQ expansível (acordeão simples)
      document.querySelectorAll("#supportFaqList .support-faq-q").forEach((btn) => {
          btn.addEventListener("click", () => {
              const item = btn.closest(".support-faq-item");
              item.classList.toggle("is-open");
          });
      });

      document.querySelectorAll("#supportFaqList .support-faq-help").forEach((btn) => {
          btn.addEventListener("click", () => startNewChatBtn.click());
      });
      body.addEventListener("click", (e) => {
          const chip = e.target.closest(".support-chip");
          if (!chip) return;
          input.value = chip.textContent + ": ";
          input.focus();
      });

      startNewChatBtn.addEventListener("click", () => {
          showChatScreen();
          if (!isChatClosed) setTimeout(() => input.focus(), 100);
      });

      escutarPresencaAdmin((isOnline) => {
          if (isOnline) {
              statusText.innerHTML = `<span class="support-status-dot" style="background:#4ade80; box-shadow: 0 0 0 2px rgba(255,255,255,.35);"></span>Online agora`;
          } else {
              statusText.innerHTML = `<span class="support-status-dot" style="background:#94a3b8; box-shadow: 0 0 0 2px rgba(255,255,255,.35);"></span>Ausente`;
          }
      });

      function applyChatState(closed) {
          document.getElementById("supportNote").style.display = closed ? "none" : "block";
          if (closed) {
              body.style.display = "none"; form.style.display = "none"; restartBox.style.display = "flex";
          } else {
              body.style.display = "flex"; form.style.display = "flex"; restartBox.style.display = "none";
          }
      }
      fab.addEventListener("click", () => {
          hideNudge(); chatWin.classList.add("open"); badge.style.display = "none"; marcarChatLidoUser(user.id);
          // Sempre mostra a tela de boas-vindas/FAQ primeiro ao abrir o
          // balão; a conversa só aparece depois de clicar em "Iniciar
          // novo chat com o suporte".
          showWelcomeScreen();
          body.scrollTop = body.scrollHeight;
      });
      
      closeBtn.addEventListener("click", () => { chatWin.classList.remove("open"); });

      // SISTEMA DE "A DIGITAR..." PARA O UTILIZADOR
      let typingTimeout;
      input.addEventListener("input", () => {
          notificarDigitacao(user.id, "user", true);
          clearTimeout(typingTimeout);
          typingTimeout = setTimeout(() => notificarDigitacao(user.id, "user", false), 2000);
      });

      endBtnUser.addEventListener("click", async () => {
          const ok = await confirmActionUser("Sair da conversa de suporte? O histórico desta conversa será apagado.", { title: "Sair do Chat", confirmLabel: "Sim, sair", neutral: true });
          if (!ok) return;
          isChatClosed = true; localStorage.setItem(hiddenKey, "1");
          encerrarChatUsuario(user.id); // agora também apaga as mensagens (db-sync.js)
          chatWin.classList.remove("open");
      });

      restartBtn.addEventListener("click", () => {
          isChatClosed = false; localStorage.removeItem(hiddenKey);
          reabrirChatUsuario(user.id);
          showChatScreen();
          setTimeout(() => input.focus(), 100);
      });

      const imageInput = document.getElementById("supportImageInput");
      const attachPreview = document.getElementById("supportAttachPreview");
      let pendingChatImages = [];

      function renderAttachPreview() {
          if (pendingChatImages.length === 0) { attachPreview.style.display = "none"; attachPreview.innerHTML = ""; return; }
          attachPreview.style.display = "flex";
          attachPreview.innerHTML = pendingChatImages.map((src, i) =>
              `<div class="support-attach-thumb"><img src="${src}"><button type="button" data-i="${i}">&times;</button></div>`
          ).join("");
          attachPreview.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
              pendingChatImages.splice(parseInt(b.getAttribute("data-i")), 1);
              renderAttachPreview();
          }));
      }

      imageInput.addEventListener("change", async () => {
          const files = Array.from(imageInput.files).slice(0, 4);
          for (const f of files) { const durl = await fileToCompressedDataURL(f); pendingChatImages.push(durl); }
          imageInput.value = "";
          renderAttachPreview();
      });

      form.addEventListener("submit", async (e) => {
          e.preventDefault();
          const text = input.value.trim();
          const images = pendingChatImages.slice();
          if (!text && images.length === 0) return;
          input.value = ""; pendingChatImages = []; renderAttachPreview();
          clearTimeout(typingTimeout); notificarDigitacao(user.id, "user", false);
          try {
              if (images.length > 0) {
                  for (let i = 0; i < images.length; i++) {
                      await enviarMensagemSuporte(user.id, user.name, i === 0 ? text : "", "user", images[i]);
                  }
              } else {
                  await enviarMensagemSuporte(user.id, user.name, text, "user");
              }
              playSupportSound("send");
          } catch (err) { toast("Erro ao enviar: " + err.message, "error"); }
      });

      let lastMsgCount = 0;
      chatListenerUnsubscribe = escutarChatUsuario(user.id, (data) => {
          if (!data) return;
          if (data.status === "closed") {
              isChatClosed = true; localStorage.setItem(hiddenKey, "1"); applyChatState(true); return;
          } else {
              isChatClosed = false; localStorage.removeItem(hiddenKey); applyChatState(false);
          }

          if (data.unreadUser && !chatWin.classList.contains("open")) {
              badge.style.display = "flex";
              if (!replyDismissed) showNudge("reply");
          } else if (!data.unreadUser) {
              replyDismissed = false;
              if (nudgeKind === "reply") hideNudge();
          }

          // NOVO BANNER LIMPO
          body.innerHTML = "";
          
          if (!data.messages) {
              body.innerHTML = '<div class="chat-msg admin">Olá! Sobre o que você precisa de ajuda?</div><div class="support-chips">' +
                  ["Pagamento", "Projeto rejeitado", "Comissão", "Outro"].map((t) => `<button type="button" class="support-chip">${t}</button>`).join("") + '</div>';
          } else {
              const msgs = Object.values(data.messages).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

              if (msgs.length > lastMsgCount && lastMsgCount > 0) {
                  const last = msgs[msgs.length - 1];
                  if (last.sender === "admin") playSupportSound("receive");
              }
              lastMsgCount = msgs.length;
              
              let lastDateLabel = "";
              msgs.forEach(msg => {
                  const dateLabel = formatChatDate(msg.createdAt);
                  if (dateLabel !== lastDateLabel) {
                      const sep = document.createElement("div");
                      sep.style.cssText = "text-align: center; font-size: 10px; color: var(--ink-400); margin: 8px 0; font-weight: 700; text-transform: uppercase;";
                      sep.textContent = dateLabel; body.appendChild(sep); lastDateLabel = dateLabel;
                  }

                  const div = document.createElement("div");
                  div.className = `chat-msg ${msg.sender === "user" ? "user-sent" : "admin-received"}`;
                  const time = new Date(msg.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
                  
                  const senderName = msg.sender === "user" ? "Você" : "Suporte";
                  
                  const imageHtml = msg.imageData ? `<img src="${msg.imageData}" class="chat-msg-image" alt="Imagem enviada">` : "";
                  const textHtml = msg.text ? escapeHtml(msg.text) : "";
                  // Check de lida (✓✓) só faz sentido nas mensagens que EU enviei (sender "user").
                  const readTicks = msg.sender === "user"
                      ? `<svg class="chat-msg-ticks ${msg.read ? 'is-read' : ''}" width="16" height="11" viewBox="0 0 16 11" fill="none"><path d="M1 5.5L4.5 9L11 1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.5 5.5L9 9L15.5 1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`
                      : "";
                  div.innerHTML = `<div style="font-size:10.5px; font-weight:bold; margin-bottom:2px; opacity:0.8;">${senderName}</div>${imageHtml}<div class="support-msg-row"><span class="support-msg-text">${textHtml}</span><span class="support-msg-time">${time}${readTicks}</span></div>`;
                  body.appendChild(div);
              });
          }

          // EXIBIR "O SUPORTE ESTÁ A ESCREVER..."
          if (data.typing_admin) {
              const typeDiv = document.createElement("div");
              typeDiv.innerHTML = `<div style="font-size: 11px; color: var(--ink-400); font-style: italic; padding: 4px 14px;">A digitar...</div>`;
              body.appendChild(typeDiv);
          }

          body.scrollTop = body.scrollHeight;
          if (chatWin.classList.contains("open") && data.unreadUser) { marcarChatLidoUser(user.id); }
      });
  }

  // =========================================================
  // RENDERIZAÇÃO DAS PÁGINAS (VIEWS)
  // =========================================================
  function monthRangeForBRT(date = new Date()) {
    const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" });
    const parts = fmt.formatToParts(date).reduce((acc, p) => { acc[p.type] = p.value; return acc; }, {});
    const year = parseInt(parts.year, 10); const month = parseInt(parts.month, 10);
    const start = new Date(Date.UTC(year, month - 1, 1, 3, 0, 0));
    const end = new Date(Date.UTC(month === 12 ? year + 1 : year, month === 12 ? 0 : month, 1, 3, 0, 0));
    return { start, end };
  }

  function currentMonthRanking() {
    const { start, end } = monthRangeForBRT();
    const referralCounts = {};
    db.referrals.forEach((r) => { if (r.createdAt) { const d = new Date(r.createdAt); if (d >= start && d < end) referralCounts[r.referrerId] = (referralCounts[r.referrerId] || 0) + 1; } });

    const payingSets = {};
    db.commissions.forEach((c) => { if (c.createdAt) { const d = new Date(c.createdAt); if (d >= start && d < end) { if (!payingSets[c.referrerId]) payingSets[c.referrerId] = new Set(); payingSets[c.referrerId].add(c.referredId); } } });

    const toSortedList = (map) => Object.entries(map).map(([userId, count]) => ({ user: userById(userId), count })).filter((row) => row.user).sort((a, b) => b.count - a.count).slice(0, 20);
    return { byReferrals: toSortedList(referralCounts), byPaying: toSortedList(Object.fromEntries(Object.entries(payingSets).map(([id, set]) => [id, set.size]))) };
  }

  function currentBiweeklyRanking() {
    const BIWEEKLY_EVENT_ANCHOR = "2026-08-25T03:00:00Z";
    const anchor = new Date(BIWEEKLY_EVENT_ANCHOR);
    const now = new Date();
    const daysSinceAnchor = Math.floor((now - anchor) / 86400000);
    const cycleIndex = Math.max(0, Math.floor(daysSinceAnchor / 15));
    const cycleStart = new Date(anchor.getTime() + cycleIndex * 15 * 86400000);
    const cycleEnd = new Date(cycleStart.getTime() + 15 * 86400000);

    const commissions = db.commissions.filter(c => c && c.planId === "p4" && c.createdAt && new Date(c.createdAt) >= cycleStart && new Date(c.createdAt) < cycleEnd);

    const payingSets = {};
    commissions.forEach((c) => {
      if (!payingSets[c.referrerId]) payingSets[c.referrerId] = new Set();
      payingSets[c.referrerId].add(c.referredId);
    });

    const counts = Object.entries(payingSets).map(([uid, set]) => ({ user: userById(uid), count: set.size })).filter(x => x.user).sort((a,b) => b.count - a.count);
    return { start: cycleStart, end: cycleEnd, ranking: counts };
  }

  function rankingRow(row, i) {
    const pos = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}º`;
    return `<tr><td>${pos}</td><td><span class="pc-mini-avatar" style="${avatarVisual(row.user).style}">${avatarVisual(row.user).text}</span> ${escapeHtml(row.user.name)}</td><td>${row.count}</td></tr>`;
  }

  function pastPrizesList() { return Object.values(db.rankingPrizes || {}).sort((a, b) => b.month.localeCompare(a.month) || a.category.localeCompare(b.category)).slice(0, 12); }

  function rkMedal(i) { return i < 3 ? `rk-m${i + 1}` : "rk-mn"; }
  function rkMonthLabel(m) {
    const mt = /^(\d{4})-(\d{2})$/.exec(m || "");
    if (!mt) return escapeHtml(m || "—");
    const t = new Date(Number(mt[1]), Number(mt[2]) - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    return escapeHtml(t.charAt(0).toUpperCase() + t.slice(1));
  }
  function rkRow(row, i) {
    const av = avatarVisual(row.user);
    return `<tr><td class="rk-pos"><span class="rk-n ${rkMedal(i)}">${i + 1}</span></td><td><span class="pc-mini-avatar" style="${av.style}">${av.text}</span> ${escapeHtml(row.user.name)}</td><td class="rk-r">${row.count}</td></tr>`;
  }
  function rkPlaceholder(i) {
    return `<tr class="rk-ph"><td class="rk-pos"><span class="rk-n ${rkMedal(i)}">${i + 1}</span></td><td><span class="rk-av"></span><span class="rk-muted">Vaga aberta</span></td><td class="rk-r rk-muted">0</td></tr>`;
  }
  function rkBoard(title, col, list, emptyMsg) {
    const rows = list.map(rkRow);
    for (let i = list.length; i < 3; i++) rows.push(rkPlaceholder(i));
    return `<section class="rk-card"><div class="rk-hd"><h3>${title}</h3><span class="rk-tag">Mês atual</span></div><div class="table-wrap"><table class="rk-table"><thead><tr><th>Posição</th><th>Usuário</th><th class="rk-r">${col}</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>${list.length ? "" : `<p class="rk-empty">${emptyMsg}</p>`}</section>`;
  }
  function rkStat(label, value, hint) { return `<div class="rk-card rk-stat"><div class="l">${label}</div><div class="n">${value}</div><div class="h">${hint}</div></div>`; }

  function viewRanking() {
    const { byReferrals, byPaying } = currentMonthRanking();
    const monthLabel = new Date().toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    const prizes = pastPrizesList();
    const biweekly = currentBiweeklyRanking();
    const cycleLabel = `${fmtDate(biweekly.start)} até ${fmtDate(biweekly.end)}`;
    const dayNum = Math.min(15, Math.max(1, Math.floor((Date.now() - biweekly.start.getTime()) / 86400000) + 1));
    const topRef = byReferrals[0], topPay = byPaying[0];
    const trophy = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"></path></svg>`;

    const winRows = prizes.map((p) => {
      const isInd = p.category === "indicacoes";
      return `<tr><td data-label="Mês">${rkMonthLabel(p.month)}</td><td data-label="Categoria"><span class="rk-dot ${isInd ? "rk-dot-ind" : "rk-dot-ass"}"></span>${isInd ? "Mais indicações" : "Mais assinantes"}</td><td data-label="Vencedor">${p.winnerName ? escapeHtml(p.winnerName) : "—"}</td><td data-label="Pontuação">${p.score}</td><td data-label="Prêmio"><span class="badge ${p.delivered ? "badge-success" : "badge-warning"}">${p.delivered ? "Entregue" : "Pendente"}</span></td></tr>`;
    }).join("") || `<tr><td colspan="5" class="rk-muted rk-center">Nenhum mês fechado ainda.</td></tr>`;

    const cycleList = biweekly.ranking.slice(0, 5).map((r, i) => `<li><span class="rk-n ${rkMedal(i)}">${i + 1}</span><span class="rk-nm">${escapeHtml(r.user.name)}</span><b>${r.count}</b></li>`).join("");

    const content = `
    <section class="section" style="padding-top:44px">
      <div class="container">
        <div class="rk">
          <div>
            <span class="tag-label">Ranking de indicações</span>
            <h2 style="margin-bottom:6px">Ranking de ${escapeHtml(monthLabel)}</h2>
            <p class="field-hint" style="max-width:640px">O ranking reinicia todo mês. No fechamento, o 1º lugar de cada categoria leva o prêmio (em caso de empate, sorteio automático decide).</p>
          </div>
          <div class="rk-stats">
            ${rkStat("Líder em indicações", topRef ? topRef.count : 0, topRef ? escapeHtml(topRef.user.name) : "Seja o primeiro a pontuar")}
            ${rkStat("Líder em assinantes", topPay ? topPay.count : 0, topPay ? escapeHtml(topPay.user.name) : "Nenhuma conversão ainda")}
            ${rkStat("Evento Quinzenal", `Dia ${dayNum} de 15`, `Termina em ${fmtDate(biweekly.end)}`)}
          </div>
          <div class="rk-main">
            <div class="rk-col">
              ${rkBoard("Mais indicações", "Indicações", byReferrals, "Ninguém indicou este mês ainda.")}
              ${rkBoard("Mais assinantes indicados", "Assinantes", byPaying, "Ninguém converteu assinantes este mês ainda.")}
            </div>
            <aside class="rk-aside">
              <div class="rk-ev-top">${trophy}<span>Evento Quinzenal</span></div>
              <div class="rk-prize">até R$ 50</div><div class="rk-prize-sub">direto no Pix</div>
              <p class="rk-ev-txt">Quem indicar mais assinantes do <strong>Plano 4 dias</strong> bate a meta primeiro e ganha prêmios de até R$ 50 direto no Pix. Duração de 15 dias.</p>
              <div class="rk-ev-cycle">Ciclo atual: ${cycleLabel}</div>
              <div class="rk-bar" role="progressbar" aria-valuemin="1" aria-valuemax="15" aria-valuenow="${dayNum}" aria-label="Progresso do ciclo"><div style="width:${Math.round(dayNum / 15 * 100)}%"></div></div>
              <div class="rk-ev-cycle" style="margin-top:8px">Dia ${dayNum} de 15</div>
              ${cycleList ? `<ul class="rk-cycle-list">${cycleList}</ul>` : `<div class="rk-ev-empty">Ninguém pontuou neste ciclo ainda.</div>`}
              <a class="rk-cta" href="#/indicacoes">Indicar agora</a>
            </aside>
          </div>
          <section class="rk-card">
            <div class="rk-hd"><h3>Vencedores anteriores</h3></div>
            <div class="table-wrap"><table class="rk-table rk-win"><thead><tr><th>Mês</th><th>Categoria</th><th>Vencedor</th><th>Pontuação</th><th>Prêmio</th></tr></thead><tbody>${winRows}</tbody></table></div>
          </section>
        </div>
      </div>
    </section>`;
    const user = currentUser();
    return user ? `<div class="dash-shell"><nav class="dash-sidebar">${sideNav("/ranking")}</nav><div class="dash-main">${content}</div></div>` : content;
  }

  function sideNav(active) {
    const ic = (d) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const items = [
      ["/painel", "Visão geral", ic('<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>')],
      ["/publicar", "Publicar", ic('<path d="M12 5v14M5 12h14"/>')],
      ["/perfil", "Meu perfil", ic('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>')],
      ["/indicacoes", "Indicações", ic('<rect x="3" y="8" width="18" height="13" rx="1"/><path d="M12 8v13M3 12h18M12 8c-3 0-5-1-5-3s3-2 5 3c2-5 5-4 5-3s-2 3-5 3"/>')],
      ["/ranking", "Ranking", ic('<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4v2a3 3 0 0 0 4 3M16 6h4v2a3 3 0 0 1-4 3M12 14v4M8 21h8"/>')],
      ["/planos", "Assinatura", ic('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/>')],
      ["/comunidade", "Comunidade", ic('<path d="M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.5A8 8 0 1 1 21 12z"/>')]
    ];
    return `<div class="side-title">Meu painel</div>${items.map(([p, l, i]) => `<a class="side-link ${p === active ? "active" : ""}" href="#${p}" ${p === active ? 'aria-current="page"' : ""}>${i}<span>${l}</span></a>`).join("")}`;
  }

  function viewHome() {
    const publishedProjects = db.projects.filter((p) => p.status === "published"); const featured = publishedProjects.slice(0, 4);
    return `
    <section class="hero"><div class="container hero-inner"><div><span class="eyebrow"><span class="dot"></span> Plataforma de assinatura para criadores</span><h1>Encontre projetos, <span class="accent">compartilhe</span> suas ideias e conecte-se com criadores.</h1><p class="lead">Compartilhar Projetos é onde desenvolvedores, designers e criadores publicam o que estão construindo — e descobrem o que o resto da comunidade está criando.</p><div class="hero-cta"><a href="register.html" class="btn btn-gold btn-lg">Cadastrar grátis</a><a href="#/explorar" class="btn btn-ghost btn-lg btn-ghost-hero">Explorar projetos</a></div>${publishedProjects.length > 0 ? `<div class="hero-stats"><div><strong>${publishedProjects.length}+</strong><span>projetos publicados</span></div><div><strong>${db.publicProfiles.length}+</strong><span>criadores cadastrados</span></div><div><strong>${db.categories.length}</strong><span>categorias ativas</span></div></div>` : `<div class="hero-trust"><span>${db.categories.length} categorias</span><span>Cadastro grátis</span><span>Pagamento único</span></div>`}</div><div class="hero-visual" aria-hidden="true"><div class="fan-card fan-1"><span class="fc-cat">Design</span><h5>Verso Design System</h5><p>Componentes acessíveis para B2B.</p><div class="fc-foot"><span>Marina D.</span><span class="fc-badge">PRO</span></div></div><div class="fan-card fan-2"><span class="fc-cat">Mobile</span><h5>Trilha</h5><p>Trilhas offline para exploradores.</p><div class="fc-foot"><span>Marina D.</span><span>2 dias</span></div></div><div class="fan-card fan-3"><span class="fc-cat">Web</span><h5>Nimbus</h5><p>Financeiro para freelancers.</p><div class="fc-foot"><span>Marina D.</span><span class="fc-badge">PRO</span></div></div><div class="fan-card fan-4"><span class="fc-cat">IA</span><h5>Seu projeto aqui</h5><p>Publique e alcance a comunidade.</p><div class="fc-foot"><span>Você</span><span>Hoje</span></div></div></div></div></section>
    <section class="section section-alt"><div class="container"><div class="section-head"><div><span class="tag-label">Como funciona</span><h2>Três passos para publicar seu projeto</h2></div></div><div class="steps-grid"><div class="step-card"><div class="step-num">01</div><h3>Crie sua conta grátis</h3><p>Cadastro leva menos de um minuto. Contas gratuitas já podem explorar todos os projetos publicados.</p></div><div class="step-card"><div class="step-num">02</div><h3>Assine um plano</h3><p>Escolha entre 4 ou 7 dias de publicação ativa. Pague uma vez e publique quantos projetos quiser no período.</p></div><div class="step-card"><div class="step-num">03</div><h3>Publique e conecte-se</h3><p>Adicione imagens, categoria, link e contato. Participe da comunidade e receba feedback de outros criadores.</p></div></div></div></section>
    <section class="section"><div class="container"><div class="section-head"><div><span class="tag-label">Planos</span><h2>Escolha quanto tempo seu projeto fica no ar</h2></div><a href="#/planos" class="link">Ver todos os planos →</a></div><div class="home-plans"><div class="home-plan"><h3>4 dias de publicação</h3><div class="hp-price">${fmtBRL(PLANS.p4.price)}</div><span class="hp-note">pagamento único</span><ul><li>Publique quantos projetos quiser</li><li>Imagens, categoria, link e contato</li><li>Feedback da comunidade</li></ul><a href="#/planos" class="btn btn-ghost btn-lg">Assinar 4 dias</a></div><div class="home-plan home-plan-featured"><h3>7 dias de publicação</h3><div class="hp-price">${fmtBRL(PLANS.p7.price)}</div><span class="hp-note">pagamento único</span><ul><li>Publique quantos projetos quiser</li><li>Imagens, categoria, link e contato</li><li>Feedback da comunidade</li></ul><a href="#/planos" class="btn btn-gold btn-lg">Assinar 7 dias</a></div></div></div></section>
    <section class="section"><div class="container"><div class="section-head"><div><span class="tag-label">Recém-publicados</span><h2>Projetos em destaque</h2></div><a href="#/explorar" class="link">Ver todos os projetos →</a></div><div class="project-grid">${featured.map(projectCard).join("") || emptyState("Seja o primeiro a publicar", "Ainda não há projetos por aqui. O seu pode abrir a vitrine.", true)}</div></div></section>
    <section class="section-tight"><div class="cta-band"><h2>Pronto para mostrar o que você está construindo?</h2><p>Assine um plano de publicação e coloque seu projeto na frente de toda a comunidade.</p><div class="cta-actions"><a href="#/planos" class="btn btn-gold btn-lg">Assinar para publicar</a><a href="#/explorar" class="btn btn-ghost btn-lg btn-ghost-hero">Explorar projetos</a></div></div></section>`;
  }

  function communityEmpty(user) { return `<div class="explore-empty"><svg width="132" height="104" viewBox="0 0 132 104" aria-hidden="true"><rect x="10" y="10" width="74" height="48" rx="14" fill="#2447E0"/><path d="M26 58l-2 16 18-16z" fill="#2447E0"/><circle cx="34" cy="34" r="4" fill="#fff"/><circle cx="48" cy="34" r="4" fill="#fff"/><circle cx="62" cy="34" r="4" fill="#fff"/><rect x="50" y="42" width="74" height="48" rx="14" fill="#FFE6A6"/><path d="M106 90l4 14-20-14z" fill="#FFE6A6"/><path d="M70 66h34M70 76h20" stroke="#7A4B00" stroke-width="4" stroke-linecap="round"/></svg><h3>Ainda não há publicações</h3><p>Seja a primeira pessoa a iniciar uma conversa.</p>${user ? "" : `<div class="explore-empty-actions"><a href="login.html?redirect=comunidade" class="btn btn-gold">Entrar para publicar</a></div>`}</div>`; }
  function emptyState(msg, sub, cta) { return `<div class="empty-state" style="grid-column:1/-1">${cta ? `<svg class="es-icon" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 9v6M9 12h6"/></svg>` : ""}<h3>${escapeHtml(msg)}</h3>${sub ? `<p>${escapeHtml(sub)}</p>` : ""}${cta ? `<a href="#/planos" class="btn btn-gold">Publicar meu projeto</a>` : ""}</div>`; }

  function viewExplore(params) {
    const search = (params.q || "").toLowerCase();
    const aba = params.aba === "alta" || params.aba === "novos" ? params.aba : "todos";
    let list = db.projects.filter((p) => p.status === "published");
    if (search) list = list.filter((p) => p.title.toLowerCase().includes(search) || p.description.toLowerCase().includes(search));

    const qSuffix = params.q ? "q=" + encodeURIComponent(params.q) + "&" : "";
    const tabsHtml = `<div class="explore-tabs">
      <a href="#/explorar?${qSuffix}aba=todos" class="chip ${aba === "todos" ? "is-active" : ""}">Todos</a>
      <a href="#/explorar?${qSuffix}aba=alta" class="chip ${aba === "alta" ? "is-active" : ""}">Em Alta</a>
      <a href="#/explorar?${qSuffix}aba=novos" class="chip ${aba === "novos" ? "is-active" : ""}">Novidades</a>
    </div>`;
    const exploreEmpty = () => `<div class="explore-empty"><svg width="132" height="104" viewBox="0 0 132 104" aria-hidden="true"><rect x="14" y="26" width="64" height="58" rx="10" fill="#FFE6A6" transform="rotate(-8 46 55)"/><rect x="38" y="14" width="64" height="58" rx="10" fill="#2447E0" opacity=".9" transform="rotate(6 70 43)"/><circle cx="92" cy="62" r="20" fill="#fff" stroke="#0B1B3F" stroke-width="5"/><path d="M107 77l16 16" stroke="#0B1B3F" stroke-width="6" stroke-linecap="round"/></svg><h3>Nenhum projeto encontrado</h3><p>Tente ajustar a busca ou limpar os filtros. Ou seja o primeiro a publicar por aqui.</p><div class="explore-empty-actions"><a href="#/explorar" class="btn btn-ghost">Limpar filtros</a><a href="#/planos" class="btn btn-gold">Publicar meu projeto</a></div></div>`;

    let bodyHtml;
    if (aba === "alta") {
      const sorted = list.slice().sort((a, b) => (b.views || 0) - (a.views || 0));
      bodyHtml = `<div class="project-grid">${sorted.map(projectCard).join("") || exploreEmpty()}</div>`;
    } else if (aba === "novos") {
      const sorted = list.slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      bodyHtml = `<div class="project-grid">${sorted.map(projectCard).join("") || exploreEmpty()}</div>`;
    } else {
      const grouped = {}; db.categories.forEach(c => grouped[c.id] = { name: c.name, projects: [] }); grouped["geral"] = { name: "Geral", projects: [] };
      list.forEach(p => { const cId = p.categoryId || "geral"; if(grouped[cId]) grouped[cId].projects.push(p); });
      bodyHtml = Object.values(grouped).filter(g => g.projects.length > 0).map(g => `<div class="category-section" style="margin-bottom: 48px;"><h3 style="margin-bottom: 20px; border-bottom: 2px solid var(--gold-500, #d4af37); padding-bottom: 8px; display: inline-block;">${escapeHtml(g.name)}</h3><div class="project-grid">${g.projects.map(projectCard).join("")}</div></div>`).join("") || exploreEmpty();
    }

    const total = list.length;
    return `<section class="explore-hero"><div class="container"><span class="eyebrow"><span class="dot"></span> Catálogo</span><h1>Explorar projetos</h1><p class="lead">Descubra o que criadores de todo o Brasil estão construindo agora.</p><div class="explore-search"><svg class="explore-search-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input id="searchInput" class="search-input" type="search" aria-label="Buscar projetos" placeholder="Buscar projetos por nome ou descrição…" value="${escapeHtml(params.q || "")}"></div></div></section><section class="explore-results"><div class="container"><div class="explore-bar">${tabsHtml}</div><p class="explore-count"><strong>${total} ${total === 1 ? "projeto" : "projetos"}</strong> ${total === 1 ? "encontrado" : "encontrados"}</p>${bodyHtml}</div></section>`;
  }

  function projectCard(p) {
    const img = p.images && p.images[0];
    const views = p.views || 0;
    const viewsLabel = views ? ` · ${views} ${views === 1 ? "visualização" : "visualizações"}` : "";
    return `<a href="#/projeto/${p.id}" class="project-card"><div class="pc-thumb">${img ? `<img src="${img}" alt="${escapeHtml(p.title)}" loading="lazy">` : ""}<span class="pc-cat">${escapeHtml(categoryName(p.categoryId))}</span></div><div class="pc-body"><h3>${escapeHtml(p.title)}</h3><p>${escapeHtml(p.description)}</p><div class="pc-meta"><span class="author"><span class="pc-mini-avatar" style="${avatarVisual(userById(p.ownerId) || { name: p.ownerName }).style}">${avatarVisual(userById(p.ownerId) || { name: p.ownerName }).text}</span>${escapeHtml(p.ownerName)}</span><span>${fmtDate(p.createdAt)}${viewsLabel}</span></div></div></a>`;
  }

  function viewProjectDetail(id) {
    const p = db.projects.find((pj) => pj.id === id); if (!p) return view404(); 
    const img = (p.images && p.images[0]) || "";
    const user = currentUser();

    const projectReviews = p.reviews || [];
    const avgRating = projectReviews.length ? (projectReviews.reduce((acc, r) => acc + r.rating, 0) / projectReviews.length).toFixed(1) : 0;
    const hasRated = user ? projectReviews.some(r => r.userId === user.id) : false;

    let starsHtml = "";
    for (let i = 1; i <= 5; i++) {
      starsHtml += getStarSvg(18, i <= Math.round(avgRating));
    }

    let reviewsListHtml = projectReviews.map(r => {
      let rStars = "";
      for (let i = 1; i <= 5; i++) {
        rStars += getStarSvg(14, i <= r.rating);
      }
      return `
      <div style="background: var(--surface-alt, rgba(255,255,255,0.03)); padding: 16px; border-radius: 12px; margin-bottom: 12px; border: 1px solid var(--border, rgba(255,255,255,0.05));">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
          <strong style="font-size: 14px; color: var(--ink-900);">${escapeHtml(r.userName)}</strong>
          <div style="display: flex; align-items: center; gap: 2px;">${rStars}</div>
        </div>
        <p style="font-size: 14.5px; color: var(--ink-700); margin: 0; line-height: 1.5;">${escapeHtml(r.comment)}</p>
        <span style="font-size: 11px; color: var(--ink-300); display: block; margin-top: 8px;">${fmtDate(r.createdAt)}</span>
      </div>
      `;
    }).join("");

    if (projectReviews.length === 0) {
      reviewsListHtml = `<p class="muted" style="font-size: 14px; text-align: center; padding: 20px 0;">Ainda não há avaliações. Seja o primeiro a avaliar este projeto!</p>`;
    }

    const reviewLabel = projectReviews.length === 1 ? "avaliação" : "avaliações";

    let reviewFormHtml = "";
    if (!user) {
      reviewFormHtml = `<div class="panel text-center mt-3"><p class="muted">Faça login para avaliar.</p><a href="login.html?redirect=projeto/${p.id}" class="btn btn-ghost btn-sm mt-2">Entrar</a></div>`;
    } else if (hasRated) {
      reviewFormHtml = `<div class="panel text-center mt-3" style="border-color: var(--green-700);"><p style="color: var(--green-700); font-weight: 600; margin: 0;">✓ Você já avaliou este projeto.</p></div>`;
    } else if (user.id === p.ownerId) {
      reviewFormHtml = `<div class="panel text-center mt-3"><p class="muted" style="margin: 0;">Você não pode avaliar o seu próprio projeto.</p></div>`;
    } else {
      reviewFormHtml = `
        <form id="projectReviewForm" data-project="${p.id}" class="panel mt-3" style="background: var(--bg-card);">
          <h4 style="margin-bottom: 12px;">Deixe sua avaliação</h4>
          <div style="margin-bottom: 16px;">
            <label class="muted" style="font-size: 12px; display: block; margin-bottom: 4px;">Nota (Estrelas)</label>
            <div id="starRatingInput" style="display: flex; gap: 8px; cursor: pointer;">
              <span data-val="1">${getStarSvg(32, false)}</span>
              <span data-val="2">${getStarSvg(32, false)}</span>
              <span data-val="3">${getStarSvg(32, false)}</span>
              <span data-val="4">${getStarSvg(32, false)}</span>
              <span data-val="5">${getStarSvg(32, false)}</span>
            </div>
            <input type="hidden" name="rating" id="projectRatingVal" value="0" required>
          </div>
          <div class="field">
            <label>Comentário</label>
            <textarea name="comment" rows="3" required placeholder="Conte à comunidade o que achou deste projeto..."></textarea>
          </div>
          <button type="submit" class="btn btn-primary btn-block">Enviar Avaliação</button>
        </form>
      `;
    }

    return `
    <div class="project-detail container">
      <div class="breadcrumb">
        <a href="#/explorar">Explorar</a> / ${escapeHtml(categoryName(p.categoryId))} / <span class="muted">Detalhes</span>
      </div>
      
      <div style="margin-bottom: 24px; max-width: 760px;">
        <span class="pd-cat-badge">${escapeHtml(categoryName(p.categoryId))}</span>
        <div style="margin-top: 14px;">
          <span class="muted" style="font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 700; font-family: var(--font-mono);">Título</span>
          <h1 class="pd-title" style="margin-top: 4px; margin-bottom: 8px;">${escapeHtml(p.title)}</h1>
          
          <!-- ESTRELAS NO TOPO -->
          <div style="display: flex; align-items: center; gap: 8px; margin-top: 8px;">
            <div style="display: flex;">${starsHtml}</div>
            <span style="font-size: 14px; color: var(--ink-700); font-weight: 600;">${avgRating} <span style="font-weight: 400;">(${projectReviews.length} ${reviewLabel})</span></span>
          </div>
        </div>
      </div>

      <div class="pd-grid">
        <div class="pd-main">
          <div class="pd-gallery">${img ? `<img src="${img}" alt="${escapeHtml(p.title)}">` : `<span class="muted">Sem imagem</span>`}</div>
          ${p.images && p.images.length > 1 ? `<div class="pd-thumbs">${p.images.map((im, i) => `<img src="${im}" class="${i === 0 ? "active" : ""}" alt="">`).join("")}</div>` : ""}
          
          <div style="margin-top: 32px;">
            <span class="muted" style="font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 700; font-family: var(--font-mono);">Descrição</span>
            <div class="pd-desc" style="margin-top: 8px; font-size: 15.5px; line-height: 1.7;">${escapeHtml(p.description)}</div>
          </div>

          <!-- BLOCO DE AVALIAÇÕES (REVIEWS) -->
          <div style="margin-top: 48px; border-top: 1px solid var(--border-color, rgba(255,255,255,0.08)); padding-top: 32px;">
            <h3 style="margin-bottom: 20px; font-size: 20px;">Avaliações do Projeto</h3>
            <div id="reviewsContainer">
              ${reviewsListHtml}
            </div>
            ${reviewFormHtml}
          </div>
        </div>
        
        <aside class="pd-side">
          <h4>Sobre o projeto</h4>
          <div class="pd-row"><span>Responsável</span><span>${escapeHtml(p.ownerName)}</span></div>
          <div class="pd-row"><span>Contato</span><span>${escapeHtml(p.contact)}</span></div>
          <div class="pd-row"><span>Categoria</span><span>${escapeHtml(categoryName(p.categoryId))}</span></div>
          <div class="pd-row"><span>Publicado em</span><span>${fmtDate(p.createdAt)}</span></div>
          <a href="${escapeHtml(p.link)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-block" style="margin-top: 16px;">Acessar projeto ↗</a>
          <button type="button" class="btn btn-outline-gold btn-block" style="margin-top:8px" data-share-title="${escapeHtml(p.title)}">Compartilhar projeto</button>
        </aside>
      </div>
    </div>`;
  }

  function viewPublish(params) {
    const user = currentUser();
    if (!canPublish(user)) return `<div class="auth-shell"><div class="auth-card text-center"><h2>Assinatura necessária</h2><p class="sub">Para publicar projetos na plataforma, você precisa de uma assinatura ativa.</p><a href="#/planos" class="btn btn-gold btn-block">Ver planos de assinatura</a></div></div>`;
    let editProj = null; if (params && params.edit) editProj = db.projects.find(p => p.id === params.edit && p.ownerId === user.id);
    const isEdit = !!editProj;
    const titleVal = editProj ? escapeHtml(editProj.title) : ""; const descVal = editProj ? escapeHtml(editProj.description) : ""; const linkVal = editProj ? escapeHtml(editProj.link) : ""; const catIdVal = editProj ? editProj.categoryId : ""; const ownerNameVal = editProj ? escapeHtml(editProj.ownerName) : escapeHtml(user.name); const contactVal = editProj ? escapeHtml(editProj.contact) : escapeHtml(user.email);
    const adminPill = user.role === "admin" ? `<div class="pub-pill"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>Publicando como administrador, sem precisar de assinatura</div>` : "";
    const editNote = isEdit ? `<div class="badge badge-warning" style="margin-top:12px;display:inline-block;white-space:normal">Corrija as informações abaixo para reenviar seu projeto.</div>` : "";
    const sec = (n, t, inner) => `<section class="pub-sec"><div class="pub-sh"><span class="pub-sn" aria-hidden="true">${n}</span><h2>${t}</h2></div>${inner}</section>`;
    const tipsHtml = ["Use um nome claro e fácil de lembrar.", "Explique para quem o projeto serve.", "Escolha a categoria correta. Posts na categoria errada são recusados.", "Confira se o link abre sem erro."].map((t) => `<div class="pub-tip"><i aria-hidden="true">✓</i><span>${t}</span></div>`).join("");
    return `<div class="dash-shell"><nav class="dash-sidebar" aria-label="Menu do painel">${sideNav("/publicar")}</nav><div class="dash-main dash-v2 pub-page"><div class="pub-head"><span class="tag-label">${isEdit ? "Revisão de Projeto" : "Novo projeto"}</span><h1>${isEdit ? "Editar e reenviar projeto" : "Publicar projeto"}</h1>${adminPill}${editNote}</div><div class="pub-grid"><form id="publishForm" class="panel pub-form">${isEdit ? `<input type="hidden" name="editingProjectId" value="${escapeHtml(editProj.id)}">` : ""}${sec(1, "Sobre o projeto", `<div class="field"><label for="pubTitle">Nome do projeto</label><input id="pubTitle" name="title" required placeholder="Ex.: Nimbus — painel financeiro" value="${titleVal}"></div><div class="field"><label for="pubDesc">Descrição</label><textarea id="pubDesc" name="description" rows="5" required placeholder="Conte o que é, para quem serve e o que torna especial.">${descVal}</textarea></div><div class="pub-row"><div class="field"><label for="pubCat">Categoria</label><select id="pubCat" name="categoryId" required><option value="">Selecione…</option>${db.categories.map((c) => `<option value="${c.id}" ${c.id === catIdVal ? "selected" : ""}>${escapeHtml(c.name)}</option>`).join("")}</select></div><div class="field"><label for="pubLink">Link do projeto</label><input id="pubLink" name="link" type="url" required placeholder="https://" value="${linkVal}"></div></div>`)}${sec(2, "Imagens", `<div class="field"><label class="pub-drop" for="imageInput"><input type="file" id="imageInput" accept="image/*" multiple><b>Escolher imagens</b><span>${isEdit ? "Remova ou adicione fotos — até 4 no total." : "Envie até 4 imagens do seu projeto."}</span></label><div class="upload-preview" id="uploadPreview"></div></div>`)}${sec(3, "Contato", `<div class="pub-row"><div class="field"><label for="pubOwner">Nome do responsável</label><input id="pubOwner" name="ownerName" required value="${ownerNameVal}"></div><div class="field"><label for="pubContact">Forma de contato</label><input id="pubContact" name="contact" required placeholder="E-mail ou telefone (WhatsApp)" value="${contactVal}"></div></div>`)}<div class="field-error" id="publishError"></div><div class="pub-actions"><a class="btn pub-cancel" href="#/painel">Cancelar</a><button class="btn btn-primary" type="submit">${isEdit ? "Reenviar projeto" : "Publicar projeto"}</button></div></form><aside class="panel pub-tips"><h2>Antes de publicar</h2>${tipsHtml}<p class="pub-note">Todas as postagens passam por revisão antes de serem publicadas na vitrine.</p></aside></div></div></div>`;
  }

  function viewCommunity() {
    const user = currentUser(); const posts = db.posts.slice().sort((a, b) => { if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1; return new Date(b.createdAt) - new Date(a.createdAt); });
    return `<section class="community-hero"><div class="container"><span class="eyebrow"><span class="dot"></span> Comunidade</span><h1>Converse com outros criadores</h1><p class="lead">Tire dúvidas, peça feedback e acompanhe o que a comunidade está construindo.</p></div></section><section class="community-body"><div class="container community-layout"><div>${user ? `<div class="composer"><textarea id="postInput" placeholder="Compartilhe uma novidade, peça feedback ou converse sobre a plataforma…"></textarea><div class="composer-foot"><span class="muted" style="font-size:12.5px">Publicando como ${escapeHtml(user.name)}</span><button class="btn btn-primary btn-sm" id="postSubmit">Publicar</button></div></div>` : `<div class="guest-composer"><div class="gc-row"><span class="gc-avatar"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg></span><textarea disabled rows="3" aria-label="Escreva uma publicação" placeholder="Compartilhe uma novidade, peça feedback ou converse sobre a plataforma…"></textarea></div><div class="gc-foot"><span class="gc-lock"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>Entre na sua conta para participar da comunidade.</span><div class="gc-actions"><a href="login.html?redirect=comunidade" class="btn btn-ghost">Entrar</a><a href="register.html" class="btn btn-gold">Criar conta</a></div></div></div>`}<div class="feed-head"><h2>Publicações recentes</h2><span>${posts.length} ${posts.length === 1 ? "publicação" : "publicações"}</span></div><div id="postsList">${posts.map((p) => { const author = userById(p.authorId); const likesObj = p.likes || {}; const likeCount = Object.keys(likesObj).length; const iLiked = !!(user && likesObj[user.id]); return `<article class="post-card" data-post="${p.id}"><div class="post-head"><div class="post-author"><span class="pc-mini-avatar" style="${avatarVisual(author).style}width:34px;height:34px;font-size:13px">${avatarVisual(author).text}</span><div><strong>${escapeHtml(author ? author.name : "Usuário removido")}</strong><br><span>${fmtDateTime(p.createdAt)}</span></div></div><div style="display:flex;gap:6px;align-items:center">${p.pinned ? `<span class="badge badge-gold" title="Publicação fixada">📌 Fixado</span>` : ""}${author && author.role === "admin" ? `<span class="badge badge-blue">Equipe</span>` : ""}${user && user.role === "admin" ? `<button class="pin-toggle btn btn-sm btn-ghost" data-post="${p.id}" title="${p.pinned ? "Desfixar" : "Fixar no topo"}">${p.pinned ? "Desfixar" : "📌 Fixar"}</button>` : ""}</div></div><div class="post-body">${escapeHtml(p.content)}</div><div class="post-actions"><button class="like-toggle${iLiked ? " is-liked" : ""}" data-post="${p.id}" style="${iLiked ? "color:var(--red-600,#e0245e)" : ""}">${iLiked ? "❤️" : "🤍"} ${likeCount}</button><button class="comment-toggle" data-post="${p.id}">💬 ${p.comments.length} comentário(s)</button></div><div class="comment-section" data-post-comments="${p.id}" style="display:none"><div class="comment-list">${p.comments.map((c) => { const cAuth = userById(c.authorId); return `<div class="comment" data-comment="${c.id}"><span class="pc-mini-avatar" style="${avatarVisual(cAuth).style}">${avatarVisual(cAuth).text}</span><div style="flex:1"><div class="comment-body"><strong>${escapeHtml(cAuth ? cAuth.name : "Usuário removido")}</strong><p>${escapeHtml(c.content)}</p></div><div class="post-actions" style="border:none;padding-top:6px"><button class="reply-toggle" data-post="${p.id}" data-comment="${c.id}">Responder</button><span class="muted">${fmtDateTime(c.createdAt)}</span></div><div class="reply-list">${(c.replies || []).map((r) => { const rAuth = userById(r.authorId); return `<div class="comment"><span class="pc-mini-avatar" style="${avatarVisual(rAuth).style}">${avatarVisual(rAuth).text}</span><div class="comment-body"><strong>${escapeHtml(rAuth ? rAuth.name : "Usuário removido")}</strong><p>${escapeHtml(r.content)}</p></div></div>`; }).join("")}</div><form class="comment-reply-form" data-post="${p.id}" data-comment="${c.id}" style="display:none"><input type="text" placeholder="Escreva uma resposta…" required><button class="btn btn-sm btn-primary" type="submit">Enviar</button></form></div></div>`; }).join("")}</div><form class="comment-reply-form comment-new-form" data-post="${p.id}" style="margin-top:12px"><input type="text" placeholder="Escreva um comentário…" required><button class="btn btn-sm btn-primary" type="submit">Comentar</button></form></div></article>`; }).join("") || communityEmpty(user)}</div></div><aside><div class="side-card"><h4>Boas práticas</h4><ul class="rules-list"><li><svg width="22" height="22" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="var(--gold-100)"/><path d="M6 10.5l2.7 2.7L14 7.8" stroke="var(--gold-700)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Seja respeitoso com os outros criadores</span></li><li><svg width="22" height="22" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="var(--gold-100)"/><path d="M6 10.5l2.7 2.7L14 7.8" stroke="var(--gold-700)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Evite spam e divulgação fora de contexto</span></li><li><svg width="22" height="22" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="var(--gold-100)"/><path d="M6 10.5l2.7 2.7L14 7.8" stroke="var(--gold-700)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Mantenha o foco em projetos, feedback e aprendizado</span></li></ul><p class="rules-note">Publicações ofensivas podem ser removidas pela moderação.</p></div><div class="side-card"><h4>Estatísticas</h4><div class="stat-tiles"><div><strong>${db.posts.length}</strong><span>publicações</span></div><div><strong>${db.publicProfiles.length}</strong><span>membros</span></div></div></div><div class="side-card side-card-wa"><h4>Converse também no WhatsApp</h4><p>Entre no canal da comunidade e acompanhe as novidades.</p><a href="https://chat.whatsapp.com/L9d1UKFRsKvIFtm0W9jPJi" target="_blank" rel="noopener noreferrer" class="wa-btn">Entrar no canal</a></div></aside></div></section>`;
  }

  function viewPlans() {
    const user = currentUser(); const active = isSubscriptionActive(user);
    return `<section class="section" style="padding-top:52px"><div class="container text-center" style="margin-bottom:44px"><span class="tag-label">Planos de assinatura</span><h2>Assine para <span class="plan-hl">publicar</span> seus projetos</h2><p class="muted" style="max-width:520px;margin:12px auto 0">Contas gratuitas podem visualizar todos os projetos. Para publicar, escolha um plano abaixo.</p>${user && user.role === "admin" ? "" : active ? `<div class="badge badge-success mt-2">Assinatura ativa até ${fmtDate(user.subscription.expiresAt)}</div>` : user ? `<div class="badge badge-danger mt-2">Você ainda não tem assinatura ativa</div>` : ""}</div><div class="container"><div class="plans-grid"><div class="plan-card card-teste"><span class="plan-name">Plano Teste</span><div class="plan-price">R$ 5<span>,00</span></div><div class="plan-day">${fmtBRL(PLANS.pTeste.price / PLANS.pTeste.days)} por dia</div><div class="plan-duration">Válido por 2 dias</div><ul class="plan-features"><li>Permite publicar projetos</li><li>Acesso à área de publicação</li><li>Expira automaticamente após 2 dias</li></ul><button class="btn btn-plan btn-block" data-plan="pTeste">Assinar plano teste</button></div><div class="plan-card card-4dias"><span class="plan-name">Plano 4 dias</span><div class="plan-price">R$ 10<span>,00</span></div><div class="plan-day">${fmtBRL(PLANS.p4.price / PLANS.p4.days)} por dia</div><div class="plan-duration">Publicação ativa por 4 dias</div><ul class="plan-features"><li>Publique projetos ilimitados no período</li><li>Página individual para cada projeto</li><li>Participação na comunidade</li><li>Programa de indicação incluso</li></ul><button class="btn btn-plan btn-block" data-plan="p4">Assinar plano 4 dias</button></div><div class="plan-card"><span class="plan-name">Plano 7 dias</span><div class="plan-price">R$ 20<span>,00</span></div><div class="plan-day">${fmtBRL(PLANS.p7.price / PLANS.p7.days)} por dia</div><div class="plan-duration">Publicação ativa por 7 dias</div><ul class="plan-features"><li class="plan-lead">Tudo do plano de 4 dias, mais:</li><li>Mais tempo de visibilidade</li></ul><button class="btn btn-plan btn-block" data-plan="p7">Assinar plano 7 dias</button></div><div class="plan-card card-mensal featured"><span class="plan-name">Plano Mensal</span><div class="plan-price">R$ 50<span>,00</span></div><div class="plan-day">${fmtBRL(PLANS.pMensal.price / PLANS.pMensal.days)} por dia</div><div class="plan-duration">Válido por 30 dias</div><div class="plan-save">${Math.round((1 - (PLANS.pMensal.price / PLANS.pMensal.days) / (PLANS.p7.price / PLANS.p7.days)) * 100)}% mais barato por dia que o plano de 7 dias</div><ul class="plan-features"><li>Permite publicar projetos durante todo o período</li><li>Acesso completo à área de publicação</li><li>Expira automaticamente após 30 dias</li></ul><button class="btn btn-plan btn-block" data-plan="pMensal">Assinar plano mensal</button></div></div></div></section>`;
  }

  function view404() { return `<div class="section text-center"><div class="container"><h2>Página não encontrada</h2><p class="muted mt-1">O endereço acessado não existe.</p><a href="#/" class="btn btn-primary mt-3">Voltar para o início</a></div></div>`; }

  function notificationCard(n) {
    let color = "var(--ink-700)"; let border = n.read ? "1px solid var(--ink-200)" : "1px solid var(--gold-400)"; let title = "Notificação";
    if (n.message.includes("reprovado") || n.message.includes("não foi aprovado") || n.message.includes("ATENÇÃO")) { color = "var(--red-600)"; title = "Ação Necessária"; } else if (n.message.includes("aprovado") || n.message.includes("sucesso") || n.message.includes("disponível") || n.message.includes("Parabéns")) { color = "var(--green-700)"; title = "Aprovado"; }
    let msgHtml = escapeHtml(n.message); let actionBtn = "";
    if (n.projectId && (n.message.includes("ATENÇÃO") || n.message.includes("reprovado"))) { actionBtn = `<a href="#/publicar?edit=${n.projectId}" class="btn btn-sm btn-primary mt-2" style="display:inline-block">Editar e reenviar projeto</a>`; }
    return `<div class="panel" data-notification="${n.id}" style="border:${border};padding:16px 18px;margin-bottom:10px;"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;"><div style="flex:1"><div style="font-weight:600;font-size:13px;color:${color};margin-bottom:4px">${title}</div><p style="font-size:13.5px;color:var(--ink-700);line-height:1.4;word-break:break-word;">${msgHtml}</p>${actionBtn}</div>${n.read ? "" : `<button class="btn btn-sm btn-ghost" data-mark-read="${n.id}" style="flex:none">Marcar lida</button>`}</div><span class="muted" style="font-size:12px;display:block;margin-top:10px" title="${fmtDateTime(n.createdAt)}">${timeAgo(n.createdAt)}</span></div>`;
  }

  function viewDashboard() {
    const user = currentUser(); const myProjects = db.projects.filter((p) => p.ownerId === user.id); const active = isSubscriptionActive(user);
    const allNotifications = myNotifications(user.id); const unreadCount = allNotifications.filter((n) => !n.read).length;
    let notifHtml = "";
    if (allNotifications.length > 0) {
       const topNotifs = allNotifications.slice(0, 5); const hasMore = allNotifications.length > 5;
       notifHtml = `<div class="panel" id="notificationsSection" style="margin-bottom:22px"><div class="panel-head"><div style="display:flex;align-items:center;gap:8px"><h3>Notificações</h3>${unreadCount > 0 ? `<span class="badge badge-danger">${unreadCount} não lida(s)</span>` : ""}</div>${unreadCount > 0 ? `<button class="btn btn-sm btn-ghost" id="markAllReadBtn">Marcar todas como lidas ✓</button>` : ""}</div><div id="notifListContainer">${topNotifs.map(notificationCard).join("")}</div>${hasMore ? `<button class="btn btn-sm btn-ghost btn-block mt-2" id="showAllNotifsBtn">Ver todas as ${allNotifications.length} notificações</button>` : ""}<div id="allNotifsContainer" style="display:none">${allNotifications.slice(5).map(notificationCard).join("")}</div></div>`;
    }
    const pubCount = myProjects.filter((p) => p.status === "published").length;
    const pendingCount = myProjects.filter((p) => p.status !== "published" && p.status !== "rejected").length;
    const rejectedProj = myProjects.find((p) => p.status === "rejected");
    const refCount = db.referrals.filter((r) => r.referrerId === user.id).length;
    const commissionTxt = fmtBRL(availableCommission(user.id));
    const subUntil = user.subscription && user.subscription.expiresAt ? fmtDate(user.subscription.expiresAt) : "";
    const nsSteps = [];
    if (rejectedProj) nsSteps.push({ warn: true, html: `<strong>Corrija o projeto “${escapeHtml(rejectedProj.title)}”.</strong> Ele não foi aprovado. Veja o motivo nas notificações e publique novamente.`, btn: `<a class="ns-btn" href="#/publicar?edit=${rejectedProj.id}">Publicar novamente</a>` });
    if (!active && user.role !== "admin") nsSteps.push({ warn: true, html: `<strong>Renove a sua assinatura.</strong> Ela expirou. Renove para voltar a publicar projetos.`, btn: `<a class="ns-btn" href="#/planos">Ver planos</a>` });
    if (pendingCount > 0) nsSteps.push({ html: `<strong>Aguarde a aprovação.</strong> Você tem ${pendingCount} ${pendingCount === 1 ? "projeto" : "projetos"} em revisão.` });
    if (pubCount === 0 && !rejectedProj && pendingCount === 0) nsSteps.push({ html: `<strong>Publique o seu primeiro projeto.</strong> Você ainda não publicou nenhum projeto.`, btn: `<a class="ns-btn ns-btn-solid" href="#/publicar">Publicar</a>` });
    nsSteps.push({ html: `<strong>Acompanhe suas indicações.</strong> Você tem ${refCount} ${refCount === 1 ? "indicação" : "indicações"} e comissões disponíveis de ${commissionTxt}.`, btn: `<a class="ns-btn" href="#/indicacoes">Ver indicações</a>` });
    const nextStepsHtml = `<section class="panel next-steps" aria-labelledby="nsTitle"><div class="panel-head"><h3 id="nsTitle">Seus próximos passos</h3></div><ol class="ns-list">${nsSteps.map((st, i) => `<li class="ns-item ${st.warn ? "warn" : ""}"><span class="ns-num" aria-hidden="true">${i + 1}</span><div class="ns-text">${st.html}</div>${st.btn || ""}</li>`).join("")}</ol></section>`;
    const statusCard = user.role === "admin"
      ? { v: "Administrador", h: "Acesso completo à plataforma" }
      : active ? { v: "Ativa", h: subUntil ? `Válida até ${subUntil}` : "Assinatura em dia" }
      : { v: "Expirada", h: `<a href="#/planos">Renovar plano →</a>` };
    return `<div class="dash-shell"><nav class="dash-sidebar" aria-label="Menu do painel">${sideNav("/painel")}</nav><div class="dash-main dash-v2"><div class="dash-head"><div><h1>Olá, ${escapeHtml(user.name.split(" ")[0])}</h1><p>Aqui está um resumo da sua conta em Compartilhar Projetos.</p></div><a href="#/publicar" class="btn btn-gold dash-cta">+ Publicar projeto</a></div><div class="stat-grid"><div class="stat-card sc-blue"><div class="stat-label">Indicações</div><div class="stat-value">${refCount}</div><a class="stat-hint" href="#/indicacoes">Ver indicações →</a></div><div class="stat-card sc-gold"><div class="stat-label">Comissões disponíveis</div><div class="stat-value">${commissionTxt}</div><a class="stat-hint" href="#/indicacoes">Solicitar saque →</a></div><div class="stat-card sc-dark"><div class="stat-label">Projetos publicados</div><div class="stat-value">${pubCount}</div><a class="stat-hint" href="#/publicar">Publicar novo →</a></div><div class="stat-card sc-mint"><div class="stat-label">Status da assinatura</div><div class="stat-value stat-value--text">${statusCard.v}</div><div class="stat-hint">${statusCard.h}</div></div></div>${nextStepsHtml}${notifHtml}<div class="panel"><div class="panel-head"><h3>Seus projetos</h3><a href="#/publicar" class="link">Publicar novo →</a></div><div class="table-wrap"><table class="data-table data-table--cards"><thead><tr><th>Projeto</th><th>Categoria</th><th>Status</th><th>Ações</th></tr></thead><tbody>${myProjects.map((p) => { 
      let badge = ''; let action = `<a href="#/projeto/${p.id}" class="link">Acessar ↗</a>`; 
      if (p.status === 'published') { 
        badge = '<span class="badge badge-success">Aprovado</span>'; 
        action = `<a href="#/projeto/${p.id}" class="link">Acessar ↗</a> | <a href="#/publicar?edit=${p.id}" class="link" style="color:var(--gold-500)">Editar</a>`;
      } else if (p.status === 'rejected') { 
        badge = '<span class="badge badge-danger">Rejeitado</span>'; 
        action = `<span class="muted">Veja o motivo em Notificações</span> | <a href="#/publicar?edit=${p.id}" class="link" style="color:var(--gold-500)">Editar</a>`; 
      } else { 
        badge = '<span class="badge badge-warning">Em Revisão</span>'; 
        action = `<span class="muted">Aguardando aprovação...</span>`; 
      } 
      return `<tr><td data-label="Projeto"><strong>${escapeHtml(p.title)}</strong></td><td data-label="Categoria">${escapeHtml(categoryName(p.categoryId))}</td><td data-label="Status">${badge}</td><td data-label="Ações">${action}</td></tr>`; 
    }).join("") || `<tr><td colspan="4" class="muted text-center">Você ainda não publicou nenhum projeto.</td></tr>`}</tbody></table></div></div>${!active && user.role !== "admin" ? `<div class="panel" style="border-color:var(--gold-400)"><div class="panel-head"><h3>Sua assinatura expirou</h3></div><p class="muted">Renove seu plano para voltar a publicar novos projetos.</p><a href="#/planos" class="btn btn-gold mt-2">Ver planos</a></div>` : ""}</div></div>`;
  }

  function viewProfile() {
    const user = currentUser();
    const av = avatarVisual(user);
    const subActive = isSubscriptionActive(user);
    const hasSub = !!(user.subscription && user.subscription.expiresAt);
    const subChip = `<span class="pf-chip ${subActive ? "ok" : "warn"}">${subActive ? "Ativa" : hasSub ? "Expirada" : "Sem assinatura"}</span>`;
    const subExtra = subActive ? `<span class="pf-note">até ${fmtDate(user.subscription.expiresAt)}</span>` : `<a class="pf-link" href="#/planos">${hasSub ? "Renovar" : "Ver planos"}</a>`;
    const avatarBtns = `<input type="file" id="avatarFileInput" accept="image/*" style="display:none"><button type="button" class="btn btn-ghost" id="avatarChangeBtn">${user.avatarUrl ? "Trocar foto" : "Adicionar foto"}</button>${user.avatarUrl ? `<button type="button" class="btn btn-danger" id="avatarRemoveBtn">Remover foto</button>` : ""}`;
    return `<div class="dash-shell"><nav class="dash-sidebar" aria-label="Menu do painel">${sideNav("/perfil")}</nav><div class="dash-main dash-v2 perfil-page"><div class="dash-head"><div><h1>Meu perfil</h1><p>Gerencie suas informações pessoais.</p></div></div>
      <section class="panel pf-id" aria-label="Resumo da conta">
        <div class="pf-top">
          <span class="avatar-circle pf-avatar" id="profileAvatarPreview" style="${av.style}">${av.text}</span>
          <div class="pf-who"><b>${escapeHtml(user.name)}</b><span>${escapeHtml(user.email)}</span></div>
          <div class="pf-actions">${avatarBtns}</div>
        </div>
        <div class="pf-stats">
          <div class="pf-stat"><small>Papel</small><b>${user.role === "admin" ? "Administrador" : "Usuário"}</b></div>
          <div class="pf-stat"><small>Assinatura</small><b>${subChip}${subExtra}</b></div>
          <div class="pf-stat"><small>Membro desde</small><b>${fmtDate(user.createdAt)}</b></div>
        </div>
      </section>
      <form id="profileForm" class="panel pf-form">
        <div class="pf-sec">
          <div class="pf-sec-head"><h2>Dados pessoais</h2><p>Seu nome e e-mail de contato.</p></div>
          <div class="pf-fields">
            <div class="field"><label for="pfName">Nome completo</label><input id="pfName" name="name" value="${escapeHtml(user.name)}" autocomplete="name" required></div>
            <div class="field"><label for="pfEmail">E-mail</label><input id="pfEmail" value="${escapeHtml(user.email)}" disabled><span class="pf-hint">O e-mail da conta não pode ser alterado aqui.</span></div>
          </div>
        </div>
        <div class="pf-sec">
          <div class="pf-sec-head"><h2>Documento</h2><p>CPF ou CNPJ da conta.</p></div>
          <div class="pf-fields">
            <div class="field"><label for="pfDoc">CPF ou CNPJ</label><input id="pfDoc" name="document" value="${escapeHtml(user.document || "")}" placeholder="Somente números" inputmode="numeric" autocomplete="off"></div>
          </div>
        </div>
        <div class="pf-sec">
          <div class="pf-sec-head"><h2>Sobre você</h2><p>Conte o que você cria. Aparece no seu perfil e nos seus projetos.</p></div>
          <div class="pf-fields">
            <div class="field"><label for="pfBio">Sobre você</label><textarea id="pfBio" name="bio" rows="4" placeholder="Fale um pouco sobre o que você cria.">${escapeHtml(user.bio || "")}</textarea></div>
          </div>
        </div>
        <div class="pf-bar"><button type="reset" class="btn pf-cancel">Descartar</button><button class="btn btn-primary" type="submit">Salvar alterações</button></div>
      </form></div></div>`;
  }

  function viewReferrals() {
    const user = currentUser(); const link = `${location.origin}${location.pathname.replace(/index\.html$/, "")}register.html?ref=${user.refCode}`;
    const myRefs = db.referrals.filter((r) => r.referrerId === user.id); const commissions = db.commissions.filter((c) => c.referrerId === user.id);
    const myWithdrawals = db.withdrawals.filter((w) => w.userId === user.id);
    const rate = Math.round(COMMISSION_RATE * 100);
    const balance = availableCommission(user.id);
    const missing = Math.max(0, Math.round((MIN_WITHDRAW - balance) * 100) / 100);
    const progress = Math.min(100, Math.round((balance / MIN_WITHDRAW) * 100));
    const ic = (d, s) => `<svg width="${s || 26}" height="${s || 26}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const emptyBox = (iconPath, title, text, withCopy) => `<div class="rf-empty"><div class="rf-empty-ic">${ic(iconPath)}</div><b>${title}</b><span>${text}</span>${withCopy ? `<button type="button" class="rf-lnk" data-ref-copy>Copiar meu link de indicação</button>` : ""}</div>`;
    const gainRows = commissions.map((c) => { const ref = userById(c.referredId); const label = { pending: ["badge-warning", "Pendente"], available: ["badge-success", "Disponível"], paid: ["badge-neutral", "Pago"] }[c.status]; return `<tr><td>${fmtDate(c.createdAt)}</td><td>${escapeHtml(ref ? ref.name : "—")}</td><td>${escapeHtml(PLANS[c.planId] ? PLANS[c.planId].name : "—")}</td><td>${fmtBRL(c.amount)}</td><td><span class="badge ${label[0]}">${label[1]}</span></td></tr>`; }).join("") || `<tr class="rf-empty-row"><td colspan="5">${emptyBox('<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M7 15h4"/>', "Nenhuma comissão registrada ainda.", "Quando alguém assinar pelo seu link, a comissão aparece aqui.", true)}</td></tr>`;
    const wdRows = myWithdrawals.map((w) => { const label = { pending: ["badge-warning", "Em análise"], approved: ["badge-success", "Aprovado"], rejected: ["badge-danger", "Recusado"] }[w.status]; return `<tr><td>${fmtDate(w.createdAt)}</td><td>${fmtBRL(w.amount)}</td><td>${escapeHtml(w.pixKey || "—")}</td><td><span class="badge ${label[0]}">${label[1]}</span></td></tr>`; }).join("") || `<tr class="rf-empty-row"><td colspan="4">${emptyBox('<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>', "Nenhum saque solicitado.", "Seus pedidos de saque vão aparecer aqui.", false)}</td></tr>`;
    return `<div class="dash-shell"><nav class="dash-sidebar" aria-label="Menu do painel">${sideNav("/indicacoes")}</nav><div class="dash-main dash-v2 ref-page">
      <div class="rf-top"><span class="rf-pill">${rate}% de comissão por assinatura</span><div class="dash-head"><div><h1>Programa de indicação</h1><p>Indique pessoas e ganhe ${rate}% de comissão em cada assinatura realizada.</p></div></div></div>
      <div class="rf-grid">
        <section class="rf-hero" aria-label="Solicitar saque"><div class="rf-c1" aria-hidden="true"></div><div class="rf-c2" aria-hidden="true"></div>
          <div class="rf-row"><span class="rf-lbl">Saldo disponível</span><span class="rf-live">Saque mínimo ${fmtBRL(MIN_WITHDRAW)}</span></div>
          <div><div class="rf-bal">${fmtBRL(balance)}</div><p class="rf-hint">${missing > 0 ? `Faltam ${fmtBRL(missing)} para poder sacar.` : "Você já pode solicitar um saque."}</p></div>
          <div class="rf-bar" role="img" aria-label="Saldo de ${fmtBRL(balance)} para o saque mínimo de ${fmtBRL(MIN_WITHDRAW)}"><span style="width:${progress}%"></span></div>
          <div class="rf-mini"><div><small>Indicações</small><b>${myRefs.length}</b></div><div><small>Pendentes</small><b>${fmtBRL(pendingCommission(user.id))}</b></div><div><small>Ganhos totais</small><b>${fmtBRL(totalEarnings(user.id))}</b></div></div>
          <form id="withdrawForm" class="rf-form"><div class="field"><label for="rfAmount">Valor do saque</label><input id="rfAmount" type="number" min="${MIN_WITHDRAW}" step="0.01" name="amount" placeholder="Ex.: 15,00" inputmode="decimal" required></div><div class="field"><label for="rfPix">Chave Pix</label><input id="rfPix" type="text" name="pixKey" placeholder="CPF, e-mail, telefone ou chave aleatória" value="${escapeHtml(lastPixKey(user.id))}" required></div><button class="btn btn-gold rf-go" type="submit">Solicitar saque ${ic('<path d="M5 12h14M13 6l6 6-6 6"/>', 18)}</button></form>
        </section>
        <div class="rf-col">
          <section class="panel rf-card"><h2>Seu link de indicação</h2><div class="rf-lk"><div class="rf-code">${ic('<path d="M10 14a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1M14 10a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1"/>', 18)}<code id="refLinkText">${link}</code></div><button type="button" class="rf-cp" id="copyRefLink">Copiar link</button></div></section>
          <section class="panel rf-card rf-steps"><div class="rf-hd"><h2>Como funciona</h2><span class="rf-big">${rate}%</span></div><ol><li><i>1</i><div><b>Compartilhe seu link</b><span>Quem se cadastra pelo seu link conta como indicação.</span></div></li><li><i>2</i><div><b>A pessoa assina um plano</b><span>A comissão é gerada em cada assinatura realizada.</span></div></li><li><i>3</i><div><b>Você recebe ${rate}% de comissão</b><span>Disponível para saque a partir de ${fmtBRL(MIN_WITHDRAW)}.</span></div></li></ol></section>
        </div>
      </div>
      <section class="panel rf-card rf-hist"><div class="rf-tabs" role="tablist" aria-label="Histórico"><button type="button" role="tab" class="rf-tab on" aria-selected="true" data-pane="rfPaneGanhos">Histórico de ganhos <em>${commissions.length}</em></button><button type="button" role="tab" class="rf-tab" aria-selected="false" data-pane="rfPaneSaques">Solicitações de saque <em>${myWithdrawals.length}</em></button></div>
        <div id="rfPaneGanhos" class="rf-pane" role="tabpanel"><div class="table-wrap"><table class="data-table"><thead><tr><th>Data</th><th>Indicado</th><th>Plano</th><th>Valor</th><th>Status</th></tr></thead><tbody>${gainRows}</tbody></table></div></div>
        <div id="rfPaneSaques" class="rf-pane" role="tabpanel" hidden><div class="table-wrap"><table class="data-table"><thead><tr><th>Data</th><th>Valor</th><th>Chave Pix</th><th>Status</th></tr></thead><tbody>${wdRows}</tbody></table></div></div>
      </section></div></div>`;
  }

  function viewPlatformReview() {
    const user = currentUser();
    const platformReviews = (db && db.platformReviews) ? db.platformReviews : [];
    const userReview = user ? platformReviews.find(r => r.userId === user.id) : null;
    const prCss = `<style>
.pr-card{display:flex;align-items:stretch;border-radius:28px;overflow:hidden;background:var(--surface);box-shadow:0 30px 60px -28px rgba(15,36,86,.4),0 2px 8px rgba(15,36,86,.06)}
.pr-score{width:380px;flex:none;box-sizing:border-box;position:relative;overflow:hidden;background:#1a49d6;padding:40px;display:flex;flex-direction:column;justify-content:center;gap:14px}
.pr-deco{position:absolute;left:0;top:0;width:100%;height:100%}
.pr-label{position:relative;font-family:var(--font-mono);font-size:12px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:#ffd257}
.pr-num{position:relative;display:flex;align-items:baseline;gap:6px;color:#fff;font-family:var(--font-display)}
.pr-num b{font-size:120px;font-weight:800;line-height:1}
.pr-num span{font-size:32px;font-weight:600;opacity:.8}
.pr-stars{position:relative;display:flex;gap:6px}
.pr-stars svg{width:32px;height:32px;flex:none}
.pr-body{flex:1;min-width:0;box-sizing:border-box;padding:44px 52px;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;text-align:left}
.pr-badge{width:60px;height:60px;border-radius:50%;background:#ffd257;display:flex;align-items:center;justify-content:center;flex:none}
.pr-title{margin:22px 0 12px;font-family:var(--font-display);font-weight:800;font-size:34px;letter-spacing:-.02em;line-height:1.15;color:var(--ink-900)}
.pr-chip{display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;background:var(--success-bg);color:#0a6b47;font-size:14px;font-weight:600}
.pr-text{margin:20px 0 0;max-width:420px;font-size:16px;line-height:1.6;color:var(--ink-600)}
.pr-actions{margin-top:28px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.pr-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:50px;padding:0 28px;box-sizing:border-box;border-radius:999px;font-weight:600;font-size:15px;text-decoration:none;transition:filter .15s,background .15s}
.pr-btn-main{background:#1a49d6;color:#fff;box-shadow:0 12px 24px -10px rgba(26,73,214,.6)}
.pr-btn-main:hover{filter:brightness(1.08)}
.pr-btn-ghost{border:1px solid var(--border);background:var(--surface);color:var(--blue-700)}
.pr-btn-ghost:hover{background:var(--blue-50)}
[data-theme="dark"] .pr-chip{color:#5fe0b0}
@media (max-width:720px){
  .pr-card{flex-direction:column;border-radius:24px}
  .pr-score{width:auto;padding:22px;min-height:128px;display:grid;grid-template-columns:auto 1fr;grid-template-areas:"num label" "num stars";align-items:center;column-gap:12px;row-gap:8px}
  .pr-num{grid-area:num;gap:4px}.pr-num b{font-size:76px}.pr-num span{font-size:22px}
  .pr-label{grid-area:label;justify-self:end;font-size:11px}
  .pr-stars{grid-area:stars;justify-self:end;gap:3px}.pr-stars svg{width:24px;height:24px}
  .pr-body{padding:26px 22px 24px}
  .pr-badge{width:52px;height:52px}
  .pr-title{font-size:25px;margin:18px 0 10px}
  .pr-chip{font-size:13.5px}
  .pr-text{font-size:15px;margin-top:16px;max-width:none}
  .pr-actions{margin-top:22px;width:100%;flex-direction:column;align-items:stretch;gap:10px}
  .pr-btn{height:52px;font-size:15.5px;width:100%}
}

.pf-score{gap:12px}
.pf-q1{position:relative;margin:0;color:#fff;font-size:17px;font-weight:600;line-height:1.4;max-width:300px}
.pf-pick{gap:8px}
.pf-pick span{display:block;line-height:0;cursor:pointer;border-radius:10px;padding:2px;transition:transform .12s}
.pf-pick span:hover{transform:scale(1.12)}
.pf-pick span:focus-visible{outline:2px solid #ffd257;outline-offset:2px}
.pf-pick svg{width:38px;height:38px;display:block}
.pf-ratingtext{position:relative;color:#fff;font-weight:600;font-size:15px;opacity:.92}
.pf-body{align-items:stretch;justify-content:flex-start;gap:26px;padding:40px 48px}
.pf-field{display:flex;flex-direction:column;gap:10px;margin:0}
.pf-q{font-size:15.5px;font-weight:600;color:var(--ink-900);line-height:1.4}
.pf-select,.pf-area{width:100%;box-sizing:border-box;padding:14px 16px;border-radius:14px;border:1px solid var(--border);background:var(--surface-alt);color:var(--ink-900);font-family:inherit;font-size:15px;transition:border-color .15s,box-shadow .15s}
.pf-area{resize:vertical;min-height:110px;line-height:1.5}
.pf-select:focus,.pf-area:focus{outline:none;border-color:#1a49d6;box-shadow:0 0 0 3px rgba(26,73,214,.18)}
.pf-opts{display:flex;flex-wrap:wrap;gap:10px}
.pf-opt{position:relative;display:inline-flex}
.pf-opt input{position:absolute;opacity:0;width:1px;height:1px;margin:0}
.pf-opt span{display:inline-flex;align-items:center;justify-content:center;min-width:96px;height:46px;padding:0 22px;box-sizing:border-box;border-radius:999px;border:1px solid var(--border);background:var(--surface);color:var(--ink-700);font-weight:600;font-size:15px;cursor:pointer;transition:background .15s,color .15s,border-color .15s}
.pf-opt:hover span{background:var(--blue-50)}
.pf-opt input:checked+span{background:#1a49d6;border-color:#1a49d6;color:#fff}
.pf-opt input:focus-visible+span{outline:2px solid #1a49d6;outline-offset:2px}
.pf-submit{width:100%;height:54px;font-size:16px;border:none;cursor:pointer;font-family:inherit}
.pf-submit:disabled{opacity:.6;cursor:not-allowed;filter:none}
.pf-card .field-error{margin:0}
[data-theme="dark"] .pf-card .field-error{color:#ff9b8f}
@media (max-width:720px){
  .pr-score.pf-score{display:flex;flex-direction:column;align-items:stretch;padding:22px;gap:10px}
  .pf-score .pr-num b{font-size:64px}
  .pf-pick{gap:6px}.pf-pick svg{width:40px;height:40px}
  .pf-body{padding:24px 22px;gap:22px}
  .pf-opt{flex:1 1 0}.pf-opt span{width:100%;min-width:0;padding:0 12px}
}
</style>`;
    let contentHtml = "";

    if (!user) {
      contentHtml = `<div class="panel text-center"><p class="muted">Você precisa entrar na sua conta para avaliar a plataforma.</p><a href="login.html?redirect=avaliar" class="btn btn-gold btn-sm mt-2">Entrar na conta</a></div>`;
    } else if (userReview) {
      const prNota = Math.max(0, Math.min(5, Math.round(Number(userReview.overallRating) || 0)));
      const prStar = (on) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="${on ? "#ffd257" : "none"}" stroke="${on ? "#ffd257" : "rgba(255,255,255,.55)"}" stroke-width="1.4" stroke-linejoin="round"><path d="M12 2.8l2.85 5.9 6.45.9-4.7 4.5 1.15 6.4L12 17.4l-5.75 3.1 1.15-6.4L2.7 9.6l6.45-.9z"/></svg>`;
      const prStars = [1, 2, 3, 4, 5].map((n) => prStar(n <= prNota)).join("");
      contentHtml = `${prCss}
<div class="pr-card">
  <div class="pr-score">
    <svg class="pr-deco" viewBox="0 0 380 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><circle cx="330" cy="50" r="90" fill="#2f5bff"/><circle cx="30" cy="390" r="70" fill="#123188"/><rect x="285" y="320" width="26" height="26" rx="5" fill="#ffd257" transform="rotate(18 298 333)"/><rect x="46" y="60" width="16" height="16" rx="3" fill="#ffd257" transform="rotate(-14 54 68)"/></svg>
    <span class="pr-label">Sua nota</span>
    <div class="pr-num"><b>${prNota}</b><span>/ 5</span></div>
    <div class="pr-stars" role="img" aria-label="Nota ${prNota} de 5">${prStars}</div>
  </div>
  <div class="pr-body">
    <span class="pr-badge"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#081736" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
    <h3 class="pr-title">Avaliação recebida!</h3>
    <span class="pr-chip"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>Você já avaliou a plataforma</span>
    <p class="pr-text">Obrigado por ajudar a construir um Compartilhar Projetos melhor!</p>
    <div class="pr-actions">
      <a href="#/" class="pr-btn pr-btn-main">Voltar ao início<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
      <a href="#/explorar" class="pr-btn pr-btn-ghost">Explorar projetos</a>
    </div>
  </div>
</div>`;
    } else {
      contentHtml = `${prCss}
<form id="platformReviewForm" class="pr-card pf-card">
  <div class="pr-score pf-score">
    <svg class="pr-deco" viewBox="0 0 380 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><circle cx="330" cy="50" r="90" fill="#2f5bff"/><circle cx="30" cy="390" r="70" fill="#123188"/><rect x="285" y="320" width="26" height="26" rx="5" fill="#ffd257" transform="rotate(18 298 333)"/><rect x="46" y="60" width="16" height="16" rx="3" fill="#ffd257" transform="rotate(-14 54 68)"/></svg>
    <span class="pr-label">Sua nota</span>
    <p class="pf-q1">1. Como você avalia sua experiência geral?</p>
    <div class="pr-num"><b id="platformRatingNum">0</b><span>/ 5</span></div>
    <div id="platformRatingStars" class="pr-stars pf-pick" role="group" aria-label="Escolha de 1 a 5 estrelas">${[1, 2, 3, 4, 5].map((n) => `<span data-val="${n}" role="button" tabindex="0" aria-label="${n} ${n === 1 ? "estrela" : "estrelas"}">${getPfStarSvg(false)}</span>`).join("")}</div>
    <input type="hidden" name="overallRating" id="overallRatingVal" value="0" required>
    <span class="pf-ratingtext" id="platformRatingText" aria-live="polite">Toque nas estrelas</span>
  </div>
  <div class="pr-body pf-body">
    <div class="pf-field"><label class="pf-q" for="pfUsability">2. Quão fácil é publicar e explorar projetos?</label>
      <select class="pf-select" id="pfUsability" name="usabilityScore" required><option value="">Selecione...</option><option value="very_easy">Muito fácil</option><option value="easy">Fácil</option><option value="neutral">Razoável</option><option value="hard">Difícil</option><option value="very_hard">Muito difícil</option></select></div>
    <div class="pf-field"><div class="pf-q" id="pfRecLabel">3. Você recomendaria a plataforma para outros desenvolvedores e designers?</div>
      <div class="pf-opts" role="radiogroup" aria-labelledby="pfRecLabel"><label class="pf-opt"><input type="radio" name="wouldRecommend" value="yes" required><span>Sim</span></label><label class="pf-opt"><input type="radio" name="wouldRecommend" value="maybe"><span>Talvez</span></label><label class="pf-opt"><input type="radio" name="wouldRecommend" value="no"><span>Não</span></label></div></div>
    <div class="pf-field"><label class="pf-q" for="pfText">4. O que podemos melhorar?</label>
      <textarea class="pf-area" id="pfText" name="feedbackText" rows="4" placeholder="Deixe sugestões de novas funcionalidades, críticas ou elogios..."></textarea></div>
    <div class="field-error" id="platformReviewError" style="display: none;"></div>
    <button type="submit" class="pr-btn pr-btn-main pf-submit">Enviar Avaliação</button>
  </div>
</form>`;
    }

    return `<section class="section" style="padding-top: 52px; max-width: ${user ? "1040px" : "680px"}; margin: 0 auto;"><div class="container"><span class="tag-label">Feedback</span><h2 style="margin-bottom: 6px;">Avalie a Plataforma</h2><p class="muted" style="margin-bottom: 32px;">Sua opinião ajuda a melhorar o Compartilhar Projetos para toda a comunidade de criadores.</p>${contentHtml}</div></section>`;
  }

  // =========================================================
  // EVENTOS DAS PÁGINAS
  // =========================================================
  function bindPageEvents(path) {
    qsa("[data-mark-read]").forEach((btn) => { btn.addEventListener("click", () => { const id = btn.getAttribute("data-mark-read"); btn.disabled = true; markNotificationRead(id).catch((err) => { toast(err.message || "Não foi possível marcar como lida.", "error"); btn.disabled = false; }); }); });
    const markAllBtn = qs("#markAllReadBtn"); if (markAllBtn) { markAllBtn.addEventListener("click", () => { markAllBtn.disabled = true; const unreadNotifs = myNotifications(currentUser().id).filter(n => !n.read); Promise.all(unreadNotifs.map(n => markNotificationRead(n.id))).then(() => { toast("Todas as notificações marcadas como lidas!", "success"); }).catch(err => { toast("Erro ao marcar notificações.", "error"); markAllBtn.disabled = false; }); }); }
    const showAllBtn = qs("#showAllNotifsBtn"); if (showAllBtn) { showAllBtn.addEventListener("click", () => { qs("#allNotifsContainer").style.display = "block"; showAllBtn.style.display = "none"; }); }

    const search = qs("#searchInput"); const catFilter = qs("#catFilter");
    if (search) search.addEventListener("input", debounce(() => updateExploreQuery(), 350));
    if (catFilter) catFilter.addEventListener("change", () => updateExploreQuery());

    qsa("[data-plan]").forEach((btn) => { btn.addEventListener("click", async () => { if (!currentUser()) { location.href = "login.html?redirect=planos"; return; } const planId = btn.getAttribute("data-plan"); const originalText = btn.textContent; try { btn.disabled = true; let doc = currentUser().document; if (!doc) { doc = await showDocumentModal(); } btn.textContent = "Gerando Pix..."; const result = await startPixPayment(planId, doc); showPixModal(result); } catch (err) { if (err.message !== "cancelado") toast(err.message, "error"); } finally { btn.disabled = false; btn.textContent = originalText; } }); });

    const publishForm = qs("#publishForm");
    if (publishForm) {
      const imageInput = qs("#imageInput");
      const editingProjectIdForImages = qs('input[name="editingProjectId"]', publishForm)?.value;
      const editingProject = editingProjectIdForImages ? db.projects.find((p) => p.id === editingProjectIdForImages) : null;
      // Ao editar, começa com as fotos que o projeto já tem (a pessoa pode
      // remover alguma clicando no × ou só adicionar fotos novas — não
      // precisa mais reenviar tudo do zero).
      pendingImages = editingProject && Array.isArray(editingProject.images) ? editingProject.images.slice(0, 4) : [];
      renderUploadPreview();
      if (imageInput) { imageInput.addEventListener("change", async () => { const slots = Math.max(0, 4 - pendingImages.length); const files = Array.from(imageInput.files).slice(0, slots); for (const f of files) { const durl = await fileToCompressedDataURL(f, 1280, 0.75); pendingImages.push(durl); } imageInput.value = ""; renderUploadPreview(); }); }
      publishForm.addEventListener("submit", (e) => {
        e.preventDefault(); const fd = new FormData(publishForm); qs("#publishError").style.display = "none";
        const editingProjectId = fd.get("editingProjectId");
        const submitBtn = publishForm.querySelector('button[type="submit"]'); submitBtn.disabled = true;
        // Fotos que já são uma URL http(s) de verdade (vieram do projeto
        // existente) não precisam subir de novo — só as novas (data: URL,
        // recém-escolhidas no input) passam pelo upload pro R2.
        const alreadyUploaded = pendingImages.filter((img) => /^https?:\/\//.test(img));
        const needsUpload = pendingImages.filter((img) => !/^https?:\/\//.test(img));
        Promise.resolve()
          .then(() => uploadProjectImages(needsUpload))
          .then((uploadedUrls) => {
            const imageUrls = [...alreadyUploaded, ...uploadedUrls];
            const payload = { title: fd.get("title"), description: fd.get("description"), categoryId: fd.get("categoryId"), link: fd.get("link"), ownerName: fd.get("ownerName"), contact: fd.get("contact"), images: imageUrls };
            return editingProjectId ? resendProject(editingProjectId, payload) : publishProject(payload);
          })
          .then((project) => { toast(editingProjectId ? "Projeto reenviado com sucesso!" : "Projeto enviado com sucesso!", "success"); navigate("/painel"); })
          .catch((err) => { qs("#publishError").textContent = err.message; qs("#publishError").style.display = "block"; })
          .finally(() => { submitBtn.disabled = false; });
      });
    }

    const postSubmit = qs("#postSubmit"); if (postSubmit) { postSubmit.addEventListener("click", () => { const input = qs("#postInput"); Promise.resolve().then(() => createPost(input.value)).then(() => { navigate("/comunidade"); }).catch((err) => toast(friendlyError(err, "Sem links na comunidade."), "error")); }); }
    qsa(".pin-toggle").forEach((btn) => { btn.addEventListener("click", (e) => { e.preventDefault(); const postId = btn.getAttribute("data-post"); btn.disabled = true; Promise.resolve().then(() => togglePinPost(postId)).then(() => render({ navigation: false })).catch((err) => { toast(err.message || "Falha ao fixar publicação.", "error"); }).finally(() => { btn.disabled = false; }); }); });
    qsa(".like-toggle").forEach((btn) => { btn.addEventListener("click", () => { const postId = btn.getAttribute("data-post"); btn.disabled = true; Promise.resolve().then(() => handleToggleLike(postId)).then(() => render({ navigation: false })).catch((err) => { toast(err.message || "Falha ao curtir.", "error"); }).finally(() => { btn.disabled = false; }); }); });
    qsa(".comment-toggle").forEach((btn) => { btn.addEventListener("click", () => { const sec = qs(`[data-post-comments="${btn.getAttribute("data-post")}"]`); sec.style.display = sec.style.display === "none" ? "block" : "none"; }); });
    qsa(".reply-toggle").forEach((btn) => { btn.addEventListener("click", () => { const form = qs(`.comment-reply-form[data-post="${btn.getAttribute("data-post")}"][data-comment="${btn.getAttribute("data-comment")}"]`); form.style.display = form.style.display === "none" ? "flex" : "none"; }); });
    qsa(".comment-new-form").forEach((form) => { form.addEventListener("submit", (e) => { e.preventDefault(); const input = form.querySelector("input"); Promise.resolve().then(() => createComment(form.getAttribute("data-post"), input.value)).then(() => render({ navigation: false })).catch((err) => toast(friendlyError(err, "Sem links."), "error")); }); });
    qsa(".comment-reply-form:not(.comment-new-form)").forEach((form) => { form.addEventListener("submit", (e) => { e.preventDefault(); const input = form.querySelector("input"); Promise.resolve().then(() => createReply(form.getAttribute("data-post"), form.getAttribute("data-comment"), input.value)).then(() => render({ navigation: false })).catch((err) => toast(friendlyError(err, "Sem links."), "error")); }); });

    const avatarChangeBtn = qs("#avatarChangeBtn"); const avatarFileInput = qs("#avatarFileInput"); const avatarRemoveBtn = qs("#avatarRemoveBtn");
    if (avatarChangeBtn && avatarFileInput) {
      avatarChangeBtn.addEventListener("click", () => avatarFileInput.click());
      avatarFileInput.addEventListener("change", async () => {
        const file = avatarFileInput.files[0]; avatarFileInput.value = ""; if (!file) return;
        const user = currentUser();
        try {
          // Deixa a pessoa escolher o enquadramento (arrastar + zoom) antes
          // de salvar — sem isso, a foto era cortada automaticamente pelo
          // centro, o que quase nunca ficava bom.
          const durl = await openAvatarCropper(file);
          if (!durl) return; // cancelou o recorte
          avatarChangeBtn.disabled = true;
          await updateUserProfile(user.id, { avatarUrl: durl });
          toast("Foto de perfil atualizada!", "success");
          render({ navigation: false });
        } catch (err) { toast(err.message || "Falha ao enviar a foto.", "error"); }
        finally { avatarChangeBtn.disabled = false; }
      });
    }
    if (avatarRemoveBtn) {
      avatarRemoveBtn.addEventListener("click", () => {
        const user = currentUser(); avatarRemoveBtn.disabled = true;
        Promise.resolve().then(() => updateUserProfile(user.id, { avatarUrl: "" })).then(() => { toast("Foto removida.", "success"); render({ navigation: false }); }).catch((err) => toast(err.message || "Falha ao remover a foto.", "error")).finally(() => { avatarRemoveBtn.disabled = false; });
      });
    }

    const profileForm = qs("#profileForm");
    if (profileForm) { profileForm.addEventListener("submit", (e) => { e.preventDefault(); const fd = new FormData(profileForm); const user = currentUser(); const rawDoc = fd.get("document"); const digits = onlyDigits(rawDoc); if (digits && !isValidDocument(digits)) { toast("CPF/CNPJ inválido.", "error"); return; } updateUserProfile(user.id, { name: fd.get("name").trim() || user.name, bio: sanitizeText(fd.get("bio") || ""), document: digits || user.document || "", }).then(() => toast("Perfil atualizado!", "success")).catch((err) => toast(err.message, "error")); }); }

    const copyBtn = qs("#copyRefLink");
    if (copyBtn) {
        copyBtn.addEventListener("click", () => copiarTexto(qs("#refLinkText").textContent, "Link copiado!"));
    }
    qsa("[data-share-title]").forEach((b) => { b.addEventListener("click", () => compartilharConteudo(b.getAttribute("data-share-title"), "Olha esse projeto na plataforma:", location.href)); });
    const withdrawForm = qs("#withdrawForm"); if (withdrawForm) { withdrawForm.addEventListener("submit", (e) => { e.preventDefault(); const fd = new FormData(withdrawForm); Promise.resolve().then(() => requestWithdrawal(parseFloat(fd.get("amount")), fd.get("pixKey"))).then(() => { toast("Saque enviado!", "success"); render({ navigation: false }); }).catch((err) => toast(err.message, "error")); }); }
    qsa(".rf-tab").forEach((btn) => { btn.addEventListener("click", () => { qsa(".rf-tab").forEach((b) => { const on = b === btn; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); }); qsa(".rf-pane").forEach((p) => { p.hidden = p.id !== btn.getAttribute("data-pane"); }); }); });
    qsa("[data-ref-copy]").forEach((b) => { b.addEventListener("click", () => { const c = qs("#copyRefLink"); if (c) c.click(); }); });

    const projectReviewForm = qs("#projectReviewForm");
    if (projectReviewForm) {
      const stars = qsa("#starRatingInput span");
      const ratingInput = qs("#projectRatingVal");

      stars.forEach(star => {
        star.addEventListener("click", () => {
          const val = parseInt(star.getAttribute("data-val"));
          ratingInput.value = val;
          stars.forEach(s => { const isFull = parseInt(s.getAttribute("data-val")) <= val; s.innerHTML = getStarSvg(32, isFull); });
        });
      });

      projectReviewForm.addEventListener("submit", (e) => {
        e.preventDefault(); const rating = parseInt(ratingInput.value);
        if (rating === 0) { toast("Por favor, dê uma nota em estrelas.", "error"); return; }
        const commentInput = projectReviewForm.querySelector("textarea[name='comment']").value.trim();
        const projectId = projectReviewForm.getAttribute("data-project"); const user = currentUser();
        if (!user) return; const targetProject = db.projects.find(p => p.id === projectId); if (!targetProject) return;

        const newReview = { userId: user.id, userName: user.name, rating: rating, comment: sanitizeText(commentInput), createdAt: nowISO() };

        const btn = projectReviewForm.querySelector("button[type='submit']");
        btn.disabled = true; btn.textContent = "Enviando...";

        addProjectReview(projectId, newReview).then(() => { toast("Avaliação enviada com sucesso!", "success"); render({ navigation: false }); }).catch(err => { toast(err.message || "Erro ao enviar avaliação.", "error"); btn.disabled = false; btn.textContent = "Enviar Avaliação"; });
      });
    }

    const platformReviewForm = qs("#platformReviewForm");
    if (platformReviewForm) {
      const platformStars = qsa("#platformRatingStars span");
      const platformRatingInput = qs("#overallRatingVal");

      const platformRatingNum = qs("#platformRatingNum");
      const platformRatingText = qs("#platformRatingText");
      const ratingWords = ["Toque nas estrelas", "Ruim", "Regular", "Bom", "Muito bom", "Excelente"];
      platformStars.forEach(star => {
        star.addEventListener("click", () => {
          const val = parseInt(star.getAttribute("data-val"));
          platformRatingInput.value = val;
          if (platformRatingNum) platformRatingNum.textContent = val;
          if (platformRatingText) platformRatingText.textContent = ratingWords[val] || "";
          platformStars.forEach(s => { const isFull = parseInt(s.getAttribute("data-val")) <= val; s.innerHTML = getPfStarSvg(isFull); });
        });
        star.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); star.click(); } });
      });

      platformReviewForm.addEventListener("submit", async (e) => {
        e.preventDefault(); const errorEl = qs("#platformReviewError"); errorEl.style.display = "none";
        const fd = new FormData(platformReviewForm); const overallRating = parseInt(fd.get("overallRating"));
        
        if (overallRating === 0) { errorEl.textContent = "Por favor, dê uma nota na primeira pergunta."; errorEl.style.display = "block"; return; }
        const user = currentUser(); if (!user) return;
        const submitBtn = platformReviewForm.querySelector("button[type='submit']"); submitBtn.disabled = true; submitBtn.textContent = "Enviando...";
        const newPlatformReview = { id: uid("prev"), userId: user.id, userName: user.name, overallRating: overallRating, usabilityScore: fd.get("usabilityScore"), wouldRecommend: fd.get("wouldRecommend"), feedbackText: sanitizeText(fd.get("feedbackText")), createdAt: nowISO() };
        try { await addPlatformReview(newPlatformReview); toast("Feedback enviado! Obrigado por ajudar.", "success"); navigate("/"); } catch (err) { errorEl.textContent = err.message || "Ocorreu um erro."; errorEl.style.display = "block"; submitBtn.disabled = false; submitBtn.textContent = "Enviar Avaliação"; }
      });
    }
  }

  function renderUploadPreview() { const box = qs("#uploadPreview"); if (!box) return; box.innerHTML = pendingImages.map((src, i) => `<div class="rm"><img src="${src}"><button type="button" data-i="${i}">×</button></div>`).join(""); qsa("#uploadPreview button").forEach((b) => b.addEventListener("click", () => { pendingImages.splice(parseInt(b.getAttribute("data-i")), 1); renderUploadPreview(); })); }
  function updateExploreQuery() { const q = qs("#searchInput") ? qs("#searchInput").value : ""; const cat = qs("#catFilter") ? qs("#catFilter").value : ""; const aba = currentRoute().params.aba || ""; let hash = "/explorar?"; const parts = []; if (q) parts.push("q=" + encodeURIComponent(q)); if (cat) parts.push("cat=" + encodeURIComponent(cat)); if (aba) parts.push("aba=" + encodeURIComponent(aba)); location.hash = hash + parts.join("&"); }

  // =========================================================
  // INICIALIZAÇÃO
  // =========================================================
  onAuthStateChanged(auth, async (user) => { 
      firebaseUser = user; authReady = true; dbReady = false; 
      if (user) {
          const savedToken = localStorage.getItem("fcm_token_temp");
          if (savedToken && (!db || !db.myProfile || db.myProfile.fcmToken !== savedToken)) { try { await updateUserProfile(user.uid, { fcmToken: savedToken }); } catch(e){} }
      } else if (sessionStorage.getItem("sessionExpiredNotice")) {
          // firebase-config.js detectou 7 dias de inatividade e já deslogou;
          // este é o momento certo de avisar, já que o estado "deslogado"
          // acabou de ser confirmado pelo próprio Firebase (sem corrida com
          // o carregamento da página).
          sessionStorage.removeItem("sessionExpiredNotice");
          toast("Sua sessão expirou por inatividade. Faça login novamente.", "error");
      }
      render({ navigation: true }); 
  });

  onDBChange((newDb) => { db = newDb; dbReady = true; render({ navigation: false }); });
  window.addEventListener("hashchange", () => render({ navigation: true }));
  document.addEventListener("DOMContentLoaded", () => {
    bindGlobalUI(); render({ navigation: true });
    if (typeof Android !== "undefined" && Android.siteTotalmenteCarregado) Android.siteTotalmenteCarregado();
  });

  window.tentarAcessarPainel = function(event) { event.preventDefault(); if (typeof Android !== "undefined") { Android.solicitarBiometria(); } else { navigate("/painel"); } };
  window.biometriaAprovada = function() { navigate("/painel"); };
  window.alertaSemInternet = function() { toast("Conexão perdida. O aplicativo recarregará quando a rede voltar.", "error"); };
  window.salvarTokenPush = async function(token) { localStorage.setItem("fcm_token_temp", token); setTimeout(async () => { const user = currentUser(); if (user && user.fcmToken !== token) { try { await updateUserProfile(user.id, { fcmToken: token }); } catch (err) {} } }, 3000); };
})();
