const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const window = {};
vm.runInNewContext(read("kinqsy-core.js"), { window, location: { hash: "" }, URLSearchParams });
const { authError, errorMessage, passwordProblem, passwordRules, UserError } = window.Kinqsy;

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
  assert.doesNotMatch(authError({ message: "Не удалось выполнить запрос: unknown backend failure" }), /[a-z]/i);
});

test("Russian errors cover access, network, uploads, rate limits and browser storage", () => {
  const cases = [
    [{ code: "42501", message: "row-level security violation" }, /прав/],
    [{ code: "42501", message: "authentication required" }, /Войди/],
    [new TypeError("Failed to fetch"), /интернету/],
    [{ statusCode: "413" }, /слишком большой/],
    [{ code: "InvalidMimeType" }, /формат файла/],
    [{ code: "23505" }, /уже существует/],
    [{ name: "QuotaExceededError" }, /закончилось место/],
    [{ code: "P0001", details: "KINQSY_RATE_LIMIT", hint: "retry_after_seconds=12" }, /через 12 с/]
  ];
  for (const [error, expected] of cases) assert.match(errorMessage(error), expected);
});

test("unknown errors use the action fallback and local validation remains specific", () => {
  const fallback = "Не удалось сохранить заметку.";
  assert.equal(errorMessage({ message: "<img src=x> неожиданная ошибка storage" }, fallback), fallback);
  assert.equal(errorMessage(null, fallback), fallback);
  assert.equal(errorMessage(new UserError("Введи название игры."), fallback), "Введи название игры.");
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
