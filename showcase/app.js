// Ace Royale Engine showcase. Loads the engine into Pyodide and wires up the
// four sections. Charts that only read simulation results draw right away;
// anything that needs the engine waits for it.

const $ = (id) => document.getElementById(id);
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));

let RESULTS = null;
let bridge = null;          // the Python module, once Pyodide has loaded it

// ------------------------------------------------------------------ chrome

function setupChrome() {
  const nav = $("nav");
  const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 8);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  paintHands();
  paintChips();
  $("gauge-chip").innerHTML = chipSvg("silver", "", ["#0c2f22", "#08251b"]);

  // Slide sections in just before they scroll into view.
  const reveal = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) { e.target.classList.add("in"); reveal.unobserve(e.target); }
    }
  }, { rootMargin: "0px 0px 30% 0px" });   // ahead of the scroll, so nobody meets an empty section
  document.querySelectorAll(".reveal").forEach((el) => reveal.observe(el));

  // Highlight the nav link of the section on screen.
  const links = [...document.querySelectorAll(".links a")];
  const spy = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) links.forEach((a) => a.classList.toggle("active", a.hash === "#" + e.target.id));
    }
  }, { rootMargin: "-45% 0px -50% 0px" });
  document.querySelectorAll("section[id]").forEach((el) => spy.observe(el));
}

// --------------------------------------------------------------- engine

function setStatus(kind, text) {
  const el = $("engine-status");
  el.className = "status " + kind;
  el.querySelector(".text").textContent = text;
}

async function loadEngine() {
  try {
    const started = performance.now();
    const pyodide = await loadPyodide();
    const zip = await (await fetch("engine.zip")).arrayBuffer();
    pyodide.unpackArchive(zip, "zip");
    bridge = pyodide.pyimport("bridge");
    const version = pyodide.runPython("import sys; sys.version.split()[0]");
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    setStatus("ready", `Engine ready: Python ${version} running in your browser (loaded in ${seconds}s)`);
    $("play-start").disabled = false;
    updateEquityButton();
    drawBaccarat();
    // Play a first hand when the table comes near, so nobody finds it empty.
    const first = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      first.disconnect();
      if (!$("eq-run").disabled) runEquity();
    }, { rootMargin: "0px 0px 40% 0px" });
    first.observe($("equity"));
  } catch (err) {
    console.error(err);
    setStatus("error", "Could not load the Python engine: " + err.message);
  }
}

// Calls a bridge function and parses its JSON. Python errors come back as a
// message (the last line of the traceback).
function py(name, ...args) {
  try {
    return JSON.parse(bridge[name](...args));
  } catch (err) {
    const lines = String(err.message || err).trim().split("\n");
    throw new Error(lines[lines.length - 1].replace(/^\w+Error: /, ""));
  }
}

// --------------------------------------------------------------- equity

const eq = { hand: [], board: [] };

function renderEquityPicker() {
  const used = new Set([...eq.hand, ...eq.board]);
  const slot = (row, cards, size) => {
    const box = $(row);
    box.innerHTML = "";
    for (let i = 0; i < size; i++) {
      const el = cardEl(cards[i] ?? null);
      if (cards[i] !== undefined) {
        el.title = "Click to remove";
        el.onclick = () => { cards.splice(i, 1); renderEquityPicker(); };
      }
      box.appendChild(el);
    }
  };
  slot("hand-slots", eq.hand, 2);
  slot("board-slots", eq.board, 5);

  const deck = $("deck");
  deck.innerHTML = "";
  for (const c of deckInDisplayOrder()) {
    const el = cardEl(c);
    if (used.has(c)) {
      el.classList.add("used");
    } else {
      el.onclick = () => {
        if (eq.hand.length < 2) eq.hand.push(c);
        else if (eq.board.length < 5) eq.board.push(c);
        renderEquityPicker();
      };
    }
    deck.appendChild(el);
  }
  updateEquityButton();
}

function updateEquityButton() {
  const boardOk = [0, 3, 4, 5].includes(eq.board.length);
  $("eq-run").disabled = !bridge || eq.hand.length !== 2 || !boardOk;
  if (eq.hand.length === 2 && !boardOk) {
    $("eq-detail").textContent = "The board needs 0, 3, 4 or 5 cards.";
  }
}

function randomHand() {
  const deck = deckInDisplayOrder();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  eq.hand = deck.slice(0, 2);
  eq.board = [];
  renderEquityPicker();
}

