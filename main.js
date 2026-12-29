/* The instrument on the home page: split-conformal prediction on synthetic data.
   60 calibration points set the width of the band, 40 test points check it. */

const CAL = 60, TEST = 40, SEED = 2027;

// mulberry32: a small seeded generator, so the chart is the same on every load
function rng(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function makeData(seed) {
  const r = rng(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  return Array.from({ length: CAL + TEST }, (_, i) => {
    const f = 5.2 + 1.7 * Math.sin(i / 11) + 0.75 * Math.sin(i / 4.3 + 1) + 0.012 * i;
    return { i, f, y: f + 0.62 * normal() };
  });
}

/* Half-width = the k-th smallest absolute calibration error, k = ceil((n + 1)(1 - alpha)).
   When k > n that error does not exist, and the only honest band is infinitely wide. */
function conformal(data, coverage) {
  const errors = data.slice(0, CAL)
    .map(p => ({ i: p.i, e: Math.abs(p.y - p.f) }))
    .sort((a, b) => a.e - b.e);
  const k = Math.ceil((CAL + 1) * coverage / 100);
  const pick = errors[k - 1];
  const q = pick ? pick.e : Infinity;
  const inside = data.slice(CAL).filter(p => Math.abs(p.y - p.f) <= q).length;
  return { k, q, at: pick ? pick.i : -1, inside };
}

function ordinal(n) {
  const t = n % 100;
  return n + (t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
}

function count(r) {
  return `${r.inside} of ${TEST} test points fall inside the band.`;
}

function sentence(c, r) {
  return `Target coverage ${c}%. ${count(r)}`;
}

function reason(r) {
  return r.q === Infinity
    ? `This needs the ${ordinal(r.k)} smallest of ${CAL} calibration errors. There are only ${CAL}, so the band is infinitely wide.`
    : `The band is the forecast plus or minus ${r.q.toFixed(2)}. That is the ${ordinal(r.k)} smallest of ${CAL} calibration errors, the thick blue line.`;
}

// Returns the chart as SVG markup for a given size
function chart(data, r, W, H) {
  const small = W < 500;
  const L = small ? 14 : 30, R = small ? 72 : 96, T = small ? 40 : 46, B = small ? 10 : 14;
  const lo = 2, hi = 10;
  const x = i => +(L + i / 99 * (W - L - R)).toFixed(1);
  const y = v => +(T + (hi - v) / (hi - lo) * (H - T - B)).toFixed(1);
  const line = (pts, f) => pts.map((p, n) => (n ? 'L' : 'M') + x(p.i) + ' ' + f(p)).join('');
  const cal = data.slice(0, CAL), test = data.slice(CAL);
  const split = x(CAL - 0.5), end = data[99];
  const inf = r.q === Infinity;
  const up = p => inf ? 0 : y(p.f + r.q), dn = p => inf ? H : y(p.f - r.q);
  const fs = small ? 13 : 16, dot = small ? 1.7 : 2.6;

  let grid = '';
  for (let i = 0; i < 100; i += 10) grid += `M${x(i)} 0V${H}`;
  for (let v = 2; v <= 10; v += 2) grid += `M0 ${y(v)}H${W}`;

  const stems = cal.map(p => p.i === r.at ? '' : `M${x(p.i)} ${y(p.f)}V${y(p.y)}`).join('');
  const k = cal[r.at];
  return `<path class="grid" d="${grid}"/>`
    + `<g class="draw"><path class="band" d="${line(test, up)}${line([...test].reverse(), dn).replace('M', 'L')}Z"/>`
    + (inf ? '' : `<path class="edge" d="${line(test, up)}"/><path class="edge" d="${line(test, dn)}"/>`) + '</g>'
    + `<path class="stems" d="${stems}"/>`
    + `<path class="split" d="M${split} 0V${H}"/>`
    + `<path class="forecast" d="${line(data, p => y(p.f))}"/>`
    + cal.map(p => p === k ? '' : `<circle class="cal" cx="${x(p.i)}" cy="${y(p.y)}" r="${dot}"/>`).join('')
    + (k ? `<path class="key" d="M${x(k.i)} ${y(k.f)}V${y(k.y)}"/><circle class="keydot" cx="${x(k.i)}" cy="${y(k.y)}" r="${dot + 1.8}"/>` : '')
    + test.map(p => Math.abs(p.y - p.f) <= r.q
      ? `<circle class="hit" cx="${x(p.i)}" cy="${y(p.y)}" r="${dot + 0.3}"/>`
      : `<circle class="miss" cx="${x(p.i)}" cy="${y(p.y)}" r="${dot + 3}"/>`).join('')
    + `<g font-size="${fs}"><text class="lab" x="${L}" y="${small ? 24 : 32}">${CAL} calibration${small ? '' : ' points'}</text>`
    + `<text class="lab" x="${split + (small ? 8 : 14)}" y="${small ? 24 : 32}">${TEST} test${small ? '' : ' points'}</text>`
    + `<text class="flab" x="${x(99) + 9}" y="${y(end.f) + 5}">forecast</text>`
    + (inf ? '' : `<text class="blab" x="${x(99) + 9}" y="${Math.min(y(end.f - r.q) + 5, H - 6)}">lower</text><text class="blab" x="${x(99) + 9}" y="${y(end.f + r.q) + 5}">upper</text>`)
    + '</g>';
}

function start() {
  const data = makeData(SEED);
  const $ = id => document.getElementById(id);
  const slider = $('coverage'), live = $('live');
  const narrow = matchMedia('(max-width:959px)');
  let speak, clear, frame;

  function update(announce) {
    const c = +slider.value, r = conformal(data, c);
    // Two sizes of the chart are on the page and CSS shows one, so only that one is redrawn
    const svg = document.querySelector(narrow.matches ? '.chart.tall' : '.chart.wide');
    const { width, height } = svg.viewBox.baseVal;
    svg.querySelector('.plot').innerHTML = chart(data, r, width, height);
    svg.querySelector('desc').textContent = `${sentence(c, r)} ${reason(r)}`;
    $('target').textContent = c + '%';
    $('count').textContent = count(r);
    $('reason').textContent = reason(r);
    slider.setAttribute('aria-valuetext', c + '%');
    slider.style.setProperty('--fill', (c - 50) / 49 * 100 + '%');
    if (!announce) return;
    document.documentElement.classList.add('drawn'); // the first-load draw-in never replays
    // Speak once the slider rests, then clear, so the sentence is not on the page twice
    clearTimeout(speak); clearTimeout(clear);
    speak = setTimeout(() => {
      live.textContent = `${count(r)} ${reason(r)}`;
      clear = setTimeout(() => { live.textContent = ''; }, 4000);
    }, 500);
  }
  // At most one redraw per frame, however fast the finger moves
  slider.addEventListener('input', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => update(true));
  });
  narrow.addEventListener('change', () => update(false));
  if (slider.value !== '90') update(true); // the browser restored an earlier position

  // Short / Long bio. Both are on the page without JavaScript.
  const buttons = document.querySelectorAll('.toggle button');
  function show(which) {
    buttons.forEach(b => b.setAttribute('aria-pressed', b.dataset.bio === which));
    $('bio-short').hidden = which !== 'short';
    $('bio-long').hidden = which !== 'long';
  }
  buttons.forEach(b => b.addEventListener('click', () => show(b.dataset.bio)));
  show('short');
  document.documentElement.classList.add('ready');

  setTimeout(() => document.documentElement.classList.add('drawn'), 1200);
}

if (typeof document !== 'undefined') start();
