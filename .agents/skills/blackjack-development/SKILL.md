---
name: blackjack-development
description: Maintain the local Blackjack trainer and verify its single-deck rules, decision estimates, coaching modes, and browser interface.
---

# Blackjack development

Open the workspace's `index.html` directly in a browser. The three application files use relative paths and browser APIs. Reloading starts a session at zero and deals the opening round. Each Deal shuffles a full deck.

## Implementation map

- Edit structure, accessible control names, and the rules dialog in `index.html`. Edit the felt, card pips, responsive layout, focus rings, and sticky header in `styles.css`.
- In `script.js`, `handValue` promotes one ace whenever doing so keeps the hand at or below 21. `dealRound` resolves naturals, `choose` handles Hit, Stand, Double, and Split, and `settle` posts the score once. A Hit to 21 keeps the decision open. Double and split aces automatically stand after their one draw.
- `estimateRates(player, upcard, otherCards)` starts with full rank counts minus exposed cards. An ongoing round rules out a dealer natural. For each possible hole card, the dealer draws without replacement and stands on soft 17. Stand returns the weighted win/loss/tie value. Hit weights each possible draw by its probability after reserving the unseen hole and uses the better continuation on every surviving branch. Double weights the same draw with a forced stand. Split estimates the net win rate per new hand with both originals removed, before additional sibling cards are observed. During play, otherCards includes every exposed sibling card. Multipliers change the session score only. Its memo is local to the decision. Keep the real dealer hole and live deck outside this interface.
- `bestActions` compares unrounded values. `rateLabels` handles signs and display precision. `explain` uses the visible matchup. `choose` saves the Intermediate review before drawing or settling. `setMode` changes presentation while preserving the active round. `renderCoaching` selects the current advice or committed reviews. The factual event log is visible in every mode.
- Use game.hands for ordered hands and game.active for the current index. game.player reads the active cards. availableActions supplies legal moves. advanceHand deals the second split hand its next card when its turn starts. finishHands plays the dealer once and passes the combined points to settle. A doubled win or loss counts twice. Split equal values once, including mixed ten-value cards. Split aces each get one draw.
- For deterministic checks use a separate session from `newSession()` and pass a fixture deck to `dealRound(game, deck)`. Cards are objects with rank and suit strings. The last array entry is drawn first. Opening draws alternate player, dealer, player, dealer. The classic script's functions are available in the browser console.

## Verification checklist

- [ ] Verify A+A+9 totals 21, A+6+10 totals 17, and face cards count as 10.
- [ ] Check player-only and dealer-only opening blackjacks and simultaneous blackjacks. Expect score changes of +1, -1, and 0. Reveal the dealer and enable Deal after each result.
- [ ] Hit to bust. Check a dealer bust, a tie after Stand, and a dealer standing on soft 17. Hit to a non-opening 21 and confirm both actions stay legal.
- [ ] During play check that Deal is disabled and only the upcard's total is visible. After settlement try repeated actions and mode changes. The score should change exactly once. Deal again and check the score carries over, the deck is fresh, and the current-round history resets.
- [ ] Check signed positive, zero, and negative values with `rateLabels({Hit: 0.12, Stand: 0})` and a negative fixture. Verify that equal estimates qualify both actions. With 10+6 against 10, expect Hit near -51% and Stand near -54%, with Hit and Double both best by net win rate.
- [ ] Change only the hidden card to another legal hole, clear the cached rates, and compare both estimates and the recommendation. Reorder the upcoming deck and repeat.
- [ ] Switch Beginner to Expert to Intermediate during a decision. Check the hands, deck order, turn, and score. Coaching should vanish in Expert. Intermediate should first show a review after the next choice. Switch into Beginner on a pending decision and check its current advice immediately.
- [ ] Try Intermediate Hit on 10+6 against 10 with a ten next. Confirm the review credits Hit using the pre-bust hand. Check a suboptimal action names the better choice and shows both rates. Review multiple choices in one round and switch into Expert after a review.
- [ ] Open the file at desktop and phone widths. Check the header while scrolling, card readability, keyboard operation and visible focus. Open Table rules with the keyboard and dismiss it with Escape.

- [ ] Double on an initial two-card hand and after splitting. Verify one draw, automatic stand, and +2, -2, or 0. After Hit, verify Double and Split are disabled. A rejected action must preserve deck order, reviews, and score.
- [ ] Split equal values once. Check both hands stay visible, play passes to the second hand after a stand, bust, or double, and the dealer plays only after both hands finish. Check a win and loss offset, a doubled result combines correctly, and a new deal clears both hands. Split aces receive one card each and a split 21 is an ordinary hand.
- [ ] Compare coaching before and after switching modes on each split hand. Check the Split rate beats holding 8+8 against 10, Double ties Hit on 5+6 against 6, and a review keeps the chosen hand and its original legal alternatives. Change a hidden card and compare rates, then change an exposed sibling card and check the estimate uses it.
