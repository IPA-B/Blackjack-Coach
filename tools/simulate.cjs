"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { randomInt } = require("node:crypto");
const { parseArgs } = require("node:util");

const usage = `node tools/simulate.cjs <rounds> [--seed <integer>] [--history <file.jsonl>]
Plays the trainer's first recommended move at each decision.
Each line of history records one round. The default file is tools/simulate-history/blackjack-<seed>-<timestamp>.jsonl.
Use the same seed (0 through 4294967295) to replay the same deals.`;

// Mulberry32, also used by the strategy trainer.
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let n = Math.imul(seed ^ seed >>> 15, 1 | seed);
    n ^= n + Math.imul(n ^ n >>> 7, 61 | n);
    return ((n ^ n >>> 14) >>> 0) / 4294967296;
  };
}

function run(rounds, seed, historyPath) {
  const source = ["strategy.js", "script.js"].map(name =>
    fs.readFileSync(path.join(__dirname, "..", name), "utf8")).join("\n");
  const { newSession, dealRound, shuffledDeck, choose, currentDecision, cardValue } =
    vm.runInThisContext(source + "\n;({ newSession, dealRound, shuffledDeck, choose, currentDecision, cardValue })");
  const random = seededRandom(seed);
  const game = newSession();
  const decisions = new Map();
  const cardName = card => card.rank + card.suit;
  const composition = cards => cards.map(cardValue).sort((a, b) => a - b).join(",");

  function recommendedMove() {
    // Only the upcard, active hand and exposed sibling cards affect advice.
    const sibling = game.hands[1 - game.active];
    const key = [cardValue(game.dealer[0]), composition(game.player),
      sibling ? composition(sibling.cards) : ""].join("/");
    if (!decisions.has(key)) decisions.set(key, currentDecision(game).best[0]);
    return decisions.get(key);
  }

  const file = fs.openSync(historyPath, "wx");
  let buffer = "";
  try {
    while (game.round < rounds) {
      const previousScore = game.score;
      dealRound(game, shuffledDeck(random));
      while (game.phase === "playing") choose(game, recommendedMove());
      const record = {
        round: game.round,
        hands: game.hands.map(hand => hand.cards.map(cardName)),
        dealer: game.dealer.map(cardName),
        actions: game.history.slice(1, -1).map(event => event.title),
        outcome: game.outcome,
        points: game.score - previousScore,
        score: game.score
      };
      buffer += JSON.stringify(record) + "\n";
      if (buffer.length >= 65536) {
        fs.writeFileSync(file, buffer);
        buffer = "";
      }
    }
    fs.writeFileSync(file, buffer);
  } finally {
    fs.closeSync(file);
  }
  console.log(`Rounds: ${game.round}\nFinal score: ${game.score}\nSeed: ${seed}\nHistory: ${historyPath}`);
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { seed: { type: "string" }, history: { type: "string" }, help: { type: "boolean", short: "h" } }
  });
  if (values.help) return console.log(usage);
  const [count] = positionals;
  const rounds = Number(count);
  if (positionals.length !== 1 || !/^\d+$/.test(count) || !Number.isSafeInteger(rounds) || rounds < 1) {
    throw Error("Provide a positive whole number of rounds.\n" + usage);
  }
  const seed = values.seed === undefined ? randomInt(2 ** 32) : Number(values.seed);
  if (values.seed !== undefined && (!/^\d+$/.test(values.seed) || seed > 0xFFFFFFFF)) {
    throw Error("Seed must be an integer from 0 through 4294967295.");
  }
  const historyDir = path.join(__dirname, "simulate-history");
  if (values.history === undefined) fs.mkdirSync(historyDir, { recursive: true });
  const historyPath = path.resolve(values.history ?? path.join(historyDir, `blackjack-${seed}-${Date.now()}.jsonl`));
  run(rounds, seed, historyPath);
}

try {
  main();
} catch (error) {
  console.error(error.code === "EEXIST" ? "History file already exists. Choose a new --history path." : error.message);
  process.exitCode = 1;
}
