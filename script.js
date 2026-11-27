"use strict";

const suits = ["♠", "♥", "♣", "♦"];
const suitNames = ["spades", "hearts", "clubs", "diamonds"];
const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const actions = ["Hit", "Stand"];
const cardValue = card => Math.min(10, ranks.indexOf(card.rank) + 1);
const bestTotal = (low, ace) => low + (ace && low <= 11 ? 10 : 0);

function handValue(cards) {
  const low = cards.reduce((sum, card) => sum + cardValue(card), 0);
  const ace = cards.some(card => card.rank === "A");
  return { low, ace, total: bestTotal(low, ace), soft: ace && low <= 11 };
}

function shuffledDeck() {
  const deck = suits.flatMap(suit => ranks.map(rank => ({ suit, rank })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// A live decision implies the dealer's opening hand was checked for blackjack.
// Keep the unknown hole in these counts. Marginalize it before each player draw.
function estimateRates(player, upcard) {
  const counts = [0, 4, 4, 4, 4, 4, 4, 4, 4, 4, 16];
  const up = cardValue(upcard);
  const bannedHole = up === 1 ? 10 : up === 10 ? 1 : 0;
  for (const card of [...player, upcard]) counts[cardValue(card)]--;
  const memo = new Map();

  function dealerReturn(low, ace, left, target) {
    const total = bestTotal(low, ace);
    if (total > 21) return 1;
    if (total >= 17) return Math.sign(target - total);
    let value = 0;
    for (let rank = 1; rank <= 10; rank++) {
      const n = counts[rank];
      if (!n) continue;
      counts[rank]--;
      value += n * dealerReturn(low + rank, ace || rank === 1, left - 1, target);
      counts[rank]++;
    }
    return value / left;
  }

  function evaluate(low, ace, left) {
    const key = counts.slice(1).join(",");
    if (memo.has(key)) return memo.get(key);
    const target = bestTotal(low, ace);
    const holes = left - counts[bannedHole];
    let stand = 0;
    let hit = 0;
    for (let rank = 1; rank <= 10; rank++) {
      const n = counts[rank];
      if (!n) continue;
      const eligible = rank !== bannedHole;
      counts[rank]--;
      if (eligible) {
        stand += n / holes * dealerReturn(up + rank, up === 1 || rank === 1, left - 1, target);
      }
      const probability = n * (holes - Number(eligible)) / (holes * (left - 1));
      if (probability > 0) {
        let future = -1;
        if (low + rank <= 21) {
          const next = evaluate(low + rank, ace || rank === 1, left - 1);
          future = Math.max(next.Hit, next.Stand);
        }
        hit += probability * future;
      }
      counts[rank]++;
    }
    const result = { Hit: hit, Stand: stand };
    memo.set(key, result);
    return result;
  }

  const { low, ace } = handValue(player);
  return evaluate(low, ace, 51 - player.length);
}

function bestActions(rates) {
  const top = Math.max(rates.Hit, rates.Stand);
  return actions.filter(action => top - rates[action] < 1e-12);
}

function signed(number) {
  return number > 0 ? "+" + number : number < 0 ? "−" + Math.abs(number) : "0";
}

function rateLabels(rates) {
  // Show enough precision to distinguish close alternatives.
  let digits = 0;
  while (digits < 8 && bestActions(rates).length === 1 &&
    Number((100 * rates.Hit).toFixed(digits)) === Number((100 * rates.Stand).toFixed(digits))) digits++;
  return Object.fromEntries(actions.map(action => [
    action, signed(Number((100 * rates[action]).toFixed(digits))) + "%"
  ]));
}

function explain(hand, upcard, rates) {
  const { soft, total } = handValue(hand);
  const matchup = (soft ? "soft " : "") + total + " against the dealer’s " + upcard.rank;
  const best = bestActions(rates);
  if (best.length === 2) return "With " + matchup + ", Hit and Stand give the same estimated net win rate.";
  if (best[0] === "Hit") {
    if (soft) return "With " + matchup + ", your ace can count as 1. Drawing safely gives you a better chance to improve.";
    if (total <= 11) return "With " + matchup + ", you can draw without busting. Hit to improve your total.";
    return "With " + matchup + ", standing leaves a weak total. The chance to improve is worth the risk of busting.";
  }
  if (total >= 17) return "With " + matchup + ", keeping your total gives a better return than drawing another card.";
  return "With " + matchup + ", standing lets the dealer risk busting while you keep your hand in play.";
}

function newSession() {
  return { mode: "Beginner", score: 0, round: 0, phase: "ready", player: [], dealer: [],
    history: [], reviews: [], rates: null, showReviews: false, outcome: "" };
}

function settle(game, delta, outcome, detail) {
  if (game.phase !== "playing") return;
  game.phase = "finished";
  game.score += delta;
  game.outcome = outcome;
  game.history.push({ title: outcome, detail });
}

function dealRound(game, deck = shuffledDeck()) {
  if (game.phase === "playing") return;
  game.round++;
  game.phase = "playing";
  game.deck = deck;
  game.player = [deck.pop()];
  game.dealer = [deck.pop()];
  game.player.push(deck.pop());
  game.dealer.push(deck.pop());
  game.history = [{ title: "Opening deal", detail: "You have " + handValue(game.player).total +
    ". Dealer shows " + game.dealer[0].rank + "." }];
  game.rates = null;
  game.reviews = [];
  game.showReviews = false;
  game.outcome = "";
  const natural = handValue(game.player).total === 21;
  const dealerNatural = handValue(game.dealer).total === 21;
  if (natural && dealerNatural) settle(game, 0, "Tie", "Both hands have blackjack.");
  else if (natural) settle(game, 1, "Blackjack! You win", "Your opening hand is 21.");
  else if (dealerNatural) settle(game, -1, "Dealer wins", "The dealer has blackjack.");
}

function currentRates(game) {
  return game.rates ??= estimateRates(game.player, game.dealer[0]);
}

function choose(game, action) {
  if (game.phase !== "playing" || !actions.includes(action)) return;
  if (game.mode === "Intermediate") {
    const rates = currentRates(game);
    game.reviews.push({ action, rates, total: handValue(game.player).total,
      reason: explain(game.player, game.dealer[0], rates) });
    game.showReviews = true;
  }
  game.rates = null;
  if (action === "Hit") {
    const next = game.deck.pop();
    game.player.push(next);
    const total = handValue(game.player).total;
    game.history.push({ title: "Hit", detail: "Drew " + next.rank + next.suit + " for a total of " + total + "." });
    if (total > 21) settle(game, -1, "You bust", "Your hand went over 21. Dealer wins.");
    return;
  }
  const playerTotal = handValue(game.player).total;
  game.history.push({ title: "Stand", detail: "You stood on " + playerTotal + "." });
  while (handValue(game.dealer).total < 17) game.dealer.push(game.deck.pop());
  const dealerTotal = handValue(game.dealer).total;
  const delta = dealerTotal > 21 ? 1 : Math.sign(playerTotal - dealerTotal);
  const detail = dealerTotal > 21 ? "Dealer busts with " + dealerTotal + "." :
    "Your " + playerTotal + " against the dealer’s " + dealerTotal + ".";
  settle(game, delta, delta > 0 ? "You win" : delta < 0 ? "Dealer wins" : "Tie", detail);
}

function setMode(game, mode) {
  if (game.mode === mode) return;
  game.mode = mode;
  game.showReviews = false;
}

const iconPaths = {
  bulb: '<path d="M9 18h6m-5 3h4M8 14a7 7 0 1 1 8 0c-1.1.9-1.5 1.7-1.5 2.5h-5c0-.8-.4-1.6-1.5-2.5Z"/>',
  history: '<path d="M3 11a9 9 0 1 1 2.6 7M3 5v6h6m3-4v5l3 2"/>',
  book: '<path d="M12 6C8 3 4 4 2 5v14c3-1.5 7-1.5 10 1 3-2.5 7-2.5 10-1V5c-2-1-6-2-10 1Zm0 0v14"/>',
  cards: '<rect x="8" y="5" width="12" height="16" rx="2"/><path d="m6 17-2-13a1 1 0 0 1 1-1l10-1m-1 8-2 3 2 3 2-3Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  hand: '<path d="M7 13V6a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v8c0 4-2.5 7-7 7-2.5 0-4-1-6-4l-3-4c-1-2 1-3 2-2l2 2Z"/>'
};
const byId = id => document.getElementById(id);
function icon(name, size = 17) {
  return '<svg aria-hidden="true" class="icon" width="' + size + '" height="' + size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' +
    iconPaths[name] + '</svg>';
}

const pipPositions = {
  2:[[50,8],[50,92]], 3:[[50,8],[50,50],[50,92]],
  4:[[12,8],[88,8],[12,92],[88,92]],
  6:[[12,8],[88,8],[12,50],[88,50],[12,92],[88,92]],
  9:[[12,6],[88,6],[12,35],[88,35],[50,50],[12,65],[88,65],[12,94],[88,94]]
};
pipPositions[5] = [...pipPositions[4],[50,50]];
pipPositions[7] = [...pipPositions[6],[50,29]];
pipPositions[8] = [...pipPositions[7],[50,71]];
pipPositions[10] = [...pipPositions[9].filter(([x]) => x !== 50),[50,20],[50,80]];

function cardHTML(card) {
  if (!card) return '<div class="card back" role="img" aria-label="Face-down dealer card"><span aria-hidden="true"><em>♠</em></span></div>';
  const { rank, suit } = card;
  const isRed = suit === "♥" || suit === "♦";
  const corner = rank + '<small>' + suit + '</small>';
  const pips = pipPositions[rank];
  const art = pips ? '<div class="pips">' + pips.map(([x,y]) =>
    '<span class="pip' + (y > 50 ? ' invert' : '') + '" style="left:' + x + '%;top:' + y + '%">' + suit + '</span>'
  ).join("") + '</div>' : '<div class="face-art">' + (rank === "A" ? '' : '<small>♛</small>') + suit + '</div>';
  return '<div role="img" aria-label="' + rank + ' of ' + suitNames[suits.indexOf(suit)] + '" class="card' +
    (isRed ? ' red' : '') + (rank === "A" ? ' ace' : '') + '"><span class="corner">' + corner +
    '</span>' + art + '<span class="corner bottom">' + corner + '</span></div>';
}

function reviewHTML(review) {
  const { action, rates, reason, total } = review;
  const best = bestActions(rates);
  const labels = rateLabels(rates);
  const verdict = best.includes(action) ? "Best choice" : best[0] + " was better";
  return '<div class="review"><strong>' + action + ' on ' + total + ' · ' + verdict +
    '</strong><p>' + reason + '</p><p class="insight">Estimated net win rate<br>Hit ' +
    labels.Hit + ' · Stand ' + labels.Stand + '</p></div>';
}

function renderCoaching(game) {
  const live = game.phase === "playing";
  byId("coach").hidden = byId("rate-rule").hidden = game.mode === "Expert";
  let html = "";
  if (game.mode === "Beginner" && live) {
    const rates = currentRates(game);
    const best = bestActions(rates);
    const labels = rateLabels(rates);
    html = '<p class="metric">Estimated net win rate</p>' + actions.map(action => {
      const recommended = best.includes(action);
      byId(action.toLowerCase()).classList.toggle("primary", recommended);
      return '<div class="rate-row' + (recommended ? ' best' : '') + '"><b>' + action +
        '</b>' + (recommended ? '<span class="tag">Recommended</span>' : '') +
        '<strong>' + labels[action] + '</strong></div>';
    }).join("") + '<p class="insight">' + explain(game.player, game.dealer[0], rates) + '</p>';
  } else if (game.mode === "Intermediate" && game.showReviews) {
    html = game.reviews.map(reviewHTML).join("");
  } else if (game.mode !== "Expert") {
    html = '<p class="muted">' + (live ? "Choose Hit or Stand to see your decision review." :
      "Deal another hand to continue practicing.") + '</p>';
  }
  byId("coaching").innerHTML = html;
}

function render(game) {
  const live = game.phase === "playing";
  document.querySelectorAll("[data-mode]").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.mode === game.mode)));
  byId("score").textContent = "Score: " + signed(game.score);
  byId("round").textContent = "Round " + String(game.round).padStart(2,"0");
  byId("turn").textContent = live ? "Your turn" : game.outcome;
  byId("dealer-total").textContent = live ? handValue([game.dealer[0]]).total + " showing" : handValue(game.dealer).total;
  byId("player-total").textContent = handValue(game.player).total;
  byId("dealer-hand").innerHTML = game.dealer.map((card, i) => cardHTML(live && i === 1 ? null : card)).join("");
  byId("player-hand").innerHTML = game.player.map(cardHTML).join("");
  byId("deal").disabled = live;
  byId("deal").classList.toggle("primary", !live);
  for (const action of actions) {
    const button = byId(action.toLowerCase());
    button.disabled = !live;
    button.classList.remove("primary");
  }
  renderCoaching(game);
  byId("history").innerHTML = game.history.map(event => '<li><strong>' + event.title +
    '</strong><small>' + event.detail + '</small></li>').join("");
}

function startTrainer() {
  const game = newSession();
  document.querySelectorAll("[data-icon]").forEach(el => { el.outerHTML = icon(el.dataset.icon); });
  document.querySelectorAll("[data-mode]").forEach(button => button.addEventListener("click", () => {
    setMode(game, button.dataset.mode);
    render(game);
  }));
  actions.forEach(action => byId(action.toLowerCase()).addEventListener("click", () => {
    choose(game, action);
    render(game);
    if (game.phase === "finished") byId("deal").focus();
  }));
  byId("deal").addEventListener("click", () => {
    dealRound(game);
    render(game);
    if (game.phase === "playing") byId("hit").focus();
  });
  byId("open-rules").addEventListener("click", () => byId("rules").showModal());
  byId("close-rules").addEventListener("click", () => byId("rules").close());
  dealRound(game);
  render(game);
}
if (typeof document !== "undefined") startTrainer();