// The next animation frame, or a short timeout when the tab is in the background
// and the browser stops sending frames.
const nextFrame = () => new Promise((resolve) => {
  const timer = setTimeout(resolve, 100);
  requestAnimationFrame(() => { clearTimeout(timer); resolve(); });
});
const EQ_CHUNK = 1000;        // samples per batch: small enough to keep every frame short

// Runs the Monte Carlo in small batches, yielding a frame after each one, so the
// gauge fills in live while the estimate converges instead of the page freezing.
async function runEquity() {
  const opponents = Number($("eq-opponents").value);
  const samples = Number($("eq-samples").value);
  const hand = eq.hand.slice(), board = eq.board.slice();
  $("eq-run").disabled = true;
  gauge.fair(1 / (opponents + 1));
  gauge.set(0);
  const label = `<b>${hand.map(cardLabel).join(" ")}</b>` +
    (board.length ? ` on ${board.map(cardLabel).join(" ")}` : "") +
    ` vs ${opponents} random hand${opponents > 1 ? "s" : ""}`;
  try {
    const started = performance.now();
    let done = 0, wins = 0;
    while (done < samples) {
      const n = Math.min(EQ_CHUNK, samples - done);
      wins += py("equity", hand, board, opponents, n).equity * n;
      done += n;
      gauge.set(wins / done);
      $("eq-detail").innerHTML = `${label}<br><span class="mono">${done.toLocaleString("en-US")} / ` +
        `${samples.toLocaleString("en-US")} samples&hellip;</span>`;
      await nextFrame();
    }
    const p = wins / samples;
    const ci95 = 1.96 * Math.sqrt(Math.max(p * (1 - p), 1e-12) / samples);
    const secs = (performance.now() - started) / 1000;
    $("eq-detail").innerHTML = `${label}<br><span class="mono">&plusmn;${pct(ci95, 2)} (95%) &middot; ` +
      `${samples.toLocaleString("en-US")} samples &middot; ${secs.toFixed(2)}s</span>`;

    await gauge.settled();      // let the ring finish before the next heavy job
    updateEquityButton();
    await runSpread(hand, board, opponents, p);
  } catch (err) {
    gauge.reset();
    $("eq-detail").textContent = err.message;
  }
  updateEquityButton();
}

// Each level guesses the same equity 40 times. One round of guesses per frame, so the
// dots land on the chart one by one instead of freezing the page for seconds.
const SPREAD_RUNS = 40;
let spreadJob = 0;

async function runSpread(hand, board, opponents, reference) {
  const job = ++spreadJob;
  let chart = null, series = [];
  for (let run = 0; run < SPREAD_RUNS && job === spreadJob; run++) {
    const levels = Object.values(py("level_spread", hand, board, opponents, 1));
    if (!chart) {
      chart = drawSpread(levels, reference);
      series = chart.data.datasets.slice(0, levels.length);
    }
    levels.forEach((level, i) => series[i].data.push({ x: i + (Math.random() - 0.5) * 0.5, y: 100 * level.estimates[0] }));
    chart.update("none");
    await nextFrame();
  }
}

const RING = 2 * Math.PI * 52;   // circumference of the gauge circles

// The equity gauge: the ring and the number glide towards the latest value
// together, one animation frame at a time.
const gauge = (() => {
  let shown = 0, target = 0, running = false, last = 0, waiters = [];
  const TAU = 140;               // ms; smaller follows faster
  const paint = () => {
    $("eq-ring").style.strokeDasharray = `${shown * RING} ${RING}`;
    $("eq-value").textContent = pct(shown, 1);
  };
  const step = (now) => {
    const dt = Math.min(now - last, 64);
    last = now;
    shown += (target - shown) * (1 - Math.exp(-dt / TAU));
    if (Math.abs(target - shown) < 0.0003) shown = target;
    paint();
    if (shown !== target) return requestAnimationFrame(step);
    running = false;
    waiters.splice(0).forEach((resolve) => resolve());
  };
  return {
    set(value) {
      target = Math.max(0, Math.min(1, value));
      if (document.hidden) { shown = target; paint(); return; }   // no frames in a background tab
      if (running) return;
      running = true;
      last = performance.now();
      requestAnimationFrame(step);
    },
    settled() {         // resolves when the ring stops, or after 1.5s at most (background tab)
      if (!running) return Promise.resolve();
      return Promise.race([new Promise((resolve) => waiters.push(resolve)),
                           new Promise((resolve) => setTimeout(() => { shown = target; paint(); resolve(); }, 1500))]);
    },
    fair(share) {
      const mark = $("eq-fair");
      mark.style.strokeDasharray = `2.5 ${RING}`;
      mark.style.strokeDashoffset = `${-(share * RING - 1.25)}`;
    },
    reset() {
      target = shown = 0;
      $("eq-ring").style.strokeDasharray = `0 ${RING}`;
      $("eq-value").textContent = "\u2013";
    },
  };
})();

