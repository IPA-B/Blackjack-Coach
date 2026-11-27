"use strict";

const suits = ["♠", "♥", "♣", "♦"];
const suitNames = ["spades", "hearts", "clubs", "diamonds"];
const ranks = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const actions = ["Hit", "Stand", "Double", "Split"];
const cardValue = card => Math.min(10, ranks.indexOf(card.rank) + 1);
const bestTotal = (low, ace) => low + (ace && low <= 11 ? 10 : 0);

function handValue(cards) {
  const low = cards.reduce((sum, card) => sum + cardValue(card), 0);
  const ace = cards.some(card => card.rank === "A");
  return { low, ace, total: bestTotal(low, ace), soft: ace && low <= 11 };
}

function shuffledDeck(random = Math.random) {
  const deck = suits.flatMap(suit => ranks.map(rank => ({ suit, rank })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// A live decision implies the dealer's opening hand was checked for blackjack.
// Keep the unknown hole in these counts. Marginalize it before each player draw.
function availableActions(cards, alreadySplit) {
  if (cards.length !== 2) return ["Hit", "Stand"];
  const pair = cardValue(cards[0]) === cardValue(cards[1]);
  return pair && !alreadySplit ? actions : ["Hit", "Stand", "Double"];
}

// Hi-Lo counts exposed ranks since this round's shuffle. There are 20 low and
// 20 high cards in one deck, so every possible running count fits in 41 slots.
function hiLoWeight(rank) {
  if (rank === 1 || rank === 10) return -1;
  return rank <= 6 ? 1 : 0;
}

function policyKey(low, ace, up, legalCount, count) {
  const soft = ace && low <= 11;
  const row = ((bestTotal(low, ace) * 10 + up - 1) * 2 + Number(soft)) * 3 + legalCount - 2;
  return row * 41 + count + 20;
}

function policyChoices(points, key) {
  const learned = typeof hiLoPolicy !== "undefined" && hiLoPolicy[key];
  if (!Object.hasOwn(points, learned)) return bestActions(points);
  return Object.keys(points).filter(action => Math.abs(points[action] - points[learned]) < 1e-12);
}

function estimateDecision(player, upcard, otherCards = []) {
  const counts = [0, 4, 4, 4, 4, 4, 4, 4, 4, 4, 16];
  const up = cardValue(upcard);
  const bannedHole = up === 1 ? 10 : up === 10 ? 1 : 0;
  let runningCount = 0;
  for (const card of [...player, ...otherCards, upcard]) {
    const rank = cardValue(card);
    counts[rank]--;
    runningCount += hiLoWeight(rank);
  }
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

  function evaluate(low, ace, left, count) {
    const key = low + "/" + Number(ace) + "/" + counts.slice(1).join(",");
    if (memo.has(key)) return memo.get(key);
    const target = bestTotal(low, ace);
    const holes = left - counts[bannedHole];
    let stand = 0;
    let hit = 0;
    let double = 0;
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
        let forcedStand = -1;
        if (low + rank <= 21) {
          const nextLow = low + rank;
          const nextAce = ace || rank === 1;
          const nextCount = count + hiLoWeight(rank);
          const next = evaluate(nextLow, nextAce, left - 1, nextCount);
          const choices = { Hit: next.Hit, Stand: next.Stand };
          const key = policyKey(nextLow, nextAce, up, 2, nextCount);
          future = next[policyChoices(choices, key)[0]];
          forcedStand = next.Stand;
        }
        hit += probability * future;
        double += probability * forcedStand;
      }
      counts[rank]++;
    }
    const result = { Hit: hit, Stand: stand, Double: double };
    memo.set(key, result);
    return result;
  }

  const { low, ace } = handValue(player);
  const left = 51 - player.length - otherCards.length;
  const values = evaluate(low, ace, left, runningCount);
  const legal = availableActions(player, otherCards.length > 0);
  const rates = { Hit: values.Hit, Stand: values.Stand };
  if (legal.includes("Double")) rates.Double = values.Double;
  const points = { ...rates };
  if (legal.includes("Double")) points.Double *= 2;
  if (legal.includes("Split")) {
    // Estimate either split hand before its sibling's additional cards are known.
    // Both original cards are already excluded from the unseen deck.
    const base = cardValue(player[0]);
    const holes = left - counts[bannedHole];
    let split = 0;
    let splitPoints = 0;
    for (let rank = 1; rank <= 10; rank++) {
      const probability = counts[rank] * (holes - Number(rank !== bannedHole)) / (holes * (left - 1));
      if (!probability) continue;
      counts[rank]--;
      const nextCount = runningCount + hiLoWeight(rank);
      const nextAce = base === 1 || rank === 1;
      const next = evaluate(base + rank, nextAce, left - 1, nextCount);
      const rewards = { ...next, Double: 2 * next.Double };
      const key = policyKey(base + rank, nextAce, up, 3, nextCount);
      const choice = base === 1 ? "Stand" : policyChoices(rewards, key)[0];
      split += probability * next[choice];
      splitPoints += probability * rewards[choice];
      counts[rank]++;
    }
    rates.Split = split;
    points.Split = 2 * splitPoints;
  }
  const key = policyKey(low, ace, up, legal.length, runningCount);
  return { rates, best: policyChoices(points, key), runningCount };
}

function estimateRates(player, upcard, otherCards = []) {
  return estimateDecision(player, upcard, otherCards).rates;
}

function bestActions(rates) {
  const top = Math.max(...Object.values(rates));
  return Object.keys(rates).filter(action => top - rates[action] < 1e-12);
}

function signed(number) {
  return number > 0 ? "+" + number : number < 0 ? "−" + Math.abs(number) : "0";
}

function rateLabels(rates) {
  // Show enough precision to distinguish close alternatives.
  let digits = 0;
  const values = Object.values(rates);
  const rounded = value => Number((100 * value).toFixed(digits));
  while (digits < 8 && values.some((a, i) => values.slice(i + 1).some(b =>
    Math.abs(a - b) > 1e-12 && rounded(a) === rounded(b)))) digits++;
  return Object.fromEntries(Object.keys(rates).map(action => [
    action, signed(Number((100 * rates[action]).toFixed(digits))) + "%"
  ]));
}

function explain(hand, upcard, decision) {
  const { soft, total } = handValue(hand);
  const matchup = (soft ? "soft " : "") + total + " against the dealer’s " + upcard.rank;
  const best = decision.best;
  if (best.length > 1) return "With " + matchup + ", " + best.join(" and ") +
    " have equal estimated point returns.";
  if (best[0] === "Double") return "With " + matchup + ", the strategy favors taking one card for double points.";
  if (best[0] === "Split") return "Against the dealer’s " + upcard.rank + ", starting two hands with " +
    hand[0].rank + " and " + hand[1].rank + " lets both hands contribute to the round score.";
  if (best[0] === "Hit") {
    if (soft) return "With " + matchup + ", your ace can count as 1. Drawing safely gives you a better chance to improve.";
    if (total <= 11) return "With " + matchup + ", you can draw without busting. Hit to improve your total.";
    return "With " + matchup + ", standing leaves a weak total. The chance to improve is worth the risk of busting.";
  }
  if (total >= 17) return "With " + matchup + ", keeping your total gives a better return than drawing another card.";
  return "With " + matchup + ", standing lets the dealer risk busting while you keep your hand in play.";
}

function newSession() {
  return { mode: "Beginner", score: 0, round: 0, phase: "ready", hands: [], active: 0, dealer: [],
    get player() { return this.hands[this.active]?.cards ?? []; },
    history: [], reviews: [], decision: null, showReviews: false, outcome: "" };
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
  game.hands = [{ cards: [deck.pop()], doubled: false }];
  game.active = 0;
  game.dealer = [deck.pop()];
  game.player.push(deck.pop());
  game.dealer.push(deck.pop());
  game.history = [{ title: "Opening deal", detail: "You have " + handValue(game.player).total +
    ". Dealer shows " + game.dealer[0].rank + "." }];
  game.decision = null;
  game.reviews = [];
  game.showReviews = false;
  game.outcome = "";
  const natural = handValue(game.player).total === 21;
  const dealerNatural = handValue(game.dealer).total === 21;
  if (natural && dealerNatural) settle(game, 0, "Tie", "Both hands have blackjack.");
  else if (natural) settle(game, 1, "Blackjack! You win", "Your opening hand is 21.");
  else if (dealerNatural) settle(game, -1, "Dealer wins", "The dealer has blackjack.");
}

function currentDecision(game) {
  const otherCards = game.hands.filter((_, i) => i !== game.active).flatMap(hand => hand.cards);
  return game.decision ??= estimateDecision(game.player, game.dealer[0], otherCards);
}

function finishHands(game) {
  const totals = game.hands.map(hand => handValue(hand.cards).total);
  if (totals.some(total => total <= 21)) {
    while (handValue(game.dealer).total < 17) game.dealer.push(game.deck.pop());
  }
  const dealer = handValue(game.dealer).total;
  let delta = 0;
  const details = game.hands.map((hand, i) => {
    const total = totals[i];
    const result = total > 21 ? -1 : dealer > 21 ? 1 : Math.sign(total - dealer);
    hand.points = result * (hand.doubled ? 2 : 1);
    delta += hand.points;
    const label = game.hands.length > 1 ? "Hand " + (i + 1) : "Your hand";
    return label + " (" + total + ") " + (total > 21 ? "bust" : result > 0 ? "won" : result < 0 ? "lost" : "tied") +
      " for " + signed(hand.points) + ".";
  });
  const outcome = totals.every(total => total > 21) ? "You bust" : delta > 0 ? "You win" : delta < 0 ? "Dealer wins" : "Tie";
  settle(game, delta, outcome, details.join(" ") + (totals.some(total => total <= 21) ? " Dealer finished on " + dealer + "." : ""));
}

function advanceHand(game) {
  if (game.active + 1 === game.hands.length) {
    finishHands(game);
    return;
  }
  game.active++;
  game.player.push(game.deck.pop());
}

function choose(game, action) {
  const split = game.hands.length > 1;
  if (game.phase !== "playing" || !availableActions(game.player, split).includes(action)) return;
  const label = split ? "Hand " + (game.active + 1) + " · " : "";
  if (game.mode === "Intermediate") {
    const decision = currentDecision(game);
    game.reviews.push({ action, rates: decision.rates, best: decision.best, label, total: handValue(game.player).total,
      reason: explain(game.player, game.dealer[0], decision) });
    game.showReviews = true;
  }
  game.decision = null;
  if (action === "Split") {
    const second = game.player.pop();
    game.hands.push({ cards: [second], doubled: false });
    game.player.push(game.deck.pop());
    game.history.push({ title: "Split", detail: "Started two hands with " + game.player[0].rank + " and " + second.rank + "." });
    if (second.rank === "A") {
      advanceHand(game);
      finishHands(game);
    }
    return;
  }
  if (action === "Hit" || action === "Double") {
    const next = game.deck.pop();
    game.player.push(next);
    const total = handValue(game.player).total;
    game.history.push({ title: label + action, detail: "Drew " + next.rank + next.suit + " for a total of " + total + "." });
    if (action === "Double") game.hands[game.active].doubled = true;
    if (total > 21 || action === "Double") advanceHand(game);
    return;
  }
  game.history.push({ title: label + "Stand", detail: "You stood on " + handValue(game.player).total + "." });
  advanceHand(game);
}

function setMode(game, mode) {
  if (game.mode === mode) return;
  game.mode = mode;
  game.showReviews = false;
}

const iconPaths = {
  double: '<path d="m3 7 7 5-7 5m10-10 7 5-7 5"/>',
  split: '<path d="M12 21v-6L4 7m8 8 8-8M4 13V6h7m2 0h7v7"/>',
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
  const { action, rates, reason, total, best } = review;
  const labels = rateLabels(rates);
  const verdict = best.includes(action) ? "Best choice" : best[0] + " was better";
  return '<div class="review"><strong>' + review.label + action + ' on ' + total + ' · ' + verdict +
    '</strong><p>' + reason + '</p><p class="insight">Estimated net win rate<br>' +
    Object.entries(labels).map(([name, rate]) => name + ' ' + rate).join(' · ') + '</p></div>';
}

function renderCoaching(game) {
  const live = game.phase === "playing";
  byId("coach").hidden = byId("rate-rule").hidden = game.mode === "Expert";
  let html = "";
  if (game.mode === "Beginner" && live) {
    const decision = currentDecision(game);
    const { rates, best } = decision;
    const labels = rateLabels(rates);
    html = '<p class="metric">Estimated net win rate</p>' + Object.keys(rates).map(action => {
      const recommended = best.includes(action);
      byId(action.toLowerCase()).classList.toggle("primary", recommended);
      return '<div class="rate-row' + (recommended ? ' best' : '') + '"><b>' + action +
        '</b>' + (recommended ? '<span class="tag">Recommended</span>' : '') +
        '<strong>' + labels[action] + '</strong></div>';
    }).join("") + '<p class="insight">' + explain(game.player, game.dealer[0], decision) + '</p>';
  } else if (game.mode === "Intermediate" && game.showReviews) {
    html = game.reviews.map(reviewHTML).join("");
  } else if (game.mode !== "Expert") {
    html = '<p class="muted">' + (live ? "Choose an action to see your decision review." :
      "Deal another hand to continue practicing.") + '</p>';
  }
  byId("coaching").innerHTML = html;
}

function renderPlayerHands(game) {
  const split = game.hands.length > 1;
  const seats = byId("player-seats");
  seats.classList.toggle("split-hands", split);
  seats.innerHTML = game.hands.map((hand, i) => {
    const active = i === game.active;
    const playing = game.phase === "playing";
    const label = split ? "Hand " + (i + 1) : "Your hand";
    const total = handValue(hand.cards).total;
    let status = "";
    if (split && playing) status = active ? "Your turn" : i > game.active ? "Waiting" : total > 21 ? "Bust" : "Finished";
    if (split && !playing) status = hand.points > 0 ? "Won" : hand.points < 0 ? "Lost" : "Tied";
    if (hand.doubled) status += (status ? " · " : "") + "Doubled";
    return '<section class="seat' + (active && playing && split ? ' active-hand' : '') + '" aria-label="' + label + '">' +
      '<div class="hand-label">' + label + ' <span' + (active ? ' id="player-total"' : '') + '>' + total + '</span></div>' +
      '<div class="hand"' + (active ? ' id="player-hand"' : '') + ' aria-label="' + label + ' cards">' +
      hand.cards.map(cardHTML).join("") + '</div>' + (status ? '<p class="hand-status">' + status + '</p>' : '') + '</section>';
  }).join("");
}

function render(game) {
  const live = game.phase === "playing";
  const legal = live ? availableActions(game.player, game.hands.length > 1) : [];
  document.querySelectorAll("[data-mode]").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.mode === game.mode)));
  byId("score").textContent = "Score: " + signed(game.score);
  byId("round").textContent = "Round " + String(game.round).padStart(2,"0");
  byId("turn").textContent = live ? (game.hands.length > 1 ? "Playing hand " + (game.active + 1) : "Your turn") : game.outcome;
  byId("dealer-total").textContent = live ? handValue([game.dealer[0]]).total + " showing" : handValue(game.dealer).total;
  byId("dealer-hand").innerHTML = game.dealer.map((card, i) => cardHTML(live && i === 1 ? null : card)).join("");
  renderPlayerHands(game);
  byId("deal").disabled = live;
  byId("deal").classList.toggle("primary", !live);
  for (const action of actions) {
    const button = byId(action.toLowerCase());
    button.disabled = !legal.includes(action);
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
    else if (byId(action.toLowerCase()).disabled) byId("hit").focus();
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
