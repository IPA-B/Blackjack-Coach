# Blackjack Trainer

A single-deck blackjack practice table with a coach that helps you decide when to hit, stand, double, or split.

[Play Blackjack Trainer on GitHub Pages](https://ipa-b.github.io/Blackjack-Coach/)

## Play

Open [index.html](index.html) directly in your browser. The first round is dealt automatically. Select **Deal** after a round ends to play again with a fresh 52-card deck. Your score carries across rounds and resets when you reload the page.

You can switch training modes during a hand.

- **Beginner** shows the recommended move and estimated net win rate for each legal action before you choose.
- **Intermediate** reviews your move after you choose and shows how it compares with the coach’s recommendation.
- **Expert** hides the coach so you can practice making decisions on your own.

## Table rules

- The dealer draws below 17 and stands on all 17s, including soft 17. Opening blackjacks resolve immediately. Two blackjacks tie.
- A win earns one point, including an opening blackjack. A loss costs one point, and a tie scores zero.
- **Double** on the first two cards of a hand to draw one final card and stand. A doubled win or loss is worth two points.
- **Split** two cards of equal value once per round, including mixed ten-value cards. Play each hand against the same dealer and add their points together. You can double after splitting. Split aces receive one more card each and stand. A split 21 counts as an ordinary 21.

## How to read the coach

The coach aims to maximize expected points. It uses a trained Hi-Lo strategy and estimates expected points from the exposed cards when training evidence is limited.

The displayed **net win rate** is the chance of winning minus the chance of losing per hand. For example, a 50% chance of winning and a 40% chance of losing gives a net win rate of +10%. Hit and Double can show the same rate while Double earns more expected points because it doubles the score at stake.

## Development

The browser loads the included strategy table directly. For development, run these Node.js commands from the project root.

| Task | Command |
| --- | --- |
| Run the strategy tests | `node --test tests/strategy.test.cjs` |
| Play 100 rounds using the coach’s moves and a repeatable seed | `node tools/simulate.cjs 100 --seed 42` |
| Regenerate [strategy.js](strategy.js) from 3.5 million training rounds | `node tools/train-strategy.cjs` |

The simulator prints the final score and saves one JSON record per round in `tools/simulate-history/`. To choose the output file, pass `--history` followed by a new file path in an existing directory.

## License

This project is licensed under the [MIT License](LICENSE).