function drawSpread(levels, reference) {
  const colours = ["#3fd6b8", "#e0a94a", "#4db8ea", "#8fa2ff"];
  const datasets = levels.map((level, i) => ({
    label: `${level.name} (${level.samples} samples)`, data: [],
    backgroundColor: colours[i] + "cc", pointRadius: 5, pointHoverRadius: 7,
  }));
  datasets.push({
    type: "line", label: "precise estimate",
    data: [{ x: -0.5, y: 100 * reference }, { x: levels.length - 0.5, y: 100 * reference }],
    borderColor: PALETTE.gold, borderDash: [7, 5], borderWidth: 2.5, pointRadius: 0,
  });
  const centre = Math.round(100 * reference);
  return drawChart($("spread-chart"), {
    type: "scatter",
    data: { datasets },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        x: { min: -0.5, max: levels.length - 0.5, ticks: { display: false }, grid: { display: false }, border: { display: false } },
        y: axis("", { suggestedMin: Math.max(0, centre - 22), suggestedMax: Math.min(100, centre + 22),
          afterFit: (scale) => { scale.width = 52; }, ticks: { callback: (v) => `${v}%` } }),
      },
    },
  });
}

// ----------------------------------------------------------------- play

const VERB = { fold: "folds", check: "checks", call: "calls", bet: "bets", raise: "raises to" };
const MY_VERB = { fold: "fold", check: "check", call: "call", bet: "bet", raise: "raise to" };

let shownCards = new Set();   // cards already on the table, so only new ones animate
let shownHand = null;

function renderTable(s) {
  $("table").classList.remove("hidden");
  $("table-empty").classList.add("hidden");
  $("play-new").classList.remove("hidden");
  const bot = s.bot_name;
  $("bot-name").textContent = bot;
  $("bot-chips").textContent = s.chips[bot];
  $("my-chips").textContent = s.chips.You;
  $("bot-button").style.visibility = s.button === bot ? "visible" : "hidden";
  $("my-button").style.visibility = s.button === "You" ? "visible" : "hidden";
  $("bot-bet").textContent = s.bets[bot] || "";
  $("my-bet").textContent = s.bets.You || "";
  // Once the hand is over the pot has been paid out: show what was won.
  $("pot").textContent = s.finished ? s.result.pots.reduce((t, p) => t + p.amount, 0) : s.pot;

  const newHand = s.hand_number !== shownHand;
  if (newHand) { shownCards = new Set(); shownHand = s.hand_number; }
  const seen = new Set();
  let dealt = 0;                    // cards animated in this render, to stagger them
  const make = (c, how = "deal") => {
    const key = typeof c === "number" ? c : null;
    const fresh = key !== null ? !shownCards.has(key) : (c === "back" && newHand);
    const el = cardEl(c, fresh ? how : "");
    if (fresh) el.style.setProperty("--i", dealt++);
    if (key !== null) seen.add(key);
    return el;
  };
  const fill = (id, cards, how) => {
    const box = $(id);
    box.innerHTML = "";
    cards.forEach((c) => box.appendChild(make(c, how)));
  };
  fill("my-cards", s.my_cards);
  // The bot's cards are dealt face down and turned over at showdown.
  fill("bot-cards", s.bot_cards || ["back", "back"], s.bot_cards ? "flip" : "deal");
  const board = $("play-board");
  board.innerHTML = "";
  for (let i = 0; i < 5; i++) board.appendChild(make(s.board[i] ?? null));
  shownCards = new Set([...shownCards, ...seen]);

  $("outcome").textContent = s.finished ? outcomeText(s) : "";
  renderActions(s);
  renderLog(s);
}

