/* Gossip topics, thread, and newspaper board. Loaded after gossip.html inline script. */
(function () {
  var sb = window.__kinqsy_sb;
  var activeTopic = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  function host() {
    return document.getElementById("g-personal");
  }

  function paintTopics(rows, q) {
    var box = document.getElementById("g-topic-list");
    if (!box) return;
    var list = (rows || []).filter(function (t) {
      return !q || String(t.name).toLowerCase().indexOf(q) >= 0;
    });
    if (!list.length) {
      box.innerHTML = '<div class="soft">тем нет</div>';
      return;
    }
    box.innerHTML = list.map(function (t) {
      return '<button type="button" class="g-item topic-open" data-id="' + esc(t.id) + '" data-name="' + esc(t.name) + '">' + esc(t.name) + "</button>";
    }).join("");
  }

  async function loadTopics(q) {
    if (!sb) return;
    var res = await sb.from("gossip_topics").select("id, name, created_at").order("name");
    var box = document.getElementById("g-topic-list");
    if (res.error) {
      if (box) box.innerHTML = '<div class="soft">Не удалось загрузить темы.</div>';
      return;
    }
    paintTopics(res.data || [], (q || "").toLowerCase());
  }

  function openTopic(id, name) {
    activeTopic = { id: id, name: name };
    var banner = document.getElementById("g-thread");
    if (banner) {
      banner.style.display = "block";
      banner.innerHTML = '<button type="button" class="pill" id="g-thread-back">общая лента</button> <span>тема: ' + esc(name) + "</span>";
      document.getElementById("g-thread-back").onclick = function () {
        activeTopic = null;
        banner.style.display = "none";
        var hid = document.getElementById("g-topic-id");
        if (hid) hid.value = "";
        var now = document.getElementById("g-topic-now");
        if (now) now.style.display = "none";
        var cat = document.getElementById("g-cat");
        if (cat) cat.style.display = "";
        if (window.loadFeed) window.loadFeed();
      };
    }
    var hid = document.getElementById("g-topic-id");
    if (hid) hid.value = id;
    var now = document.getElementById("g-topic-now");
    if (now) { now.style.display = "inline-block"; now.textContent = "тема: " + name; }
    var cat = document.getElementById("g-cat");
    if (cat) cat.style.display = "none";
    if (window.loadFeed) window.loadFeed();
  }

  window.gossipActiveTopic = function () { return activeTopic; };

  async function createTopic() {
    var name = (document.getElementById("g-topic-name").value || "").trim();
    var err = document.getElementById("g-topic-err");
    if (name.length < 2) { err.textContent = "минимум 2 символа"; return; }
    var session = await sb.auth.getSession();
    var uid = session.data && session.data.session && session.data.session.user.id;
    if (!uid) { err.textContent = "нужен вход"; return; }
    var res = await sb.from("gossip_topics").insert({ name: name, created_by: uid }).select("id, name").single();
    if (res.error) {
      err.textContent = res.error.code === "23505" || /unique|duplicate/i.test(res.error.message || "")
        ? "Такая тема уже есть."
        : Kinqsy.errorMessage(res.error, "Не удалось сохранить тему.");
      return;
    }
    document.getElementById("g-topic-form").style.display = "none";
    document.getElementById("g-topic-name").value = "";
    err.textContent = "";
    await loadTopics("");
    openTopic(res.data.id, res.data.name);
    if (window.openCompose) window.openCompose();
    var hid = document.getElementById("g-topic-id");
    if (hid) hid.value = res.data.id;
    var now = document.getElementById("g-topic-now");
    if (now) { now.style.display = "inline-block"; now.textContent = "тема: " + res.data.name; }
    var cat = document.getElementById("g-cat");
    if (cat) cat.style.display = "none";
  }

  function mountTopics() {
    var el = host();
    if (!el || el.getAttribute("data-live")) return;
    el.setAttribute("data-live", "1");
    el.innerHTML =
      '<h2><span>Personal topics</span> <button type="button" class="pill" id="g-topic-add">+</button></h2>' +
      '<input id="g-topic-search" placeholder="найти тему" maxlength="48">' +
      '<div id="g-topic-form" style="display:none">' +
      '<input id="g-topic-name" maxlength="48" placeholder="название темы">' +
      '<div class="row"><button type="button" class="ghost" id="g-topic-save">сохранить</button></div>' +
      '<div id="g-topic-err" class="soft"></div></div>' +
      '<div id="g-topic-list"></div>';
    document.getElementById("g-topic-add").onclick = function () {
      var f = document.getElementById("g-topic-form");
      f.style.display = f.style.display === "none" ? "block" : "none";
    };
    document.getElementById("g-topic-save").onclick = createTopic;
    document.getElementById("g-topic-search").oninput = function () { loadTopics(this.value); };
    el.onclick = function (e) {
      var b = e.target.closest(".topic-open");
      if (!b) return;
      openTopic(b.getAttribute("data-id"), b.getAttribute("data-name"));
    };
    loadTopics("");
  }

  document.addEventListener("DOMContentLoaded", function () {
    mountTopics();
    var banner = document.createElement("div");
    banner.id = "g-thread";
    banner.className = "soft";
    banner.style.display = "none";
    var feed = document.getElementById("feed");
    if (feed && feed.parentNode) feed.parentNode.insertBefore(banner, feed);
  });

  window.gossipDecorateFeed = async function (feed) {
    if (!sb) return;
    var cards = new Map();
    feed.querySelectorAll(".card").forEach(function (card) {
      cards.set(card.id.slice(2), card);
    });
    var ids = Array.from(cards.keys());
    if (!ids.length) return;
    var results = await Promise.all([
      sb.from("gossip_topic_labels").select("post_id, topic_id, topic_name").in("post_id", ids),
      sb.from("gossip_layouts").select("id, decor").in("id", ids)
    ]);
    var labels = results[0], lay = results[1];
    (labels.data || []).forEach(function (info) {
      var card = cards.get(String(info.post_id));
      if (!info.topic_id || !card || !card.isConnected) return;
      var topicEl = card.querySelector(".g-topic");
      var catEl = card.querySelector(".g-cat");
      if (topicEl) topicEl.textContent = "тема: " + info.topic_name;
      if (catEl) catEl.textContent = "";
    });
    for (var i = 0; i < (lay.data || []).length; i++) {
      var row = lay.data[i];
      var card = cards.get(String(row.id));
      if (!card || !card.isConnected) continue;
      var body = card.querySelector(".body");
      if (!body) continue;
      var title = card.querySelector("h3");
      var decor = row.decor;
      if (typeof decor === "string") {
        try { decor = JSON.parse(decor); } catch (_) { continue; }
      }
      var layout = decor && window.KQL && window.KQL.fromPost({
        decor: decor,
        title: title && title.textContent,
        content: body.textContent,
        title_font: decor.titleFont,
        body_font: decor.bodyFont,
        title_color: decor.titleColor || "#fbeaf1",
        body_color: decor.bodyColor || "#f4e3ea"
      });
      if (layout) {
        var layoutHost = document.createElement("div");
        layoutHost.className = "kq-layout-host";
        window.KQL.render(layoutHost, layout);
        if (title) title.remove();
        body.replaceWith(layoutHost);
        continue;
      }
      var items = decor && decor.layout;
      if (!items || !items.length) continue;
      var plain = body.textContent;
      body.textContent = "";
      body.style.position = "relative";
      var bottom = 0;
      items.forEach(function (it) { bottom = Math.max(bottom, (it.y || 0) + (it.h || 40)); });
      body.style.minHeight = Math.max(220, bottom + 12) + "px";
      body.style.overflow = "hidden";
      if (plain) {
        var base = document.createElement("div");
        base.textContent = plain;
        base.style.position = "relative";
        base.style.zIndex = "1";
        base.style.whiteSpace = "pre-wrap";
        body.appendChild(base);
      }
      for (var j = 0; j < items.length; j++) {
        var it = items[j];
        var n = document.createElement("div");
        n.style.position = "absolute";
        n.style.left = (it.x || 0) + "px";
        n.style.top = (it.y || 0) + "px";
        n.style.width = (it.w || 80) + "px";
        n.style.height = (it.h || 40) + "px";
        n.style.zIndex = String(it.z || 2);
        n.style.overflow = "hidden";
        n.style.fontFamily = it.font || "Georgia, serif";
        n.style.color = it.color || "#f6dce8";
        n.style.fontSize = (it.size || 16) + "px";
        if (it.path) {
          var signed = await sb.storage.from("media").createSignedUrl(it.path, 3600);
          it.src = signed.data && signed.data.signedUrl;
        }
        if (it.src) {
          var img = document.createElement("img");
          img.src = it.src;
          img.alt = "";
          img.style.width = "100%";
          img.style.height = "100%";
          img.style.objectFit = "contain";
          n.appendChild(img);
        } else n.textContent = it.text || "";
        body.appendChild(n);
      }
    }
  };
})();
