(function () {
  const day = 86400000;
  const historyDays = 30;
  const perSource = 30;
  const diarySections = ["notes", "dreams", "quotes"];
  const dateFormat = new Intl.DateTimeFormat("ru", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"
  });
  let mounted;

  async function rows(query) {
    const result = await query;
    if (result.error) throw result.error;
    return result.data || [];
  }

  function recent(query, since) {
    return rows(query.gte("created_at", since).order("created_at", { ascending: false }).limit(perSource));
  }

  function postLink(section, slug, id) {
    if (section === "gossip") return "gossip.html?post=" + encodeURIComponent(id) + "#g-" + encodeURIComponent(id);
    return section + ".html?u=" + encodeURIComponent(slug) + "#post-" + encodeURIComponent(id);
  }

  async function friendRequests(client, uid) {
    const friendships = await rows(client.from("friendships")
      .select("id,created_at").eq("addressee_id", uid).eq("status", "pending")
      .order("created_at", { ascending: false }).limit(perSource));
    return friendships.map(row => ({
      key: "request:" + row.id, date: row.created_at,
      label: "Новая заявка в друзья", detail: "Открыть входящие заявки", href: "about.html?u=me#pending-list"
    }));
  }

  async function friendPosts(client, uid, since) {
    const friends = await rows(client.from("friendships").select("requester_id,addressee_id")
      .eq("status", "accepted").or("requester_id.eq." + uid + ",addressee_id.eq." + uid));
    const ids = [...new Set(friends.map(row => row.requester_id === uid ? row.addressee_id : row.requester_id))];
    if (!ids.length) return [];
    const [diary, gossip, profiles] = await Promise.all([
      recent(client.from("posts").select("id,title,user_id,category,created_at")
        .in("user_id", ids).in("category", diarySections), since),
      recent(client.from("gossip_cards").select("id,title,author_id,created_at")
        .eq("author_mode", "self").in("author_id", ids), since),
      rows(client.from("profiles").select("id,display_name").in("id", ids))
    ]);
    const names = new Map(profiles.map(profile => [profile.id, profile.display_name]));
    return diary.concat(gossip.map(row => ({ ...row, category: "gossip", user_id: row.author_id })))
      .filter(row => names.get(row.user_id))
      .map(row => ({
        key: "post:" + row.id, date: row.created_at,
        label: "Новая запись · @" + names.get(row.user_id),
        detail: row.title || "Без названия",
        href: postLink(row.category, names.get(row.user_id), row.id)
      }));
  }

  function commentNotice(row, post) {
    return {
      key: "comment:" + row.id, date: row.created_at,
      label: "Новый комментарий к твоей записи",
      detail: post.title || "Без названия",
      href: postLink(post.category, "me", row.post_id)
    };
  }

  async function diaryComments(client, uid, since) {
    const comments = await recent(client.from("comments")
      .select("id,post_id,created_at,posts!inner(title,category)")
      .eq("posts.user_id", uid).in("posts.category", diarySections).neq("user_id", uid), since);
    return comments.map(row => commentNotice(row, row.posts));
  }

  async function gossipComments(client, uid, since) {
    const cards = await rows(client.from("gossip_cards").select("id,title").eq("author_id", uid));
    if (!cards.length) return [];
    const byId = new Map(cards.map(card => [card.id, card]));
    const comments = await recent(client.from("gossip_comments").select("id,post_id,created_at")
      .eq("is_mine", false).in("post_id", [...byId.keys()]), since);
    return comments.map(row => commentNotice(row, { title: byId.get(row.post_id).title, category: "gossip" }));
  }

  function mount(client, account) {
    if (mounted) return mounted;
    const button = document.createElement("button");
    button.id = "kq-notification-toggle";
    button.type = "button";
    button.hidden = true;
    button.setAttribute("aria-label", "Уведомления");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", "kq-notification-panel");
    button.title = "Уведомления";
    button.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/></svg><span class="kq-notification-badge" aria-hidden="true" hidden></span>';
    account.insertBefore(button, account.querySelector("#kq-env, #admin-star"));
    const badge = button.lastElementChild;
    const panel = document.createElement("section");
    panel.id = "kq-notification-panel";
    panel.hidden = true;
    panel.tabIndex = -1;
    panel.setAttribute("aria-labelledby", "kq-notification-title");
    panel.innerHTML = '<header><h2 id="kq-notification-title">Уведомления</h2><button type="button" class="kq-notification-read" hidden>Прочитать все</button><button type="button" class="kq-notification-close" aria-label="Закрыть уведомления">×</button></header><p class="kq-notification-status" role="status"></p><ul></ul>';
    document.body.appendChild(panel);
    const markAll = panel.querySelector(".kq-notification-read");
    const status = panel.querySelector(".kq-notification-status");
    const list = panel.querySelector("ul");
    let uid;
    let timer;
    let request;
    let items = [];
    let seen = new Set();
    let loaded = false;
    let failed = false;

    function storageKey() { return "kinqsy:notifications:read:" + uid; }

    function readStorage() {
      try {
        const stored = JSON.parse(localStorage.getItem(storageKey()));
        return Array.isArray(stored) ? stored : [];
      } catch (error) {
        return [];
      }
    }

    function setRead(keys, updateList = true) {
      seen = new Set([...readStorage(), ...seen, ...keys].slice(-500));
      try { localStorage.setItem(storageKey(), JSON.stringify([...seen])); } catch (error) {}
      render(updateList);
    }

    function render(updateList = true) {
      const unread = items.filter(item => !seen.has(item.key)).length;
      badge.hidden = !unread;
      badge.textContent = unread > 99 ? "99+" : String(unread);
      button.setAttribute("aria-label", unread ? "Уведомления, непрочитанных: " + unread : "Уведомления");
      if (panel.hidden) return;
      markAll.hidden = !unread;
      if (!updateList) return;
      status.textContent = failed ? "Часть уведомлений недоступна. Попробуй открыть список снова."
        : !loaded ? "Загрузка…" : !items.length ? "Здесь пока тихо" : "";
      status.hidden = !status.textContent;

      const activeKey = list.contains(document.activeElement) && document.activeElement.dataset.key;
      const links = items.map(item => {
        const li = document.createElement("li");
        const link = document.createElement("a");
        link.href = item.href;
        link.dataset.key = item.key;
        link.classList.toggle("unread", !seen.has(item.key));
        const title = document.createElement("strong");
        title.textContent = item.label;
        const detail = document.createElement("span");
        detail.textContent = item.detail;
        const date = document.createElement("time");
        if (Number.isFinite(Date.parse(item.date))) {
          date.dateTime = item.date;
          date.textContent = dateFormat.format(new Date(item.date));
        }
        link.append(title, detail, date);
        link.addEventListener("click", () => {
          setRead([item.key], false);
          link.classList.remove("unread");
        });
        li.appendChild(link);
        return li;
      });
      list.replaceChildren(...links);
      if (activeKey) {
        const active = links.find(li => li.firstChild.dataset.key === activeKey);
        (active ? active.firstChild : panel).focus({ preventScroll: true });
      }
    }

    function close(restoreFocus) {
      if (panel.hidden) return;
      panel.hidden = true;
      button.setAttribute("aria-expanded", "false");
      if (restoreFocus) button.focus();
    }

    async function refresh() {
      if (!uid || request || document.hidden) return;
      const viewer = uid;
      const since = new Date(Date.now() - historyDays * day).toISOString();
      const pending = Promise.allSettled([
        friendRequests(client, viewer),
        friendPosts(client, viewer, since),
        diaryComments(client, viewer, since),
        gossipComments(client, viewer, since)
      ]);
      request = pending;
      const results = await pending;
      if (request !== pending) return;
      request = undefined;
      failed = results.some(result => result.status === "rejected");
      items = results.flatMap(result => result.status === "fulfilled" ? result.value : [])
        .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
      loaded = true;
      render();
    }

    function setUser(nextUid) {
      if (uid === nextUid) return;
      close(false);
      clearInterval(timer);
      uid = nextUid;
      request = undefined;
      items = [];
      seen = uid ? new Set(readStorage()) : new Set();
      loaded = failed = false;
      button.hidden = !uid;
      account.classList.toggle("has-notifications", !!uid);
      render();
      if (uid) {
        refresh();
        timer = setInterval(refresh, 60000);
      }
    }

    button.addEventListener("click", () => {
      if (!panel.hidden) { close(true); return; }
      panel.hidden = false;
      button.setAttribute("aria-expanded", "true");
      render();
      panel.focus();
      refresh();
    });
    panel.querySelector(".kq-notification-close").addEventListener("click", () => close(true));
    markAll.addEventListener("click", () => {
      setRead(items.map(item => item.key));
      panel.focus();
    });
    document.addEventListener("click", event => {
      if (!button.contains(event.target) && !panel.contains(event.target)) close(false);
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !panel.hidden) close(true);
    });
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("storage", event => {
      if (uid && event.key === storageKey()) {
        seen = new Set(readStorage());
        render();
      }
    });

    mounted = { setUser, refresh };
    return mounted;
  }

  window.KinqsyNotifications = { mount, refresh: () => mounted && mounted.refresh() };
})();