function outcomeText(s) {
  const r = s.result;
  if (!r.showdown) {
    const loser = r.winners[0] === "You" ? s.bot_name : "You";
    return `${r.winners[0] === "You" ? "You win" : r.winners[0] + " wins"} ${r.pots[0].amount} (${loser === "You" ? "you" : loser} folded)`;
  }
  return r.pots.map((p) => {
    const who = p.winners.length > 1 ? "Split pot" : (p.winners[0] === "You" ? "You win" : `${p.winners[0]} wins`);
    return `${who} ${p.amount} with ${p.hand}`;
  }).join(" · ");
}

function renderActions(s) {
  const box = $("actions");
  box.innerHTML = "";
  const button = (label, cls, onclick) => {
    const b = document.createElement("button");
    b.className = cls;
    b.textContent = label;
    b.onclick = onclick;
    box.appendChild(b);
    return b;
  };
  if (s.finished) {
    button("Next hand", "btn btn-play btn-sm", () => playStep("match_next_hand"));
    return;
  }
  if (!s.my_turn) return;
  const a = s.actions;
  if (a.fold && !a.check) button("Fold", "btn btn-dark btn-sm", () => playStep("match_act", "fold", 0));
  if (a.check) button("Check", "btn btn-dark btn-sm", () => playStep("match_act", "check", 0));
  if (a.call) button(`Call ${a.call.amount}`, "btn btn-dark btn-sm", () => playStep("match_act", "call", 0));

  const kind = a.raise ? "raise" : (a.bet ? "bet" : null);
  if (!kind) return;
  const { min, max } = a[kind];
  const toCall = a.call ? a.call.amount : 0;
  const potAfterCall = s.pot + toCall;
  const clamp = (x) => Math.max(min, Math.min(max, Math.round(x)));

  const wrap = document.createElement("div");
  wrap.className = "raise";
  const input = document.createElement("input");
  input.type = "number";
  input.min = min; input.max = max;
  input.value = clamp(s.bets.You + toCall + 0.5 * potAfterCall);
  const presets = [["½ pot", 0.5], ["Pot", 1]];
  presets.forEach(([label, f]) => {
    const b = document.createElement("button");
    b.className = "btn btn-dark btn-sm";
    b.textContent = label;
    b.onclick = () => (input.value = clamp(s.bets.You + toCall + f * potAfterCall));
    wrap.appendChild(b);
  });
  const allIn = document.createElement("button");
  allIn.className = "btn btn-dark btn-sm";
  allIn.textContent = "All-in";
  allIn.onclick = () => (input.value = max);
  wrap.appendChild(allIn);
  wrap.appendChild(input);
  const go = document.createElement("button");
  go.className = "btn btn-play btn-sm";
  go.textContent = kind === "raise" ? "Raise to" : "Bet";
  go.onclick = () => playStep("match_act", kind, clamp(Number(input.value)));
  wrap.appendChild(go);
  box.appendChild(wrap);
}

function renderLog(s) {
  const ol = $("log");
  ol.innerHTML = "";
  for (const e of s.log) {
    const li = document.createElement("li");
    if (e.event === "deal") {
      li.className = "head";
      li.innerHTML = `Hand #${e.hand} <span class="street">${e.button === "You" ? "you deal" : e.button + " deals"}</span>` +
        (e.reset ? `<br><span class="street">someone went broke: stacks back to 1,000</span>` : "");
    } else {
      const amount = ["bet", "raise"].includes(e.action) ? ` ${e.amount}` : "";
      // The bot's equity would give its hand away, so it shows once the hand is over.
      const thinks = s.finished && e.equity != null ? `<span class="eq" title="equity the bot estimated">${pct(e.equity, 0)}</span>` : "";
      const verb = (e.who === "You" ? MY_VERB : VERB)[e.action] || e.action;
      li.innerHTML = `${thinks}<b>${e.who}</b> ${verb}${amount}<span class="street">${e.street}</span>`;
    }
    ol.appendChild(li);
  }
  if (s.finished) {
    const li = document.createElement("li");
    li.className = "end";
    const hands = Object.entries(s.result.hands).map(([who, text]) => `${who}: ${text}`).join("<br>");
    li.innerHTML = `${outcomeText(s)}${hands ? `<br><span class="street">${hands}</span>` : ""}`;
    ol.appendChild(li);
  }
  ol.scrollTop = ol.scrollHeight;
}

async function playStep(name, ...args) {
  $("actions").querySelectorAll("button").forEach((b) => (b.disabled = true));
  await tick();
  try {
    renderTable(py(name, ...args));
  } catch (err) {
    $("outcome").textContent = err.message;
    $("actions").querySelectorAll("button").forEach((b) => (b.disabled = false));
  }
}

