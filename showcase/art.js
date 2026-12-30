// Ace Royale artwork drawn in code: suits, poker chips and chip towers.
// Everything is flat, two-tone SVG.

const SUIT_PATH = {
  1: "M50 0C48 13 9 37 9 62c0 15 13 24 27 19 6-2 9-6 11-9 0 11-6 18-17 21v6h40v-6c-11-3-17-10-17-21 2 3 5 7 11 9 14 5 27-4 27-19C91 37 52 13 50 0z",
  2: "M50 2a22 22 0 0 0-19 33A23 23 0 1 0 46 73c0 10-6 17-16 20v6h40v-6c-10-3-16-10-16-20a23 23 0 1 0 15-38A22 22 0 0 0 50 2z",
  3: "M50 96C44 82 6 62 6 33 6 8 40 2 50 24 60 2 94 8 94 33c0 29-38 49-44 63z",
  4: "M50 0L88 50 50 100 12 50z",
};
const suitSvg = (s) => `<svg class="suit" viewBox="0 0 100 100" aria-hidden="true"><path fill="currentColor" d="${SUIT_PATH[s]}"/></svg>`;

// [marks, body, edge] of each chip colour, after the usual casino denominations.
const CHIP_COLOURS = {
  silver: ["#F7FAF9", "#AEBBB5", "#66746E"], red: ["#F6F1E6", "#C8283A", "#7A0F1D"], blue: ["#F6F1E6", "#2F6FD6", "#173F86"],
  green: ["#F6F1E6", "#1F9C68", "#0D5438"], black: ["#F8E0A0", "#262A30", "#090B0E"], gold: ["#FFF3CF", "#DDB15C", "#8C6A22"],
};

let artId = 0;

// A chip seen from above with whatever `inner` SVG goes in its centre (200x200 box).
function chipSvg(colour, inner = "", core = ["#1E7A55", "#0F5238"]) {
  const [l, m, d] = CHIP_COLOURS[colour];
  const id = `chip${++artId}`;
  const edge = Array.from({ length: 8 }, (_, k) =>
    `<path d="M82 5.700A96 96 0 0 1 118 5.700L113.500 29.500A72 72 0 0 0 86.500 29.500z" fill="${l}" transform="rotate(${k * 45} 100 100)"/>` +
    `<circle cx="100" cy="17" r="4" fill="${l}" transform="rotate(${k * 45 + 22.5} 100 100)"/>`).join("");
  return `<svg class="chip" viewBox="0 0 200 200" aria-hidden="true"><clipPath id="${id}"><rect x="100" width="100" height="200"/></clipPath>` +
    `<circle cx="100" cy="100" r="98" fill="${d}"/><circle cx="100" cy="100" r="95.500" fill="${m}"/>${edge}` +
    `<circle cx="100" cy="100" r="95.500" fill="#000" opacity=".13" clip-path="url(#${id})"/><circle cx="100" cy="100" r="73" fill="#07120D"/>` +
    `<circle cx="100" cy="100" r="69" fill="none" stroke="${m}" stroke-width="3"/><circle cx="100" cy="100" r="63" fill="${core[0]}"/>` +
    `<circle cx="100" cy="100" r="63" fill="${core[1]}" clip-path="url(#${id})"/>${inner}</svg>`;
}

const chipText = (text, size = 50) =>
  `<text x="100" y="${100 + size * 0.36}" text-anchor="middle" font-family="Outfit, Inter, sans-serif" font-weight="900" font-size="${size}" letter-spacing="-1.500" fill="#fff">${text}</text>`;

// A tower of `n` chips seen from the side.
function towerSvg(n, colour, width = 120, h = 13) {
  const [l, m, d] = CHIP_COLOURS[colour];
  const R = width / 2, ry = width * 0.115;
  const chips = [];
  for (let i = 0; i < n; i++) {
    const x = [0, 2, -1, 3, -2, 1, -3, 1][i % 8], y = (n - 1 - i) * h, id = `tower${++artId}`;
    const marks = Array.from({ length: 12 }, (_, k) => {
      const a = ((k * 30 + ((i * 37) % 60) / 2) * Math.PI) / 180, b = a + 0.27;
      if (b > Math.PI) return "";
      const X = (t) => (R - R * Math.cos(t)).toFixed(1), Y = (t) => ry * Math.sin(t);
      return `<path d="M${X(a)} ${Y(a).toFixed(1)}L${X(b)} ${Y(b).toFixed(1)}v${h}L${X(a)} ${(Y(a) + h).toFixed(1)}z" fill="${l}"/>`;
    }).join("");
    chips.push(`<g transform="translate(${x + 4} ${y + ry})"><clipPath id="${id}"><path d="M0 0a${R} ${ry} 0 0 0 ${width} 0v${h}a${R} ${ry} 0 0 1 ${-width} 0z"/></clipPath>` +
      `<g clip-path="url(#${id})"><rect y="-20" width="${width}" height="${h + 60}" fill="${m}"/>${marks}<rect x="${R}" y="-20" width="${R}" height="${h + 60}" opacity=".16"/>` +
      `<path d="M0 ${h}a${R} ${ry} 0 0 0 ${width} 0" fill="none" stroke="${d}" stroke-width="4"/></g><ellipse cx="${R}" rx="${R}" ry="${ry}" fill="${m}"/>` +
      `<ellipse cx="${R}" rx="${R * 0.74}" ry="${ry * 0.72}" fill="${d}"/><ellipse cx="${R}" rx="${R * 0.66}" ry="${ry * 0.62}" fill="${m}"/></g>`);
  }
  const H = n * h + ry * 2 + 3;
  return `<svg class="tower" viewBox="0 0 ${width + 8} ${H}" style="aspect-ratio:${width + 8}/${H}" aria-hidden="true">${chips.join("")}</svg>`;
}

// Fills every <span data-chip="red" data-text="120"> of the page.
function paintChips(root = document) {
  root.querySelectorAll("[data-chip]").forEach((el) => {
    const { chip, text, size, suit, core } = el.dataset;
    const inner = text ? chipText(text, Number(size) || 50)
      : `<g transform="translate(62 60) scale(.76)" fill="${CHIP_COLOURS[chip][0]}"><path d="${SUIT_PATH[suit || 1]}"/></g>`;
    el.innerHTML = chipSvg(chip, inner, core ? core.split(",") : undefined);
  });
}

// Deals the cards of every <span data-hand="101,301">.
function paintHands(root = document) {
  root.querySelectorAll("[data-hand]").forEach((el) => {
    const cards = el.dataset.hand.split(",").map(Number);
    el.replaceChildren(...cards.map((card, i) => {
      const c = cardEl(card);
      c.style.setProperty("--turn", `${(i - (cards.length - 1) / 2) * 9}deg`);
      c.removeAttribute("title");
      return c;
    }));
  });
}
