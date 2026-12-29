const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const player = readFileSync(join(__dirname, "..", "kinqsy-player.js"), "utf8");
const core = readFileSync(join(__dirname, "..", "kinqsy-core.js"), "utf8");
function redirectedTo(search, hash) {
  let destination;
  const window = {};
  window.top = window;
  const location = { pathname: "/about.html", search, hash, replace(url) { destination = url; } };
  vm.runInNewContext(player, { window, location, URLSearchParams });
  return destination;
}
test("email recovery callbacks remain on their landing page", () => {
  assert.equal(redirectedTo("", "#access_token=fixture&type=recovery"), undefined);
  assert.equal(redirectedTo("?code=fixture", ""), undefined);
  assert.equal(redirectedTo("", "#error=access_denied"), undefined);
});
test("ordinary profile navigation still enters the player shell", () => {
  assert.equal(redirectedTo("?u=me", ""), "kinqsy-keep.html?p=about.html%3Fu%3Dme");
});

test("the player shell preserves the invitation from the shared URL", () => {
  assert.equal(redirectedTo("?u=me&invite=KQ-ABC234", ""),
    "kinqsy-keep.html?p=about.html%3Fu%3Dme%26invite%3DKQ-ABC234");
});

async function authFixture({ search = "", hash = "", session = null, framed = false } = {}) {
  const elements = new Map();
  const navigations = [];
  const document = {
    getElementById(id) {
      if (id.startsWith("nav-") || id === "admin-star" || id === "auth-logout") return null;
      if (!elements.has(id)) elements.set(id, {
        value: "", style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}
      });
      return elements.get(id);
    },
    documentElement: { classList: { remove() {} } }
  };
  const location = {
    search, hash, pathname: "/about.html", origin: "https://kinqsy.lol",
    replace: path => navigations.push(path)
  };
  const profileQuery = {
    select() { return this; }, update() { return this; }, eq() { return this; },
    maybeSingle: async () => ({ data: { id: "fixture", friend_code: "KQ-XYZ234" } })
  };
  const window = {
    __kinqsy_sb: {
      auth: {
        getSession: async () => ({ data: { session } }),
        signUp: async () => ({ data: { session: null } }),
        verifyOtp: async () => ({ data: { session: { user: { id: "fixture" } } } }),
        signInWithPassword: async () => ({ data: { user: { id: "fixture" } } })
      },
      from: () => profileQuery
    },
    KQAuthCaptcha: { cancel() {}, run: (_, request) => request({}) }
  };
  window.top = framed ? { postMessage: message => navigations.push(message.path) } : window;
  const localStorage = { getItem: () => "fixture" };
  vm.runInNewContext(core, { window, document, location, URLSearchParams, localStorage, navigator: {} });
  window.Kinqsy.init({ skipDefaultStar: true });
  await new Promise(resolve => setImmediate(resolve));
  const element = id => document.getElementById(id);
  element("auth-email").value = "invitee@example.test";
  element("auth-password").value = "Example123!";
  return { element, navigations, submit: () => element("auth-submit").onclick({ preventDefault() {} }) };
}

test("an invited guest can register and continue to the friendship request after entering the email code", async () => {
  const fixture = await authFixture({ search: "?u=me&invite=kq-abc234", framed: true });
  assert.equal(fixture.element("auth-title").textContent, "регистрация");
  await fixture.submit();
  assert.equal(fixture.element("auth-title").textContent, "код из письма");
  assert.deepEqual(fixture.navigations, []);
  fixture.element("auth-code").value = "123456";
  await fixture.submit();
  assert.deepEqual(fixture.navigations, ["about.html?u=me&invite=KQ-ABC234"]);
});

test("an invited guest with an existing account can sign in and continue to the friendship request", async () => {
  const fixture = await authFixture({ search: "?u=me&invite=KQ-ABC234" });
  fixture.element("mode-login").onclick({ preventDefault() {} });
  await fixture.submit();
  assert.deepEqual(fixture.navigations, ["about.html?u=me&invite=KQ-ABC234"]);
});

test("the signup email callback restores the invitation on another device", async () => {
  const session = { user: { id: "fixture", user_metadata: { diary_onboarding: true, friend_invite: "KQ-ABC234" } } };
  const callback = await authFixture({ hash: "#access_token=fixture&type=signup", session });
  assert.deepEqual(callback.navigations, ["about.html?u=me&invite=KQ-ABC234"]);
  const recovery = await authFixture({ hash: "#access_token=fixture&type=recovery", session });
  assert.deepEqual(recovery.navigations, []);
  assert.equal(recovery.element("auth-title").textContent, "новый пароль");
});

test("a malformed invitation is not used as a login destination", async () => {
  const fixture = await authFixture({ search: "?u=me&invite=https%3A%2F%2Fexample.test" });
  assert.equal(fixture.element("auth-title").textContent, "вход");
  assert.deepEqual(fixture.navigations, []);
});