// ----------------------------------------------------------- house edge

function renderEdgeTable() {
  const bj = RESULTS.blackjack_shoe, bac = RESULTS.baccarat, tc = RESULTS.three_card;
  const rows = [
    ["black", "101,211", "Blackjack", "Basic strategy", bj.return, `10M rounds, &plusmn;${pct(bj.ci95)}`],
    ["red", "309,413", "Baccarat", "Banker", bac.return_per_chip.banker, "Exact, bets in multiples of 20"],
    ["red", "309,413", "Baccarat", "Player", bac.return_per_chip.player, "Exact"],
    ["amber", "112,306,404", "Three Card Poker", "Pair Plus", tc.pair_plus_ev, "Exact, 1-4-6-30-40 paytable"],
    ["amber", "112,306,404", "Three Card Poker", "Ante and Play", tc.ante_play_ev_per_ante, "Exact, playing Q-6-4 or better"],
    ["red", "309,413", "Baccarat", "Tie, 8 to 1", bac.return_per_chip.tie, "Exact"],
  ];
  // Meter on a square-root scale, so -0.4% and -14% both stay readable.
  const worst = Math.sqrt(Math.max(...rows.map((r) => -r[4])));
  $("edge-table").innerHTML = rows.map(([tone, hand, game, bet, edge, how]) =>
    `<div class="edge-card tone-${tone}"><span class="edge-hand" data-hand="${hand}"></span><span class="edge-game">${game}</span><b class="edge-bet">${bet}</b>` +
    `<span class="edge-val">${pct(edge)}</span>` +
    `<span class="meter"><i style="width:${(100 * Math.sqrt(-edge) / worst).toFixed(1)}%"></i></span>` +
    `<span class="edge-how">${how}</span></div>`
  ).join("");
  paintHands($("edge-table"));
}

let baccaratRows = null;

function drawBaccarat() {
  const p = RESULTS.baccarat.probabilities;
  baccaratRows = py("banker_returns", p.banker, p.player, 200);
  drawChart($("baccarat-chart"), {
    type: "line",
    data: {
      labels: baccaratRows.map((r) => r.bet),
      datasets: [
        { label: "Before, rounded down", data: baccaratRows.map((r) => 100 * r.down), borderColor: PALETTE.gold, pointRadius: 0, borderWidth: 3 },
        { label: "Now, rounded up", data: baccaratRows.map((r) => 100 * r.up), borderColor: PALETTE.green, pointRadius: 0, borderWidth: 3 },
        { label: "Your bet", data: [], showLine: false, pointRadius: 7, pointBackgroundColor: PALETTE.text, borderColor: PALETTE.green, borderWidth: 3 },
      ],
    },
    options: {
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { position: "bottom" },
        tooltip: { callbacks: { title: (items) => `Banker bet of ${items[0].label} chips`,
          label: (item) => `${item.dataset.label}: ${item.parsed.y.toFixed(2)}%` } },
      },
      scales: {
        x: axis("Banker bet (chips)", { ticks: { maxTicksLimit: 12 } }),
        y: axis("Player return (%)", { suggestedMin: -8, suggestedMax: 2 }),
      },
    },
  });
  updateBaccaratSlider();
}

function updateBaccaratSlider() {
  const bet = Number($("bac-bet").value);
  $("bac-bet-value").textContent = bet;
  const fee = (n) => (n === 0 ? "House keeps nothing" : `House keeps ${n} chip${n > 1 ? "s" : ""}`);
  $("bac-old-fee").textContent = fee(Math.floor(bet * 0.05 + 1e-9));
  $("bac-new-fee").textContent = fee(Math.ceil(bet * 0.05 - 1e-9));
  if (!baccaratRows) return;
  const r = baccaratRows[bet - 5];
  const show = (id, x) => {
    $(id).textContent = signedPct(x);
    $(id).className = x > 0 ? "pos" : "neg";
  };
  show("bac-old", r.down);
  show("bac-new", r.up);
  const chart = Chart.getChart($("baccarat-chart"));
  if (chart) {
    const i = bet - 5;
    chart.data.datasets[2].data = baccaratRows.map((row, j) => (j === i ? 100 * row.up : null));
    chart.update("none");
  }
}

const STRATEGY_COLUMNS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "A"];
const ACTION_NAMES = { H: "Hit", S: "Stand", D: "Double (else hit)", Ds: "Double (else stand)", P: "Split" };

