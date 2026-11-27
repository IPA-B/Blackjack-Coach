"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = ["strategy.js", "script.js"].map(name =>
  fs.readFileSync(path.join(__dirname, "..", name), "utf8")).join("\n");
const { estimateDecision, policyKey, hiLoPolicy, currentDecision, newSession, dealRound, choose } =
  vm.runInThisContext(source + "\n;({estimateDecision, policyKey, hiLoPolicy, currentDecision, newSession, dealRound, choose})");
const card = rank => ({ rank, suit: "♣" });
const cards = (...ranks) => ranks.map(card);

test("the trained decision for 11 against 6 doubles a favorable point return", () => {
  const decision = estimateDecision(cards("5", "6"), card("6"));
  assert.equal(decision.runningCount, 3);
  assert.equal(hiLoPolicy[policyKey(11, false, 6, 3, 3)], "Double");
  assert.deepEqual(decision.best, ["Double"]);
  assert.ok(Math.abs(decision.rates.Double - decision.rates.Hit) < 1e-12);
  assert.ok(decision.rates.Double > 0);
});

test("an unfavorable hand can favor Hit even when Double has the same net win rate", () => {
  const decision = estimateDecision(cards("10", "6"), card("10"));
  assert.ok(decision.rates.Hit < 0);
  assert.ok(Math.abs(decision.rates.Double - decision.rates.Hit) < 1e-12);
  assert.deepEqual(decision.best, ["Hit"]);
});

test("visible sibling draws can change the play on 16 against 10", () => {
  const decide = others => estimateDecision(cards("8", "8"), card("10"), others);
  const low = decide(cards("8", "10"));
  const high = decide(cards("8", "2", "2", "2"));
  assert.equal(low.runningCount, -2);
  assert.equal(high.runningCount, 2);
  assert.deepEqual(low.best, ["Hit"]);
  assert.deepEqual(high.best, ["Stand"]);
  assert.equal(high.rates.Split, undefined);
});

test("split rates follow the recommended legal continuation on each drawn rank", () => {
  // 8 + 8 against 6 allows every hole rank, so the next draw has 49 possibilities.
  const pair = cards("8", "8");
  const up = card("6");
  let mean = 0;
  for (let rank = 1; rank <= 10; rank++) {
    const available = rank === 10 ? 16 : rank === 8 ? 2 : rank === 6 ? 3 : 4;
    const draw = card(rank === 1 ? "A" : String(rank));
    const branch = estimateDecision([pair[0], draw], up, [pair[1]]);
    mean += available / 49 * branch.rates[branch.best[0]];
  }
  const decision = estimateDecision(pair, up);
  assert.deepEqual(decision.best, ["Split"]);
  assert.ok(Math.abs(mean - decision.rates.Split) < 1e-12);
});

test("hidden information cannot change advice or the saved Intermediate verdict", () => {
  const game = newSession();
  dealRound(game, cards("5", "6", "6", "9", "K", "J").reverse());
  const before = currentDecision(game);
  game.dealer[1] = card("8");
  game.deck.reverse();
  game.decision = null;
  assert.deepEqual(currentDecision(game), before);
  game.mode = "Intermediate";
  choose(game, "Hit");
  assert.deepEqual(game.reviews[0].best, ["Double"]);
  assert.deepEqual(game.reviews[0].rates, before.rates);
  assert.equal(currentDecision(game).rates.Double, undefined);
});
