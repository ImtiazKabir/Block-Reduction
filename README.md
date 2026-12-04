# Block Diagram Reduction Trainer

An interactive learning tool for **block diagram reduction** in control systems.
Students build a block diagram from input **R** to output **C** (or pick one of the presets), then reduce it to a single block, either by applying the transformation rules themselves or by watching the computer follow the class algorithm step by step. Every step highlights the rule and the components involved, and animates the change.

## Features

- **Build** any diagram: blocks (G, H1, K, 1/G …), adders with +/− inputs, take-off points. Left-drag moves parts and wires, right-drag draws a wire (from a part or from the middle of a wire), double-click renames a block, and dropping a new part onto a wire inserts it. Pan and zoom freely (wheel, drag empty space, Fit).
- **17 presets**, from a simple feedback loop to overlapping loops that need take-off point or adder shifting, plus hand-drawn problems kept with their own layout (`src/presets/files/`).
- **10 transformation rules**. Pick a rule, click the components, press *Apply*. If the rule doesn't fit, you get a specific explanation of why.
  1. Closed-loop (feedback) system: G/(1 ± GH)
  2. Blocks in series: gains multiply
  3. Blocks in parallel: gains add (with sign)
  4. Shifting a take-off point before a block
  5. Shifting a take-off point after a block
  6. Shifting a take-off point before an adder
  7. Shifting a take-off point after an adder
  8. Rearrangement of adders
  9. Shifting an adder before a block
  10. Shifting an adder after a block
- **Rule demos**: every rule has a **▶ Demo** button that opens a looping animation of just that rule on a minimal textbook diagram (before → rule in action → transforming → result), with its statement and worked step.
- **Hint / Auto step / Auto play** follow the algorithm taught in class: series → parallel → feedback, then shift take-off points or adders when stuck. A breadth-first search picks the shortest sequence of shifts that unlocks the next reduction.
- **Auto-tidy** (header checkbox, off by default): after each step is shown as the rule leaves it, the diagram is tidied into a textbook layout one part at a time. With it off, students arrange the diagram themselves; **Tidy now** is always available.
- **Animations** run in three phases: the components in action glow orange, the diagram morphs, and new components glow green.
- **Solution PDF**: download a worked solution containing the question, every transformation (before/after diagrams with highlights, explanation and symbolic working), and the final transfer function and impulse response. It uses the student's own steps if they finished the reduction, otherwise the computer's. All text, formulas and diagram labels are real, selectable PDF text and the diagrams are vector graphics. B&W mode carries over to the PDF.
- **Answer check**: an independent symbolic solver computes C/R and confirms the final block.
- **Save / Open** in the browser, **Export / Import** `.json` files, and **Share link**, which encodes the circuit in the URL.

## Development

```bash
npm install
npm run dev     # http://localhost:5173
npm test        # algebra, every rule preserves C/R, auto-solver solves all presets
npm run build   # static site in dist/
```

## Deploying to GitHub Pages

1. Push this folder to a GitHub repository (branch `main`).
2. In the repository, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. The workflow in `.github/workflows/deploy.yml` tests, builds and publishes the site on every push to `main`.


The build uses relative asset paths (`base: './'`), so it works at `https://<user>.github.io/<repo>/` with no configuration.

## How it works

| Path | Purpose |
|---|---|
| `src/model/algebra.ts` | Symbolic rational functions in factored form (cancels G·1/G, prints textbook fractions, KaTeX) |
| `src/model/graph.ts` | Diagram model (R, C, blocks, adders, take-off points, signed wires) and serialization |
| `src/model/solve.ts` | Independent C/R solver (Gaussian elimination over the adder signals) |
| `src/model/layout.ts` | Automatic textbook layout: main path, feed-forward above, feedback below |
| `src/model/geometry.ts` | Node sizes, ports and orthogonal wire routing |
| `src/rules/` | The 10 rules: matching, descriptive refusals, and the transformation |
| `src/solver/auto.ts` | The class algorithm, with a shortest-shift search |
| `src/pdf/` | Worked-solution PDF: a small TeX-like math typesetter, vector diagram drawing, document layout |
| `src/ui/` | Canvas, animation frames, panels, editor operations, storage |