function renderStrategy(kind) {
  const s = RESULTS.blackjack_strategy;
  const table = s[kind];
  const keys = Object.keys(table).sort((a, b) => Number(a) - Number(b));
  const label = (k) => {
    if (kind === "hard") return k;
    if (kind === "soft") return `A,${k}`;
    const c = k === "1" ? "A" : k === "10" ? "T" : k;
    return `${c},${c}`;
  };
  let html = "<table><tr><th></th>" + STRATEGY_COLUMNS.map((c) => `<th>${c}</th>`).join("") + "</tr>";
  for (const k of keys) {
    html += `<tr><th>${label(k)}</th>` + STRATEGY_COLUMNS.map((c) => {
      const a = table[k][c];
      return `<td class="a-${a}" title="${label(k)} vs ${c}: ${ACTION_NAMES[a] || a}">${a}</td>`;
    }).join("") + "</tr>";
  }
  $("strategy").innerHTML = html + "</table>";
  document.querySelectorAll("#strategy-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.kind === kind));
}

function setupStrategy() {
  const tabs = $("strategy-tabs");
  for (const [kind, name] of [["hard", "Hard totals"], ["soft", "Soft totals"], ["pairs", "Pairs"]]) {
    const b = document.createElement("button");
    b.textContent = name;
    b.dataset.kind = kind;
    b.setAttribute("role", "tab");
    b.onclick = () => renderStrategy(kind);
    tabs.appendChild(b);
  }
  $("strategy-legend").innerHTML = Object.entries(ACTION_NAMES)
    .map(([a, name]) => `<span><i class="a-${a}"></i>${a} ${name}</span>`).join("");
  renderStrategy("hard");
}

// Draws the vertical 95% interval of each point of the "edge" dataset.
const errorBars = {
  id: "errorBars",
  afterDatasetsDraw(chart) {
    const { ctx, scales: { y } } = chart;
    const meta = chart.getDatasetMeta(0);
    ctx.save();
    ctx.strokeStyle = PALETTE.green;
    ctx.lineWidth = 1.5;
    meta.data.forEach((point, i) => {
      const d = chart.data.datasets[0].data[i];
      const top = y.getPixelForValue(d.hi), bottom = y.getPixelForValue(d.lo);
      ctx.beginPath();
      ctx.moveTo(point.x, top); ctx.lineTo(point.x, bottom);
      ctx.moveTo(point.x - 4, top); ctx.lineTo(point.x + 4, top);
      ctx.moveTo(point.x - 4, bottom); ctx.lineTo(point.x + 4, bottom);
      ctx.stroke();
    });
    ctx.restore();
  },
};

function drawHiLo() {
  const by = RESULTS.blackjack_shoe.by_true_count;
  const k = RESULTS.kelly;
  const points = Object.keys(by).map(Number).sort((a, b) => a - b).map((tc) => {
    const e = by[tc];
    return { x: tc, y: 100 * e.edge, lo: 100 * (e.edge - e.ci95), hi: 100 * (e.edge + e.ci95), rounds: e.rounds };
  });
  const xs = [points[0].x, points[points.length - 1].x];
  drawChart($("hilo-chart"), {
    type: "scatter",
    data: {
      datasets: [
        { label: "Simulated edge, 95% interval", data: points, backgroundColor: PALETTE.green, pointRadius: 6 },
        { type: "line", label: `+${(100 * k.edge_slope).toFixed(2)}% per point`,
          data: xs.map((x) => ({ x, y: 100 * (k.edge_intercept + k.edge_slope * x) })),
          borderColor: PALETTE.gold, borderWidth: 2.5, pointRadius: 0 },
      ],
    },
    options: {
      plugins: {
        legend: { position: "bottom" },
        tooltip: { callbacks: { label: (item) => {
          const d = item.raw;
          return d.rounds ? `true count ${d.x}: ${d.y.toFixed(2)}% (${fmtInt(d.rounds)} rounds)` : "";
        } } },
      },
      scales: { x: axis("Hi-Lo true count before the deal", { ticks: { stepSize: 1 } }), y: axis("Player edge (%)") },
    },
    plugins: [errorBars],
  });
}

// ---------------------------------------------------------------- kelly

// The simulation runs in a worker so the page stays responsive. It mirrors
// sim/kelly.py: rounds are drawn from the recorded (true count, result)
// pairs, every strategy sees the same rounds, bets are whole table minimums
// between 1 and 100, and a path is ruined below one minimum bet.
const KELLY_WORKER = `
self.onmessage = (e) => {
  const { tc, net, count, a, b, variance, strategies, rounds, paths, start } = e.data;
  const cum = new Float64Array(count.length);
  let total = 0;
  for (let i = 0; i < count.length; i++) { total += count[i]; cum[i] = total; }
  const pick = (u) => {
    let lo = 0, hi = cum.length - 1;
    const target = u * total;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] > target) hi = mid; else lo = mid + 1; }
    return lo;
  };
  const rng = (seed) => () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const CHECKS = 100;
  const every = rounds / CHECKS;
  const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1) + 0.5))];
  const out = [];
  strategies.forEach((fraction, si) => {
    const marks = Array.from({ length: CHECKS + 1 }, () => new Float64Array(paths));
    const finals = new Float64Array(paths), ruined = new Uint8Array(paths);
    const halved = new Uint8Array(paths), avgBet = new Float64Array(paths);
    for (let p = 0; p < paths; p++) {
      const rand = rng(1000 + p * 7919);
      let bank = start, peak = start, wagered = 0, dead = false, half = false;
      marks[0][p] = bank;
      for (let r = 1; r <= rounds; r++) {
        const i = pick(rand());
        if (!dead) {
          let bet = 1;
          if (fraction > 0) {
            const edge = a + b * tc[i];
            if (edge > 0) bet = Math.min(100, Math.max(1, Math.floor(fraction * edge / variance * bank)));
          }
          bet = Math.min(bet, bank);
          bank += bet * net[i];
          wagered += bet;
          if (bank < 1) dead = true;
          if (bank > peak) peak = bank;
          if (bank <= peak / 2) half = true;
        }
        if (r % every === 0) marks[r / every][p] = bank;
      }
      finals[p] = bank; ruined[p] = dead; halved[p] = half; avgBet[p] = wagered / rounds;
    }
    const bands = marks.map((m) => { const s = Float64Array.from(m).sort(); return [quantile(s, 0.05), quantile(s, 0.5), quantile(s, 0.95)]; });
    const sf = Float64Array.from(finals).sort(), sb = Float64Array.from(avgBet).sort();
    const mean = (xs) => xs.reduce((x, y) => x + y, 0) / xs.length;
    out.push({ fraction, bands, median: quantile(sf, 0.5), p05: quantile(sf, 0.05), p95: quantile(sf, 0.95),
      ruin: mean(ruined), halved: mean(halved), bet: quantile(sb, 0.5) });
    self.postMessage({ progress: (si + 1) / strategies.length });
  });
  self.postMessage({ done: out });
};`;

let kellyWorker = null;

function runKelly() {
  const custom = Number($("kelly-fraction").value);
  const rounds = Number($("kelly-rounds").value);
  const paths = Number($("kelly-paths").value);
  const k = RESULTS.kelly, table = RESULTS.kelly_rounds;
  const strategies = [0, 0.5, 1, custom];
  const names = ["Always the minimum", "Half Kelly", "Full Kelly", `Yours, ${custom.toFixed(2)}\u00d7`];
  const colours = [PALETTE.grey, PALETTE.green, PALETTE.gold, PALETTE.blue];

  if (kellyWorker) kellyWorker.terminate();
  kellyWorker = new Worker(URL.createObjectURL(new Blob([KELLY_WORKER], { type: "text/javascript" })));
  const button = $("kelly-run");
  button.disabled = true;
  button.textContent = "Simulating… 0%";
  kellyWorker.onmessage = (e) => {
    if (e.data.progress !== undefined) {
      button.textContent = `Simulating… ${Math.round(100 * e.data.progress)}%`;
      return;
    }
    button.disabled = false;
    button.textContent = "Simulate";
    drawKelly(e.data.done, names, colours, rounds, paths);
  };
  kellyWorker.postMessage({ tc: table.tc, net: table.net, count: table.count, a: k.edge_intercept,
    b: k.edge_slope, variance: k.variance, strategies, rounds, paths, start: k.start_bankroll });
}

function drawKelly(results, names, colours, rounds, paths) {
  const xs = results[0].bands.map((_, i) => Math.round((i * rounds) / (results[0].bands.length - 1)));
  const floor = (v) => Math.max(1, v);
  const datasets = [];
  results.forEach((r, i) => {
    datasets.push({ label: `${names[i]} 5%`, data: r.bands.map((b) => floor(b[0])), borderWidth: 0, pointRadius: 0, fill: false });
    datasets.push({ label: `${names[i]} 95%`, data: r.bands.map((b) => floor(b[2])), borderWidth: 0, pointRadius: 0,
      fill: "-1", backgroundColor: colours[i] + "1c" });
    datasets.push({ label: names[i], data: r.bands.map((b) => floor(b[1])), borderColor: colours[i], borderWidth: 3, pointRadius: 0 });
  });
  drawChart($("kelly-chart"), {
    type: "line",
    data: { labels: xs, datasets },
    options: {
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { position: "bottom", labels: { filter: (item) => !/ (5|95)%$/.test(item.text) } },
        tooltip: { filter: (item) => !/ (5|95)%$/.test(item.dataset.label),
          callbacks: { title: (items) => `Round ${fmtInt(items[0].label)}`,
            label: (item) => `${item.dataset.label}: median ${fmtInt(item.parsed.y)}` } },
      },
      scales: {
        x: axis("Rounds", { ticks: { maxTicksLimit: 8, callback: function (v) { return fmtInt(this.getLabelForValue(v)); } } }),
        y: axis("Bankroll, log scale", { type: "logarithmic", min: 1,
          ticks: { callback: (v) => (/^[13]0*$/.test(String(v)) ? fmtInt(v) : "") } }),
      },
    },
  });
  // One card per strategy: a chip per 125 table minimums of its median player.
  const chips = ["silver", "green", "gold", "blue"];
  $("kelly-table").innerHTML = results.map((r, i) =>
    `<div class="kelly-card" style="--c:${colours[i]}"><div class="kelly-tower">${towerSvg(Math.max(1, Math.min(24, Math.round(r.median / 125))), chips[i])}</div>` +
    `<div class="kelly-info"><h3>${names[i]}</h3><b class="kelly-median">${fmtInt(r.median)}</b><span>typical bankroll at the end</span>` +
    `<dl><div><dt>Went broke</dt><dd>${pct(r.ruin, 1)}</dd></div><div><dt>Lost half at some point</dt><dd>${pct(r.halved, 0)}</dd></div>` +
    `<div><dt>Unlucky 5%</dt><dd>${fmtInt(r.p05)} or less</dd></div><div><dt>Lucky 5%</dt><dd>${fmtInt(r.p95)} or more</dd></div></dl></div></div>`).join("");
  $("kelly-note").textContent = `${fmtInt(paths)} players of each kind, ${fmtInt(rounds)} rounds each, all starting with 1,000 table minimums. ` +
    "The line is the typical player; the shaded band holds 90% of them.";
}

