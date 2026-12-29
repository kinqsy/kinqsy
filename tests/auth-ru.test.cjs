const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const window = {};
vm.runInNewContext(read("kinqsy-core.js"), { window, location: { hash: "" }, URLSearchParams });
const { authError, passwordProblem, passwordRules } = window.Kinqsy;

test("signup identifies missing password characters", () => {
  assert.match(passwordProblem("123456"), /маленькую.*большую.*спецсимвол/);
  assert.match(passwordProblem("Абв123!"), /латинскую/);
  assert.match(passwordProblem("Ab1!"), /6/);
  assert.match(passwordProblem("Abcdef!"), /цифру/);
  assert.equal(passwordProblem("Abcd1?"), "");
});

test("Russian auth errors never display the raw server response", () => {
  assert.equal(authError({ message: "Password should contain at least one character of each: abc" }), passwordRules);
  assert.match(authError({ code: "invalid_credentials" }), /Неверная/);
  assert.match(authError({ code: "email_not_confirmed" }), /Подтверди/);
  assert.match(authError({ message: "Unknown backend failure" }), /^[А-Я][^a-z]+$/i);
});

test("all signup forms show rules and validate before signup", () => {
  for (const file of ["kinqsy-core.js", "about.html", "notes.html", "quotes.html"]) {
    const source = read(file);
    const before = source.slice(0, source.indexOf("sb.auth.signUp("));
    assert.match(before, /passwordRules/);
    assert.match(before, /passwordProblem\(password\)/);
    assert.match(source.slice(before.length, before.length + 600), /authError\(/);
  }
});
