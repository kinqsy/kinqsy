/* Kinqsy shared singleton: one Supabase client, ?u=, menu, auth, chip */
(function (global) {
  var SUPABASE_URL = "https://rgkfegdtxaojceknnzlr.supabase.co";
  var SUPABASE_KEY = "sb_publishable_uK7zrVyq8AlHpoj13pGQ6g_q3L47Akw";
  var OWNER_SLUG = "kinqsy";
  var OWNER_ID = "4923abc5-5c86-48c2-904b-a267c2e21703";

  function getClient() {
    if (global.__kinqsy_sb) return global.__kinqsy_sb;
    if (!global.supabase || !global.supabase.createClient) {
      console.error("supabase-js not loaded before kinqsy-core.js");
      return null;
    }
    global.__kinqsy_sb = global.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: true, storageKey: "kinqsy-auth" }
    });
    return global.__kinqsy_sb;
  }

  var authCallback = new URLSearchParams((location.hash || "").replace(/^#/, ""));
  var authCallbackCode = new URLSearchParams(location.search).has("code");
  var recoveryFlow = authCallback.get("type") === "recovery";
  var sb = getClient();

  function getU() {
    var u = new URLSearchParams(location.search).get("u");
    if ((!u || !u.trim()) && /\/(?:index\.html)?$/.test(location.pathname)) return "me";
    return (u && u.trim()) ? u.trim() : OWNER_SLUG;
  }

  function menuUrl(page) {
    return page + "?u=" + encodeURIComponent(getU());
  }

  function navigateWithinSite(page) {
    if (global.top === global) location.replace(page);
    else global.top.postMessage({ type: "kq-nav", path: page }, location.origin);
  }

  function inviteFromUrl() {
    var params = new URLSearchParams(location.search);
    return /\/about\.html$/.test(location.pathname) && params.get("u") === "me"
      ? normalizeFriendCode(params.get("invite")) : "";
  }

  function friendInvitePath(code) {
    return "about.html?u=me&invite=" + encodeURIComponent(code);
  }

  function goToFriendInvite(code) {
    if (!code) return false;
    navigateWithinSite(friendInvitePath(code));
    return true;
  }

  function fixMenu() {
    var map = {
      "nav-home": "index.html",
      "nav-notes": "notes.html",
      "nav-dreams": "dreams.html",
      "nav-quotes": "quotes.html",
      "nav-about": "about.html"
    };
    Object.keys(map).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.href = menuUrl(map[id]);
    });
    ensureMeNav();
  }

  function ensureMeNav() {
    var star = document.getElementById("admin-star");
    var me = document.getElementById("nav-me");
    var menu = star && star.closest(".top-menu");
    var account = menu && menu.querySelector(".top-menu-account");
    if (menu && !account) {
      var links = document.createElement("div");
      links.className = "top-menu-links";
      menu.querySelectorAll("a[id^='nav-']:not(#nav-me)").forEach(function (link) {
        links.appendChild(link);
      });
      account = document.createElement("div");
      account.className = "top-menu-account";
      account.appendChild(star);
      menu.append(links, account);
      menu.classList.add("top-menu-grouped");
    }
    if (!document.getElementById("kinqsy-navme-style")) {
      var st = document.createElement("style");
      st.id = "kinqsy-navme-style";
      st.textContent = [
        ".top-menu{position:fixed!important;top:0;left:0;right:0;width:100%;z-index:1000}",
        ".top-menu .star{position:absolute;right:12px;top:50%;transform:translateY(-50%);margin-left:0}",
        "#nav-me{position:absolute;right:36px;top:50%;transform:translateY(-50%);margin:0;font-size:13px;font-weight:bold;opacity:.88;text-decoration:none;color:inherit;padding:0 8px;white-space:nowrap}"
      ].join("");
      document.head.appendChild(st);
    }
    if (star && star.parentNode) {
      if (!me) {
        me = document.createElement("a");
        me.id = "nav-me";
        me.className = "nav-me";
      }
      if (me.parentNode !== star.parentNode) star.parentNode.prepend(me);
    }
    refreshMeNav();
  }

  async function refreshMeNav() {
    var me = document.getElementById("nav-me");
    if (!me) return;
    var uid = await currentUserId();
    if (!uid) {
      me.style.display = "none";
      me.removeAttribute("href");
      me.textContent = "";
      return;
    }
    var prof = await currentProfile();
    var name = prof && prof.display_name;
    me.style.display = "inline";
    me.textContent = name ? "я @" + name : "мой профиль";
    me.href = "about.html?u=me";
    me.title = "моя страница";
  }

  async function currentUserId() {
    sb = getClient();
    if (!sb) return null;
    var res = await sb.auth.getSession();
    var session = res.data && res.data.session;
    return session ? session.user.id : null;
  }

  async function currentProfile() {
    var uid = await currentUserId();
    if (!uid) return null;
    var { data } = await sb.from("profiles").select("id, display_name, friend_code").eq("id", uid).maybeSingle();
    return data || { id: uid };
  }

  async function resolveViewedProfile(slug, columns) {
    var client = getClient();
    if (slug.toLowerCase() === "me") {
      var { data, error } = await client.auth.getSession();
      var user = data && data.session && data.session.user;
      if (!user || error) return { data: null, error: error };
      var own = await client.from("profiles").select(columns).eq("id", user.id).maybeSingle();
      if (own.data || own.error) return own;

      var requested = String((user.user_metadata || {}).display_name || "").trim();
      var fallback = "user-" + user.id.replace(/-/g, "").slice(0, 20);
      var names = /^[a-z0-9._-]{2,32}$/i.test(requested) && !/^(me|kinqsy)$/i.test(requested)
        ? [requested, fallback] : [fallback];
      for (var name of names) {
        var saved = await client.from("profiles").upsert({
          id: user.id,
          user_id: name,
          display_name: name,
          rating: 0,
          updated_at: new Date().toISOString(),
          friend_code: makeFriendCode().slice(0, 16)
        }, { onConflict: "id", ignoreDuplicates: true });
        if (!saved.error) return client.from("profiles").select(columns).eq("id", user.id).maybeSingle();
        if (saved.error.code !== "23505" || name === names[names.length - 1]) return saved;
      }
    }

    var profile = await client.from("profiles").select(columns).ilike("display_name", slug).maybeSingle();
    if (!profile.data && slug.toLowerCase() === OWNER_SLUG) {
      return client.from("profiles").select(columns).eq("id", OWNER_ID).maybeSingle();
    }
    return profile;
  }

  function ensureChip() {
    var chip = document.getElementById("auth-chip");
    if (chip) return chip;
    chip = document.createElement("div");
    chip.id = "auth-chip";
    chip.className = "auth-chip";
    chip.innerHTML = '<span id="auth-chip-text"></span><button type="button" id="auth-logout">выйти</button>';
    document.body.appendChild(chip);
    if (!document.getElementById("kinqsy-chip-style")) {
      var st = document.createElement("style");
      st.id = "kinqsy-chip-style";
      st.textContent = ".auth-chip{position:fixed;top:50px;right:12px;z-index:1001;max-width:min(92vw,340px);padding:8px 12px;border-radius:14px;background:rgba(255,255,255,.22);border:1px solid rgba(255,255,255,.35);backdrop-filter:blur(12px);font-size:12px;font-family:Arial,sans-serif;color:#2a1822;display:none;align-items:center;gap:8px;flex-wrap:wrap}.auth-chip.show{display:flex}.auth-chip button{border:0;background:rgba(240,201,214,.9);border-radius:999px;padding:6px 10px;font-size:11px;font-weight:bold;color:#3a2030;min-height:36px}";
      document.head.appendChild(st);
    }
    return chip;
  }

  async function refreshChip() {
    var chip = ensureChip();
    var text = document.getElementById("auth-chip-text");
    var uid = await currentUserId();
    if (!uid) {
      chip.classList.remove("show");
      return;
    }
    var prof = await currentProfile();
    var name = (prof && prof.display_name) ? prof.display_name : "user";
    var code = (prof && prof.friend_code) ? (" · " + prof.friend_code) : "";
    if (text) text.textContent = "вы: @" + name + code;
    chip.classList.remove("show");
    var btn = document.getElementById("auth-logout");
    if (btn && !btn._wired) {
      btn._wired = true;
      btn.onclick = async function () {
        var result = await getClient().auth.signOut({ scope: "local" });
        if (result.error) { alert("Не удалось выйти. Повтори попытку."); return; }
        await refreshChip();
      };
    }
  }

  function ensureAuthStyles() {
    if (document.getElementById("kinqsy-auth-style")) return;
    var st = document.createElement("style");
    st.id = "kinqsy-auth-style";
    st.textContent = [
      ".auth-overlay{display:none;position:fixed;inset:0;z-index:100001;background:rgba(20,10,16,.45);align-items:center;justify-content:center;padding:16px}",
      ".auth-overlay.open{display:flex}",
      "html.kq-profile-unavailable body > :not(#auth-overlay){visibility:hidden}",
      "html.kq-profile-unavailable #auth-close{display:none}",
      ".auth-modal{width:min(94vw,420px);max-height:90vh;overflow-y:auto;padding:22px;border-radius:20px;border:1px solid rgba(255,255,255,.4);background:rgba(255,255,255,.22);backdrop-filter:blur(16px);color:#2a1822;text-align:left}",
      ".auth-modal h2{margin:0 0 12px;font-weight:normal}",
      ".auth-modal label{display:block;font-size:12px;font-weight:bold;margin:10px 0 4px;font-family:Arial,sans-serif}",
      ".auth-modal input{width:100%;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.5);background:rgba(255,255,255,.35);font-family:Georgia,serif;font-size:16px;min-height:44px;box-sizing:border-box}",
      ".auth-actions{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}",
      ".auth-actions button{flex:1;min-width:90px;min-height:48px;padding:10px 12px;border:0;border-radius:999px;background:#f0c9d6;color:#3a2030;font-weight:bold;font-family:Arial,sans-serif;font-size:16px}",
      ".auth-actions button.secondary{background:rgba(255,255,255,.4)}",
      ".auth-error{margin-top:10px;font-size:13px;color:#7a2030;min-height:1.2em}",
      ".auth-mode-tabs{display:flex;gap:8px;margin:0 0 14px}",
      ".auth-mode{flex:1;padding:12px 10px;border:0;border-radius:999px;background:rgba(255,255,255,.3);color:#2a1822;font-family:Arial,sans-serif;font-weight:bold;font-size:14px}",
      ".auth-mode.active{background:#f0c9d6}",
      ".auth-link{display:block;margin-top:12px;text-align:center;font-size:13px;font-family:Arial,sans-serif;color:#5a3040;text-decoration:underline;background:none;border:0;cursor:pointer;width:100%}",
      ".auth-hint{margin:8px 0 0;font-size:12px;opacity:.75;font-family:Arial,sans-serif;line-height:1.35}",".acc-code{font-size:22px;letter-spacing:2px;margin:8px 0 12px}",".acc-dev{padding:8px 0;border-top:1px solid rgba(255,255,255,.25);font-size:13px;font-family:Arial,sans-serif}",".acc-dev button{margin-top:8px;min-height:44px;padding:10px 14px;border:0;border-radius:999px;background:#f0c9d6;color:#3a2030;font-weight:bold;font-family:Arial,sans-serif;font-size:14px}",".acc-dev button.secondary{background:rgba(255,255,255,.4)}"
    ].join("");
    document.head.appendChild(st);
  }

  function ensureAuthModal() {
    ensureAuthStyles();
    var overlay = document.getElementById("auth-overlay");
    if (overlay && document.getElementById("auth-submit") && document.getElementById("auth-code-wrap")) return overlay;
    if (overlay) overlay.remove();
    overlay = document.createElement("div");
    overlay.id = "auth-overlay";
    overlay.className = "auth-overlay";
    overlay.innerHTML = [
      '<div class="auth-modal" id="auth-modal">',
      '<h2 id="auth-title">вход</h2>',
      '<div class="auth-mode-tabs" id="auth-tabs">',
      '<button type="button" class="auth-mode active" id="mode-login">вход</button>',
      '<button type="button" class="auth-mode" id="mode-signup">регистрация</button>',
      "</div>",
      '<p class="auth-hint" id="auth-hint"></p>',
      '<div id="signup-only" style="display:none">',
      '<label for="auth-nick">юз (латиница)</label>',
      '<input id="auth-nick" type="text" maxlength="32" placeholder="можно пусто — сделаем сами" autocomplete="username">',
      "</div>",
      '<div id="auth-email-wrap">',
      '<label for="auth-email">почта</label>',
      '<input id="auth-email" type="email" inputmode="email" autocomplete="email" placeholder="you@mail.com">',
      "</div>",
      '<div id="auth-pass-wrap">',
      '<label for="auth-password" id="auth-pass-label">пароль</label>',
      '<input id="auth-password" type="password" autocomplete="current-password" placeholder="минимум 6 символов">',
      "</div>",
      '<div id="auth-pass2-wrap" style="display:none">',
      '<label for="auth-password2">повторите пароль</label>',
      '<input id="auth-password2" type="password" autocomplete="new-password" placeholder="ещё раз">',
      "</div>",
      '<div id="auth-code-wrap" style="display:none">',
      '<label for="auth-code">код из письма</label>',
      '<input id="auth-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="123456">',
      "</div>",
      '<div class="auth-actions">',
      '<button type="button" id="auth-submit">войти</button>',
      '<button type="button" id="auth-close" class="secondary">закрыть</button>',
      "</div>",
      '<button type="button" class="auth-link" id="auth-forgot">забыла пароль?</button>',
      '<div class="auth-error" id="auth-error" role="status"></div>',
      "</div>"
    ].join("");
    document.body.appendChild(overlay);
    return overlay;
  }

  var authMode = "login";
  var pendingEmail = "";
  var pendingOtpType = "signup";
  var onLoginSuccess = null;
  var wired = false;

  function siteOrigin() {
    try {
      var o = location.origin || "";
      if (o.indexOf("github.io") !== -1 || o.indexOf("kinqsy.lol") !== -1 || o.indexOf("localhost") !== -1) {
        // project pages path: /kinqsy/ or /
        var path = location.pathname || "/";
        var base = path.replace(/\/[^/]*$/, "/");
        if (base.indexOf("/kinqsy") === -1 && o.indexOf("github.io") !== -1) base = "/kinqsy/";
        return o + (base || "/");
      }
    } catch (e) {}
    return "https://kinqsy.github.io/kinqsy/";
  }

  function redirectTo() {
    return siteOrigin().replace(/\/?$/, "/") + "about.html";
  }

  function setAuthMode(mode) {
    window.KQAuthCaptcha.cancel(document.getElementById("auth-error"));
    authMode = mode || "login";
    var isSignup = authMode === "signup";
    var isForgot = authMode === "forgot";
    var isNewPass = authMode === "newpass";
    var isCode = authMode === "code";
    var title = document.getElementById("auth-title");
    var only = document.getElementById("signup-only");
    var submit = document.getElementById("auth-submit");
    var err = document.getElementById("auth-error");
    var tabs = document.getElementById("auth-tabs");
    var hint = document.getElementById("auth-hint");
    var passWrap = document.getElementById("auth-pass-wrap");
    var pass2 = document.getElementById("auth-pass2-wrap");
    var emailWrap = document.getElementById("auth-email-wrap");
    var forgot = document.getElementById("auth-forgot");
    var passLabel = document.getElementById("auth-pass-label");
    if (title) {
      title.textContent = isCode ? "код из письма" : isNewPass ? "новый пароль" : isForgot ? "сброс пароля" : isSignup ? "регистрация" : "вход";
    }
    if (tabs) tabs.style.display = (isForgot || isNewPass || isCode) ? "none" : "flex";
    if (only) only.style.display = isSignup ? "block" : "none";
    if (passWrap) passWrap.style.display = (isForgot || isCode) ? "none" : "block";
    if (pass2) pass2.style.display = isNewPass ? "block" : "none";
    if (emailWrap) emailWrap.style.display = (isNewPass || isCode) ? "none" : "block";
    var codeWrap = document.getElementById("auth-code-wrap");
    if (codeWrap) codeWrap.style.display = isCode ? "block" : "none";
    if (passLabel) passLabel.textContent = isNewPass ? "новый пароль" : "пароль";
    if (submit) {
      submit.textContent = isCode ? "подтвердить код" : isNewPass ? "сохранить пароль" : isForgot ? "выслать письмо" : isSignup ? "создать" : "войти";
    }
    if (forgot) {
      forgot.style.display = (isForgot || isNewPass || isCode) ? "none" : "block";
      forgot.textContent = isSignup ? "уже есть аккаунт? войди" : "забыла пароль?";
    }
    if (hint) {
      if (isForgot) hint.textContent = "Пришлём письмо со ссылкой для сброса. Если в письме есть код, его можно ввести здесь.";
      else if (isCode) hint.textContent = "Код из письма KINQSY. Обычно 6 цифр.";
      else if (isNewPass) hint.textContent = passwordHint;
      else if (isSignup) hint.textContent = (inviteFromUrl() ? "Тебя пригласили в друзья. " : "") +
        "Ник можно пропустить. После регистрации проверь почту. " + passwordRules;
      else if (authMode === "login" && inviteFromUrl()) hint.textContent = "Войди, чтобы отправить заявку в друзья.";
      else hint.textContent = "";
    }
    var ml = document.getElementById("mode-login");
    var ms = document.getElementById("mode-signup");
    if (ml) ml.classList.toggle("active", authMode === "login");
    if (ms) ms.classList.toggle("active", isSignup);
    if (err) err.textContent = "";
  }

  function openAuth(mode) {
    ensureAuthModal();
    wireAuthOnce();
    setAuthMode(recoveryFlow ? "newpass" : mode || "login");
    document.getElementById("auth-overlay").classList.add("open");
  }

  function showProfileUnavailable() {
    document.documentElement.classList.add("kq-profile-unavailable");
    kqReadyAuth();
    var overlay = document.getElementById("auth-overlay");
    if (recoveryFlow || (overlay && overlay.classList.contains("open"))) return;
    openAuth("profile");
    document.getElementById("auth-title").textContent = "Профиль не загрузился";
    document.getElementById("auth-hint").textContent = "Попробуй загрузить дневник ещё раз.";
    ["auth-tabs", "auth-email-wrap", "auth-pass-wrap"].forEach(function (id) {
      document.getElementById(id).style.display = "none";
    });
    document.getElementById("auth-submit").textContent = "Повторить загрузку";
    document.getElementById("auth-forgot").textContent = "Войти в другой аккаунт";
  }

  function closeAuth() {
    window.KQAuthCaptcha.cancel(document.getElementById("auth-error"));
    var o = document.getElementById("auth-overlay");
    if (o) o.classList.remove("open");
  }

  function wireAuthOnce() {
    if (wired) return;
    wired = true;
    ensureAuthModal();
    var ml = document.getElementById("mode-login");
    var ms = document.getElementById("mode-signup");
    if (ml) ml.onclick = function (e) { e.preventDefault(); setAuthMode("login"); };
    if (ms) ms.onclick = function (e) { e.preventDefault(); setAuthMode("signup"); };
    var close = document.getElementById("auth-close");
    if (close) close.onclick = function (e) { e.preventDefault(); closeAuth(); };
    var forgot = document.getElementById("auth-forgot");
    if (forgot) {
      forgot.onclick = function (e) {
        e.preventDefault();
        if (authMode === "signup" || authMode === "profile") setAuthMode("login");
        else setAuthMode("forgot");
      };
    }
    var overlay = document.getElementById("auth-overlay");
    if (overlay) {
      overlay.addEventListener("click", function (e) {
        if (e.target === overlay &&
            !document.documentElement.matches(".kq-home-entry, .kq-profile-unavailable")) closeAuth();
      });
    }
    var modal = document.getElementById("auth-modal");
    if (modal) modal.addEventListener("click", function (e) { e.stopPropagation(); });

    var submit = document.getElementById("auth-submit");
    if (!submit) return;
    submit.onclick = async function (e) {
      e.preventDefault();
      if (submit.disabled) return;
      if (authMode === "profile") { location.reload(); return; }
      submit.disabled = true;
      try {
      var err = document.getElementById("auth-error");
      if (!err) return;
      err.textContent = "";
      sb = getClient();
      if (!sb) { err.textContent = "нет подключения к серверу"; return; }

      var emailEl = document.getElementById("auth-email");
      var passEl = document.getElementById("auth-password");
      var pass2El = document.getElementById("auth-password2");
      var email = emailEl ? emailEl.value.trim() : "";
      var password = passEl ? passEl.value : "";

      if (authMode === "forgot") {
        if (!email) { err.textContent = "введи почту"; return; }
        err.textContent = "отправляем…";
        var fr = await window.KQAuthCaptcha.run(err, captcha => sb.auth.resetPasswordForEmail(email, { redirectTo: redirectTo(), ...captcha }));
        if (fr.error) { err.textContent = authError(fr.error); return; }
        pendingEmail = email;
        pendingOtpType = "recovery";
        setAuthMode("code");
        err.textContent = "Письмо отправлено. Открой ссылку для сброса или введи код, если он есть в письме. Проверь спам.";
        return;
      }

      if (authMode === "code") {
        var codeEl = document.getElementById("auth-code");
        var token = codeEl ? codeEl.value.trim() : "";
        if (!token) { err.textContent = "введи код из письма"; return; }
        err.textContent = "проверяем…";
        var vr = await sb.auth.verifyOtp({
          email: pendingEmail,
          token: token,
          type: pendingOtpType
        });
        if (vr.error) { err.textContent = authError(vr.error); return; }
        if (pendingOtpType === "recovery") {
          recoveryFlow = true;
          setAuthMode("newpass");
          err.textContent = "код принят — задай новый пароль";
          return;
        }
        kqReadyAuth();
        closeAuth();
        if (goToFriendInvite(inviteFromUrl())) return;
        if (typeof onLoginSuccess === "function") await onLoginSuccess();
        else location.reload();
        return;
      }

      if (authMode === "newpass") {
        if ((err.textContent = passwordProblem(password))) return;
        var p2 = pass2El ? pass2El.value : "";
        if (password !== p2) { err.textContent = "пароли не совпадают"; return; }
        err.textContent = "сохраняем…";
        var up = await sb.auth.updateUser({ password: password });
        if (up.error) { err.textContent = passwordError(up.error); return; }
        recoveryFlow = false;
        err.textContent = "пароль обновлён — можно пользоваться сайтом";
        setTimeout(function () {
          closeAuth();
          if (goToFriendInvite(inviteFromUrl())) return;
          if (typeof onLoginSuccess === "function") onLoginSuccess();
          else location.reload();
        }, 800);
        return;
      }

      if (!email || !password) { err.textContent = "введи почту и пароль"; return; }
      if (authMode === "signup" && (err.textContent = passwordProblem(password))) return;

      if (authMode === "login") {
        err.textContent = "вход…";
        var res = await window.KQAuthCaptcha.run(err, captcha => sb.auth.signInWithPassword({ options: captcha, email: email, password: password }));
        if (res.error) {
          err.textContent = authError(res.error);
          return;
        }
        kqReadyAuth();
        closeAuth();
        if (goToFriendInvite(inviteFromUrl())) return;
        if (typeof onLoginSuccess === "function") await onLoginSuccess();
        else location.reload();
        return;
      }

      // signup — simplified
      var nickEl = document.getElementById("auth-nick");
      var nick = nickEl ? nickEl.value.trim().slice(0, 32) : "";
      if (!nick) {
        nick = (email.split("@")[0] || "user").replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 24);
        if (nick.length < 2) nick = "user" + String(Date.now()).slice(-6);
      }
      if (!/^[a-zA-Z0-9._-]{2,32}$/.test(nick)) {
        err.textContent = "юз: только латиница, цифры, . _ - (2–32)";
        return;
      }
      err.textContent = "создаём…";
      var invite = inviteFromUrl();
      var signed = await window.KQAuthCaptcha.run(err, captcha => sb.auth.signUp({
        email: email,
        password: password,
        options: {
          ...captcha,
          emailRedirectTo: redirectTo(),
          data: { display_name: nick, ...(invite ? { friend_invite: invite } : {}) }
        }
      }));
      if (signed.error) {
        err.textContent = authError(signed.error);
        return;
      }
      if (!signed.data || !signed.data.session) {
        pendingEmail = email;
        pendingOtpType = "signup";
        setAuthMode("code");
        err.textContent = "Проверь почту: открой ссылку подтверждения. Если в письме есть код, его можно ввести здесь.";
        return;
      }
      var own = await resolveViewedProfile("me", "id");
      if (!own.data || own.error) { closeAuth(); showProfileUnavailable(); return; }
      kqReadyAuth();
      closeAuth();
      if (goToFriendInvite(invite)) return;
      if (typeof onLoginSuccess === "function") await onLoginSuccess();
      else location.reload();
      } catch (error) {
        var failure = document.getElementById("auth-error");
        if (failure) failure.textContent = "Не удалось выполнить запрос. Проверь соединение и повтори.";
      } finally {
        submit.disabled = false;
      }
    };
  }

  async function handleRecoveryLink() {
    try {
      var hash = (location.hash || "").replace(/^#/, "");
      var q = new URLSearchParams(hash);
      var type = q.get("type");
      if (type === "recovery" || type === "signup") {
        openAuth(type === "recovery" ? "newpass" : "login");
        if (type === "recovery") {
          var err = document.getElementById("auth-error");
          if (err) err.textContent = "ссылка из письма принята — задай новый пароль";
        }
      }
    } catch (e) {}
  }

  var DEFAULT_PRIVACY = {
    home: "friends",
    about: "friends",
    notes: "friends",
    dreams: "friends",
    quotes: "friends"
  };

  var privacyCache = {};

  async function areFriends(a, b) {
    if (!a || !b) return false;
    if (String(a) === String(b)) return true;
    sb = getClient();
    if (!sb) return false;
    try {
      var q1 = await sb.from("friendships").select("id,status")
        .eq("requester_id", a).eq("addressee_id", b).eq("status", "accepted").maybeSingle();
      if (q1.data) return true;
      var q2 = await sb.from("friendships").select("id,status")
        .eq("requester_id", b).eq("addressee_id", a).eq("status", "accepted").maybeSingle();
      return !!q2.data;
    } catch (e) {
      return false;
    }
  }

  async function privacyFor(viewedId) {
    var key = String(viewedId || "");
    if (privacyCache[key]) return privacyCache[key];
    var out = Object.assign({}, DEFAULT_PRIVACY);
    if (!viewedId) {
      privacyCache[key] = out;
      return out;
    }
    sb = getClient();
    try {
      var { data } = await sb.from("profiles").select("privacy").eq("id", viewedId).maybeSingle();
      if (data && data.privacy && typeof data.privacy === "object") {
        Object.keys(DEFAULT_PRIVACY).forEach(function (k) {
          if (data.privacy[k]) out[k] = data.privacy[k];
        });
      }
    } catch (e) {}
    privacyCache[key] = out;
    return out;
  }

  async function checkAccess(page, viewedId) {
    var uid = await currentUserId();
    var section = page || "notes";
    if (section === "inspiration" || section === "quotation" || section === "definition") section = "quotes";
    if (viewedId && uid && String(viewedId) === String(uid)) {
      return { ok: true, reason: "owner", guest: false, rule: section };
    }
    if (!viewedId) {
      return { ok: false, reason: "guest", guest: !uid, rule: section };
    }
    try {
      var r = await getClient().rpc("can_view", { owner: viewedId, section: section });
      if (!r.error) {
        return { ok: !!r.data, reason: r.data ? "allowed" : "denied", guest: !uid, rule: section };
      }
    } catch (e) {}
    if (!uid) return { ok: false, reason: "guest", guest: true, rule: section };
    var ok = await areFriends(uid, viewedId);
    return { ok: ok, reason: ok ? "friend" : "denied", guest: false, rule: section };
  }

  function ensureGateStyles() {
    if (document.getElementById("kinqsy-gate-style")) return;
    var st = document.createElement("style");
    st.id = "kinqsy-gate-style";
    st.textContent = [
      "@keyframes kqAurora{0%{background-position:0% 50%}50%{background-position:100% 50%}100%{background-position:0% 50%}}",
      ".kq-gate{display:none;z-index:1400;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}",
      ".kq-gate.open{display:flex}",
      ".kq-gate.guest{position:fixed;inset:0;top:42px}",
      ".kq-gate.friends{position:absolute;left:0;right:0;top:0;min-height:70vh;width:100%;border-radius:24px}",
      ".kq-gate-grad{position:absolute;inset:-8%;background:linear-gradient(120deg,#1a0f14,#5a3048,#f0c9d6,#7a4a60,#2a1520,#d4a0b8,#3a2030);background-size:400% 400%;animation:kqAurora 16s ease infinite;filter:blur(48px);transform:scale(1.2);pointer-events:none}",
      ".kq-gate.friends .kq-gate-grad{display:none}",
      ".kq-gate.friends{background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.32);backdrop-filter:blur(28px) saturate(140%);-webkit-backdrop-filter:blur(28px) saturate(140%);box-shadow:0 20px 50px rgba(0,0,0,.18)}",
      ".kq-gate-card{position:relative;z-index:2;width:min(92vw,420px);padding:28px 24px;border-radius:22px;background:rgba(255,255,255,.22);border:1px solid rgba(255,255,255,.4);backdrop-filter:blur(22px);-webkit-backdrop-filter:blur(22px);color:#1a0f14;text-align:center}",
      ".kq-gate-lock{width:54px;height:54px;margin:0 auto 14px;border-radius:16px;background:rgba(255,255,255,.28);display:flex;align-items:center;justify-content:center}",
      ".kq-gate-lock svg{width:28px;height:28px;fill:#3a2030}",
      ".kq-gate-card h2{margin:0 0 8px;font-family:Georgia,serif;font-weight:normal;font-size:26px}",
      ".kq-gate-card p{margin:0 0 18px;font-size:15px;line-height:1.45;opacity:.82}",
      ".kq-gate-actions{display:flex;flex-direction:column;gap:8px}",
      ".kq-gate-actions button,.kq-gate-actions a.kq-gate-btn{display:block;width:100%;box-sizing:border-box;min-height:48px;padding:12px 14px;border:0;border-radius:999px;background:#f0c9d6;color:#3a2030;font-weight:bold;font-family:Arial,sans-serif;font-size:15px;text-decoration:none;line-height:24px}",
      ".kq-gate-actions button.secondary,.kq-gate-actions a.secondary{background:rgba(255,255,255,.42);font-weight:normal}",
      "#feed{position:relative}",
      ".kq-feed-wrap{position:relative;min-height:70vh}"
    ].join("");
    document.head.appendChild(st);
  }

  function ensureGate() {
    ensureGateStyles();
    var gate = document.getElementById("kq-gate");
    if (gate) return gate;
    gate = document.createElement("div");
    gate.id = "kq-gate";
    gate.className = "kq-gate";
    gate.innerHTML = [
      '<div class="kq-gate-grad" aria-hidden="true"></div>',
      '<div class="kq-gate-card">',
      '<div class="kq-gate-lock"><svg viewBox="0 0 24 24"><path d="M17 8V7a5 5 0 0 0-10 0v1H5v14h14V8h-2zm-8-1a3 3 0 0 1 6 0v1H9V7zm3 6a2 2 0 0 1 1 3.7V18h-2v-2.3A2 2 0 0 1 12 13z"/></svg></div>',
      '<h2 id="kq-gate-title">только для друзей</h2>',
      '<p id="kq-gate-text">смотреть эту ленту могут только друзья.</p>',
      '<div class="kq-gate-actions">',
      '<button type="button" id="kq-gate-signup">зарегистрироваться</button>',
      '<button type="button" id="kq-gate-login" class="secondary">уже есть аккаунт? войти</button>',
            "</div></div>"
    ].join("");
    document.body.appendChild(gate);
    var su = document.getElementById("kq-gate-signup");
    var li = document.getElementById("kq-gate-login");
    if (su) su.onclick = function (e) { e.preventDefault(); openAuth("signup"); };
    if (li) li.onclick = function (e) { e.preventDefault(); openAuth("login"); };
    return gate;
  }

  function hideGate() {
    var g = document.getElementById("kq-gate");
    if (g) g.classList.remove("open", "guest", "friends");
  }

  function showGate(opts) {
    opts = opts || {};
    var gate = ensureGate();
    var mode = opts.guest || opts.mode === "guest" ? "guest" : "friends";
    var title = document.getElementById("kq-gate-title");
    var text = document.getElementById("kq-gate-text");
    var su = document.getElementById("kq-gate-signup");
    var li = document.getElementById("kq-gate-login");
    var ab = document.getElementById("kq-gate-about");
    if (ab) ab.style.display = "none";
    gate.className = "kq-gate open " + mode;

    if (li) {
      li.style.display = "block";
      li.textContent = mode === "guest" ? "уже есть аккаунт? войти" : "открыть свой профиль / друзья";
      li.onclick = function (e) {
        e.preventDefault();
        if (mode === "guest") openAuth("login");
        else location.href = "about.html?u=me";
      };
    }
    if (mode === "guest") {
      if (title) title.textContent = "нужен вход";
      if (text) text.textContent = "Чужой дневник закрыт. Гости не читают записи. Зарегистрируйся или войди.";
      if (opts.page === "about" && inviteFromUrl()) {
        if (title) title.textContent = "приглашение в друзья";
        if (text) text.textContent = "Зарегистрируйся или войди, чтобы отправить заявку.";
      }
      if (su) su.style.display = "block";
      document.body.appendChild(gate);
    } else {
      if (title) title.textContent = "дневник закрыт";
      if (text) text.textContent = "Читать чужие notes / dreams / about можно только друзьям. Добавь человека по коду KQ- у себя в профиле.";
      if (su) su.style.display = opts.guest ? "block" : "none";
      var host = document.getElementById("feed") || document.querySelector(".kq-inner");
      if (host) {
        host.style.position = "relative";
        host.style.minHeight = "70vh";
        host.appendChild(gate);
      } else {
        document.body.appendChild(gate);
      }
    }
    return gate;
  }


  function makeFriendCode() {
    var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var s = "KQ-";
    for (var i = 0; i < 6; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    return s;
  }

  function isGoodFriendCode(c) {
    return !!(c && /^KQ-[A-Z0-9]{6}$/.test(String(c).toUpperCase()));
  }

  function normalizeFriendCode(code) {
    return isGoodFriendCode(code) ? String(code).toUpperCase() : "";
  }

  async function ensureFriendCode(uid) {
    if (!uid) return "";
    sb = getClient();
    var { data } = await sb.from("profiles").select("friend_code").eq("id", uid).maybeSingle();
    var cur = data && data.friend_code;
    if (isGoodFriendCode(cur)) return String(cur).toUpperCase();
    var code = makeFriendCode();
    var update = sb.from("profiles").update({
      friend_code: code,
      updated_at: new Date().toISOString()
    }).eq("id", uid);
    var up = await (cur == null ? update.is("friend_code", null) : update.eq("friend_code", cur))
      .select("friend_code").maybeSingle();
    if (up.data) return normalizeFriendCode(up.data.friend_code);
    var latest = await sb.from("profiles").select("friend_code").eq("id", uid).maybeSingle();
    return normalizeFriendCode(latest.data && latest.data.friend_code);
  }

  function deviceId() {
    var id = localStorage.getItem("kinqsy_did");
    if (!id) {
      id = "d-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem("kinqsy_did", id);
    }
    return id;
  }

  function deviceLabel() {
    var ua = navigator.userAgent || "";
    var name = "устройство";
    if (/iPhone|iPad/i.test(ua)) name = "iPhone / iPad";
    else if (/Android/i.test(ua)) name = "Android";
    else if (/Mac/i.test(ua)) name = "Mac";
    else if (/Windows/i.test(ua)) name = "Windows";
    else if (/Linux/i.test(ua)) name = "Linux";
    return name;
  }

  async function heartbeatDevice(uid) {
    if (!uid) return [];
    sb = getClient();
    var did = deviceId();
    var now = new Date().toISOString();
    var mine = { id: did, name: deviceLabel(), last_seen: now, revoked: false };
    try {
      var { data } = await sb.from("profiles").select("devices").eq("id", uid).maybeSingle();
      var list = Array.isArray(data && data.devices) ? data.devices.slice() : [];
      var found = false;
      list = list.filter(function (d) { return d && d.id; });
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === did) {
          if (list[i].revoked) {
            await getClient().auth.signOut({ scope: "local" });
            return [];
          }
          list[i] = mine;
          found = true;
        }
      }
      if (!found) list.push(mine);
      if (list.length > 12) list = list.slice(-12);
      await sb.from("profiles").update({ devices: list, updated_at: now }).eq("id", uid);
      return list;
    } catch (e) {
      return [mine];
    }
  }

  async function revokeDevice(uid, did) {
    sb = getClient();
    if (did === deviceId()) {
      var signedOut = await sb.auth.signOut({ scope: "local" });
      if (signedOut.error) throw signedOut.error;
      return;
    }
    var { data, error } = await sb.from("profiles").select("devices").eq("id", uid).maybeSingle();
    if (error) throw error;
    var list = Array.isArray(data && data.devices) ? data.devices.slice() : [];
    list = list.map(function (d) {
      if (d && d.id === did) d.revoked = true;
      return d;
    });
    var saved = await sb.from("profiles").update({ devices: list, updated_at: new Date().toISOString() }).eq("id", uid);
    if (saved.error) throw saved.error;
  }

  var accountExtra = null;

  function ensureAccountModal() {
    ensureAuthStyles();
    var ov = document.getElementById("account-overlay");
    if (ov) return ov;
    ov = document.createElement("div");
    ov.id = "account-overlay";
    ov.className = "auth-overlay";
    ov.innerHTML = [
      '<div class="auth-modal" id="account-modal">',
      '<h2 id="acc-title">аккаунт</h2>',
      '<div class="auth-hint" id="acc-hint"></div>',
      '<div>код дружбы</div>',
      '<div class="acc-code" id="acc-code">—</div>',
      '<div class="auth-actions">',
      '<button type="button" id="acc-copy">копировать код</button>',
      '<button type="button" id="acc-newcode" class="secondary">новый код</button>',
      "</div>",
      '<div id="acc-page-wrap" class="auth-actions" style="display:none">',
      '<button type="button" id="acc-page">действие на странице</button>',
      "</div>",
      '<div class="auth-actions">',
      '<button type="button" id="acc-admin" style="display:none">кабинет</button>',
      "</div>",
      '<p class="auth-hint">Устройства, где ты входила. «Запросить выход» проверяется сайтом при следующем открытии и не отзывает серверную сессию. Для отзыва всех сессий используй «выйти везде». Уже выданный доступ может действовать до истечения срока токена.</p>',
      '<div id="acc-devices"></div>',
      '<div class="auth-actions">',
      '<button type="button" id="acc-out">выйти здесь</button>',
      '<button type="button" id="acc-out-all" class="secondary">выйти везде</button>',
      "</div>",
      '<button type="button" class="auth-link" id="acc-deletion-preview">последствия удаления аккаунта</button>',
      '<p class="auth-hint" id="acc-deletion-result" role="status" style="white-space:pre-line"></p>',
      '<button type="button" class="auth-link" id="acc-close">закрыть</button>',
      '<div class="auth-error" id="acc-err"></div>',
      "</div>"
    ].join("");
    document.body.appendChild(ov);
    ov.addEventListener("click", function (e) { if (e.target === ov) ov.classList.remove("open"); });
    document.getElementById("acc-close").onclick = function () { ov.classList.remove("open"); };
    return ov;
  }

  async function openAccount(extraFn) {
    ensureAccountModal();
    var ov = document.getElementById("account-overlay");
    ov.classList.add("open");
    var err = document.getElementById("acc-err");
    err.textContent = "";
    var uid = await currentUserId();
    if (!uid) { ov.classList.remove("open"); openAuth("login"); return; }
    var prof = await currentProfile();
    var name = (prof && prof.display_name) ? prof.display_name : "user";
    var tit = document.getElementById("acc-title");
    var profileLink = document.createElement("a");
    profileLink.href = "about.html?u=" + encodeURIComponent(name);
    profileLink.style.color = "inherit";
    profileLink.style.textDecoration = "underline";
    profileLink.textContent = "@" + name;
    tit.replaceChildren(profileLink);
    document.getElementById("acc-hint").textContent = "этот код дают подруге в «добавить друга»";
    var code = await ensureFriendCode(uid);
    document.getElementById("acc-code").textContent = code || "—";

    var previewButton = document.getElementById("acc-deletion-preview");
    var previewResult = document.getElementById("acc-deletion-result");
    previewResult.textContent = "";
    previewButton.onclick = async function () {
      if (previewButton.disabled) return;
      previewButton.disabled = true;
      previewResult.textContent = "Считаем последствия. Ничего не удаляется…";
      try {
        var viewer = await currentUserId();
        if (!viewer) throw new Error("Для просмотра нужен вход");
        var response = await getClient().rpc("preview_account_deletion");
        if (viewer !== await currentUserId()) { previewResult.textContent = ""; return; }
        if (response.error) throw response.error;
        var data = response.data;
        if (!data || data.preview_only !== true) throw new Error("Нет подтверждённой оценки");
        function count(key) { return Number.isSafeInteger(data[key]) && data[key] >= 0 ? data[key] : "неизвестно"; }
        var lines = ["Предварительная оценка. Ничего не удалено.",
          "Личные записи к удалению: " + count("personal_posts_to_delete"),
          "Gossip «только мне» к удалению: " + count("only_me_gossip_to_delete"),
          "Gossip к обезличиванию: " + count("gossip_to_anonymize"),
          "Связи с прежними читателями к сохранению: " + count("restricted_audience_links_to_preserve"),
          "Комментарии Gossip к обезличиванию: " + count("own_gossip_comments_to_anonymize"),
          "Чаты к закрытию для обоих: " + count("sessions_to_close"),
          "Аудиотреки к удалению: " + count("tracks_to_delete"),
          "Файлы, которые нужно разобрать перед удалением: " + count("storage_objects_requiring_classification")];
        if (data.gossip_needing_manual_review > 0) lines.push("Есть Gossip с неизвестной настройкой доступа — сначала нужна проверка.");
        if (data.owner_account_protected) lines.push("Это аккаунт владельца платформы. Удаление возможно только после отдельно согласованной передачи владения.");
        previewResult.textContent = lines.join("\n");
      } catch (error) {
        previewResult.textContent = "Не удалось получить оценку. Попробуй позже.";
      } finally {
        previewButton.disabled = false;
      }
    };

    var pageWrap = document.getElementById("acc-page-wrap");
    var pageBtn = document.getElementById("acc-page");
    var spec = extraFn || accountExtra;
    var hasPage = spec && (typeof spec === "function" || typeof spec.run === "function");
    if (hasPage) {
      pageWrap.style.display = "flex";
      pageBtn.textContent = (spec && spec.label) || "редактировать about";
      pageBtn.onclick = async function () {
        ov.classList.remove("open");
        var fn = (typeof spec === "function") ? spec : spec.run;
        if (typeof fn === "function") await fn(uid, prof);
      };
    } else {
      pageWrap.style.display = "none";
    }

    var adminBtn = document.getElementById("acc-admin");
    if (adminBtn) {
      adminBtn.style.display = "none";
      try {
        var who = await getClient().rpc("admin_whoami");
        if (who.data && who.data.ok) {
          adminBtn.style.display = "inline-block";
          adminBtn.onclick = function () {
            getClient().rpc("admin_cabinet_open");
            location.href = "admin.html";
          };
        }
      } catch (e) {}
    }

    document.getElementById("acc-copy").onclick = async function () {
      try { await navigator.clipboard.writeText(document.getElementById("acc-code").textContent); err.textContent = "скопировано"; }
      catch (e) { err.textContent = document.getElementById("acc-code").textContent; }
    };
    document.getElementById("acc-newcode").onclick = async function () {
      var n = makeFriendCode();
      var up = await getClient().from("profiles").update({ friend_code: n, updated_at: new Date().toISOString() }).eq("id", uid);
      if (up.error) err.textContent = errorMessage(up.error, "Не удалось загрузить аватар.");
      else document.getElementById("acc-code").textContent = n;
    };
    async function signOutAccount(scope, button) {
      if (button.disabled) return;
      button.disabled = true;
      var err = document.getElementById("acc-err");
      err.textContent = "";
      try {
        var result = await getClient().auth.signOut({ scope: scope });
        if (result.error) throw result.error;
        ov.classList.remove("open");
        location.reload();
      } catch (e) {
        err.textContent = "Не удалось выйти. Проверь соединение и повтори.";
      } finally {
        button.disabled = false;
      }
    }
    document.getElementById("acc-out").onclick = function () {
      return signOutAccount("local", this);
    };
    document.getElementById("acc-out-all").onclick = function () {
      return signOutAccount("global", this);
    };

    var list = await heartbeatDevice(uid);
    var box = document.getElementById("acc-devices");
    box.innerHTML = "";
    var did = deviceId();
    (list || []).forEach(function (d) {
      if (!d || d.revoked) return;
      var row = document.createElement("div");
      row.className = "acc-dev";
      var when = d.last_seen ? new Date(d.last_seen).toLocaleString("ru-RU") : "";
      var label = document.createElement("div");
      label.textContent = (d.id === did ? "это устройство · " : "") + (d.name || "устройство");
      var seen = document.createElement("div");
      seen.className = "auth-hint";
      seen.textContent = when;
      row.appendChild(label);
      row.appendChild(seen);
      var b = document.createElement("button");
      b.type = "button";
      b.className = "secondary";
      b.textContent = d.id === did ? "выйти здесь" : "запросить выход";
      b.onclick = async function () {
        if (b.disabled) return;
        b.disabled = true;
        try {
          await revokeDevice(uid, d.id);
          if (d.id === did) location.reload();
          else await openAccount(extraFn);
        } catch (e) {
          document.getElementById("acc-err").textContent = "Не удалось выполнить выход. Повтори попытку.";
        } finally {
          b.disabled = false;
        }
      };
      row.appendChild(b);
      box.appendChild(row);
    });
    if (!box.children.length) box.innerHTML = "<div class='auth-hint'>пока видно только это устройство</div>";
  }

  function kqReadyAuth() {
    document.documentElement.classList.remove("kq-wait");
    var boot = document.getElementById("kq-boot-loader");
    if (boot) boot.style.display = "none";
  }

  function init(options) {
    options = options || {};
    onLoginSuccess = options.onLoginSuccess || null;
    sb = getClient();
    fixMenu();
    var accountMenu = sb && global.KinqsyNotifications && document.querySelector(".top-menu-account");
    var notifications = accountMenu ? global.KinqsyNotifications.mount(sb, accountMenu) : null;
    ensureChip();
    refreshChip();
    refreshMeNav();
    if (sb && sb.auth && sb.auth.onAuthStateChange) {
      sb.auth.onAuthStateChange(function (event, session) {
        if (notifications) {
          setTimeout(function () { notifications.setUser(session ? session.user.id : null); }, 0);
        }
        if (event === "SIGNED_OUT") recoveryFlow = false;
        if (event === "PASSWORD_RECOVERY") {
          recoveryFlow = true;
          kqReadyAuth();
          openAuth("newpass");
        }
        setTimeout(function () { refreshChip(); refreshMeNav(); }, 0);
      });
    } else if (notifications) {
      currentUserId().then(notifications.setUser);
    }
    wireAuthOnce();
    accountExtra = options.onStarLoggedIn || null;
    var sbAuth = getClient();
    if (sbAuth && sbAuth.auth) {
      sbAuth.auth.getSession().then(function (res) {
        var session = res && res.data && res.data.session;
        if (session) {
          if (!recoveryFlow && (authCallback.get("type") === "signup" || authCallbackCode)) {
            // The email callback keeps its existing URL, including on another device.
            var invite = normalizeFriendCode((session.user.user_metadata || {}).friend_invite);
            if (goToFriendInvite(invite)) return;
          }
          kqReadyAuth();
          if (recoveryFlow) openAuth("newpass");
        } else {
          openAuth(inviteFromUrl() ? "signup" : "login");
        }
      }).catch(function () {
        openAuth(inviteFromUrl() ? "signup" : "login");
      });
    } else {
      openAuth("login");
    }
    currentUserId().then(function (uid) {
      if (uid) {
        if (!recoveryFlow) {
          resolveViewedProfile("me", "id, friend_code").then(function (result) {
            if (result.data && !isGoodFriendCode(result.data.friend_code)) return ensureFriendCode(result.data.id);
          }).catch(function () { /* The profile screen offers a retry. */ });
        }
        heartbeatDevice(uid);
      }
    });

    if (!options.skipDefaultStar) {
      var star = document.getElementById("admin-star");
      if (star) {
        star.onclick = async function (e) {
          if (e) { e.preventDefault(); e.stopPropagation(); }
          var uid = await currentUserId();
          if (!uid) {
            openAuth("login");
            return;
          }
          var extra = options.onStarLoggedIn;
          if (typeof extra === "function") {
            await extra(uid, await currentProfile());
            return;
          }
          if (extra && typeof extra.run === "function") {
            await extra.run(uid, await currentProfile());
            return;
          }
          await openAccount(extra);
        };
      }
    }
  }

  function rateLimitMessage(error) {
    if (!error || error.code !== "P0001" || error.details !== "KINQSY_RATE_LIMIT") return "";
    var match = /^retry_after_seconds=([0-9]+)$/.exec(error.hint || "");
    return match ? "Слишком часто. Повтори через " + Math.max(1, Number(match[1])) + " с." : "Слишком часто. Попробуй позже.";
  }

  class UserError extends Error {}

  function errorMessage(error, fallback) {
    if (error instanceof UserError) return error.message;
    var rateLimit = rateLimitMessage(error);
    if (rateLimit) return rateLimit;

    var code = String(error && (error.code || error.errorCode) || "");
    var message = String(error && error.message || "");
    var status = Number(error && (error.status || error.statusCode));
    if (message === "maximum five friends per user") return "Можно добавить максимум пять друзей.";
    if (message === "post not found") return "Запись не найдена.";
    if (message === "reason must contain 5 to 1000 characters") return "Укажи причину удаления длиной от 5 до 1000 символов.";
    if (status === 401 || code === "28000" || code === "PGRST301" || /authentication required|not authenticated|jwt expired/i.test(message)) {
      return "Войди в аккаунт и попробуй снова.";
    }
    if (status === 403 || code === "42501" || /row-level security|permission denied|^not allowed$|^forbidden$/i.test(message)) {
      return "Недостаточно прав для этого действия.";
    }
    if (status === 429) return "Слишком много запросов. Попробуй позже.";
    if (status === 413 || code === "EntityTooLarge" || /maximum allowed size|payload too large|file too large/i.test(message)) {
      return "Файл слишком большой.";
    }
    if (status === 415 || code === "InvalidMimeType" || /mime type .*not supported|unsupported media type/i.test(message)) {
      return "Этот формат файла не поддерживается.";
    }
    if (code === "23505" || /duplicate key value/i.test(message)) return "Такая запись уже существует.";
    if (error && error.name === "QuotaExceededError") return "В локальном хранилище браузера закончилось место.";
    if (/failed to fetch|network\s*error|load failed|network request failed/i.test(message)) {
      return "Проверь подключение к интернету и попробуй снова.";
    }
    if (status === 408 || status === 504 || /timed out|timeout/i.test(message)) return "Сервер не ответил вовремя. Попробуй ещё раз.";
    return fallback || "Не удалось выполнить действие. Попробуй ещё раз.";
  }

  var passwordRules = "Минимум 6 символов. Нужны маленькая и большая латинские буквы (a и A), цифра и спецсимвол (например, ! или ?).";
  var passwordHint = passwordRules + " Повтори пароль во втором поле.";

  function passwordProblem(value) {
    var missing = [];
    if (!/[a-z]/.test(value)) missing.push("маленькую латинскую букву (a)");
    if (!/[A-Z]/.test(value)) missing.push("большую латинскую букву (A)");
    if (!/[0-9]/.test(value)) missing.push("цифру");
    if (!/[!-/:-@[-\x60{-~]/.test(value)) missing.push("спецсимвол (например, !)");
    if (missing.length) return "Добавь в пароль " + missing.join(", ") + ".";
    return value.length < 6 ? "Введи не меньше 6 символов." : "";
  }

  function authError(error) {
    var message = error.message || "";
    var key = (error.code || "") + " " + message;
    if (global.KQAuthCaptcha?.isLocalError?.(error)) return message;
    if (/should contain at least one character|password should be at least/i.test(key)) return passwordRules;
    if (/weak_password|pwned/i.test(key)) return "Этот пароль небезопасен. Придумай другой, более длинный пароль.";
    if (/invalid.credentials|invalid login/i.test(key)) return "Неверная почта или пароль.";
    if (/email.not.confirmed/i.test(key)) return "Подтверди почту по ссылке из письма, затем войди.";
    if (/already|email_exists|user_exists/i.test(key)) return "Эта почта уже зарегистрирована. Войди или восстанови пароль.";
    if (/email_address_invalid|invalid email|email.*invalid/i.test(key)) return "Проверь адрес почты. Например, name@example.com.";
    if (error.status === 429 || /rate.limit|after .*seconds/i.test(key)) return "Слишком много попыток. Подожди немного и попробуй снова.";
    if (/otp_expired|token.*expired/i.test(key)) return "Код неверный или устарел. Запроси новое письмо.";
    if (/signup_disabled|signups not allowed/i.test(key)) return "Регистрация временно закрыта.";
    if (/fetch|network/i.test(key)) return "Проверь подключение к интернету и попробуй снова.";
    return "Не удалось выполнить запрос. Попробуй позже. Если ошибка повторится, напиши администратору.";
  }
  function passwordError(error) {
    if (error.code === "same_password") return "Выбери пароль, который отличается от прежнего.";
    if (/should contain at least one character of each/i.test(error.message)) return passwordHint;
    if (error.code === "weak_password") return "Этот пароль слишком слабый. Попробуй более длинный уникальный пароль.";
    return "Не удалось сохранить пароль. Попробуй ещё раз или запроси новое письмо для сброса.";
  }
  global.Kinqsy = {
    passwordRules, passwordProblem, authError,
    passwordHint: passwordHint,
    passwordError: passwordError,
    rateLimitMessage: rateLimitMessage,
    errorMessage: errorMessage,
    UserError: UserError,
    sb: getClient,
    OWNER_ID: OWNER_ID,
    OWNER_SLUG: OWNER_SLUG,
    getU: getU,
    menuUrl: menuUrl,
    fixMenu: fixMenu,
    refreshMeNav: refreshMeNav,
    currentUserId: currentUserId,
    currentProfile: currentProfile,
    resolveViewedProfile: resolveViewedProfile,
    openAuth: openAuth,
    showProfileUnavailable: showProfileUnavailable,
    closeAuth: closeAuth,
    refreshChip: refreshChip,
    openAccount: openAccount,
    makeFriendCode: makeFriendCode,
    normalizeFriendCode: normalizeFriendCode,
    inviteFromUrl: inviteFromUrl,
    friendInvitePath: friendInvitePath,
    ensureFriendCode: ensureFriendCode,
    init: init,
    areFriends: areFriends,
    checkAccess: checkAccess,
    showGate: showGate,
    hideGate: hideGate,
    privacyFor: privacyFor
  };
})(window);