// ---------------------------------------------------------------- start

async function main() {
  setupChrome();
  eq.hand = [101, 113];         // ace and king of spades to start with
  renderEquityPicker();
  $("eq-random").onclick = randomHand;
  $("eq-clear").onclick = () => { eq.hand = []; eq.board = []; renderEquityPicker(); };
  $("eq-run").onclick = runEquity;
  let level = "expert";
  const newMatch = async () => {
    shownHand = null;
    await playStep("start_match", level);
    $("table").scrollIntoView({ block: "center" });    // cards and buttons on screen together
  };
  document.querySelectorAll("#levels button").forEach((b) => {
    b.setAttribute("aria-checked", String(b.dataset.level === level));
    b.onclick = () => {
      level = b.dataset.level;
      const face = `assets/art/bot-${b.dataset.bot}.svg`;
      $("play").dataset.bot = b.dataset.bot;
      $("empty-bot").src = $("bot-avatar").src = face;
      $("empty-name").textContent = b.querySelector("b").textContent;
      document.querySelectorAll("#levels button").forEach((x) => {
        x.classList.toggle("active", x === b);
        x.setAttribute("aria-checked", String(x === b));
      });
      if (!$("table").classList.contains("hidden")) newMatch();
    };
  });
  $("play-start").onclick = $("play-new").onclick = newMatch;
  $("bac-bet").oninput = updateBaccaratSlider;
  $("kelly-fraction").oninput = () => ($("kelly-fraction-value").textContent = `${Number($("kelly-fraction").value).toFixed(2)}\u00d7`);
  $("kelly-run").onclick = runKelly;

  RESULTS = await (await fetch("results.json")).json();
  const engine = loadEngine();
  renderEdgeTable();
  setupStrategy();
  drawHiLo();
  updateBaccaratSlider();
  runKelly();
  await engine;
}

main();
