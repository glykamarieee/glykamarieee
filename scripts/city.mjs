// Draws my last few months on GitHub as a small town. Every day is a plot of
// land, and the more contributions that day had, the taller its building.
// .github/workflows/profile.yml runs it every hour.
//
//   node scripts/city.mjs <login> <out-dir>      needs GITHUB_TOKEN
//   node scripts/city.mjs --data <file.json> <out-dir>      draws saved numbers, for a preview
//
// The totals match the profile only with a personal token (the PROFILE_TOKEN
// secret). The token GitHub gives every workflow cannot see private work.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const ZONE = "Asia/Manila";
const FONT = readFileSync(new URL("./fonts/Geist.woff2", import.meta.url)).toString("base64");
const [W, H] = [1200, 760];
const WEEKS = 14;
const DAY = 86_400_000;
const INK = "#47091d";
const LOOK = { ground: "#fff4ec", side: "#e88f95", plot: "#ffdcd4", later: "#ffeae3", tree: "#1f9d57", flag: "#2350e0" };
/** Wall and roof, from a quiet day to a busy one. */
const PAINT = [["#ffe1b0", "#ffb02e"], ["#ffffff", "#ff5a4d"], ["#ffc44d", "#ffffff"], ["#3f68ec", "#ffb02e"]];

/** Today in Cebu, as 2026-12-24. */
const today = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date());
const year = today.slice(0, 4);
const nice = (date) => new Date(date + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const now0 = Date.parse(today + "T00:00:00Z");
/** The Sunday the picture starts on. */
const start = now0 - (new Date(now0).getUTCDay() + (WEEKS - 1) * 7) * DAY;

const PART = "contributionCalendar { totalContributions weeks { contributionDays { contributionCount date } } }";
const QUERY = "query($login: String!, $from: DateTime!, $to: DateTime!, $start: DateTime!) { user(login: $login) { year: contributionsCollection(from: $from, to: $to) { totalCommitContributions " + PART + " } lately: contributionsCollection(from: $start, to: $to) { " + PART + " } } }";

async function load(login) {
  const answer = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: "bearer " + process.env.GITHUB_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { login, from: year + "-01-01T00:00:00Z", to: year + "-12-31T23:59:59Z", start: new Date(start).toISOString() } }),
    signal: AbortSignal.timeout(30_000),
  });
  const { data, errors } = await answer.json();
  if (!data?.user) throw new Error("GitHub did not answer: " + JSON.stringify(errors ?? answer.status));
  const all = data.user.year, days = [data.user.lately, all].flatMap((c) => c.contributionCalendar.weeks.flatMap((w) => w.contributionDays));
  return { commits: all.totalCommitContributions, total: all.contributionCalendar.totalContributions, counts: Object.fromEntries(days.map((d) => [d.date, d.contributionCount])) };
}

/** Every day between two dates, with its week and weekday (Sunday first, like GitHub). */
const list = (counts, from, n) => Array.from({ length: n }, (_, i) => {
  const date = new Date(from + i * DAY).toISOString().slice(0, 10);
  return { date, count: counts[date] ?? 0, week: Math.floor(i / 7), day: i % 7 };
});

/** The run up to now (today may still be empty) and the longest one. */
function streaks(days) {
  let run = 0, longest = 0;
  for (const d of days) longest = Math.max(longest, (run = d.count ? run + 1 : 0));
  let now = 0;
  for (const d of days.at(-1)?.count ? days.toReversed() : days.slice(0, -1).toReversed()) {
    if (!d.count) break;
    now++;
  }
  return { now, longest };
}

const f = (n) => n.toFixed(1).replace(/\.0$/, "");
const path = (points) => "M" + points.map(([x, y]) => f(x) + " " + f(y)).join("L") + "Z";
const poly = (points, fill, more = "") => `<path d="${path(points)}" fill="${fill}"${more}/>`;
/** The same color with less light on it, leaning warm. */
const shade = (hex, k) => "#" + [1, 3, 5].map((i, n) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k ** [0.75, 1.15, 1][n]).toString(16).padStart(2, "0")).join("");

function draw({ counts, total, commits }) {
  const first = Date.parse(year + "-01-01T00:00:00Z");
  const past = list(counts, first, Math.round((now0 - first) / DAY) + 1);
  const days = list(counts, start, WEEKS * 7);
  const { now, longest } = streaks(past);
  const best = days.reduce((a, b) => (b.count > a.count ? b : a));
  const most = Math.max(1, best.count);

  // One week to the right, one weekday toward the viewer.
  const [ux, uy, vx, vy] = [56, 13.5, -40, 22.5];
  const at = (u, v, up = 0) => [340 + u * ux + v * vx, 318 + u * uy + v * vy - up];
  const slab = [at(-0.25, -0.25), at(WEEKS + 0.25, -0.25), at(WEEKS + 0.25, 7.25), at(-0.25, 7.25)];
  const down = ([x, y]) => [x, y + 22];
  let out = poly([slab[3], slab[2], down(slab[2]), down(slab[3])], LOOK.side) + poly([slab[2], slab[1], down(slab[1]), down(slab[2])], shade(LOOK.side, 0.85)) + poly(slab, LOOK.ground);
  const box = (d, g) => [at(d.week + g, d.day + g), at(d.week + 1 - g, d.day + g), at(d.week + 1 - g, d.day + 1 - g), at(d.week + g, d.day + 1 - g)];
  for (const d of days) out += poly(box(d, 0.08), d.date > today ? LOOK.later : LOOK.plot);

  // Cars keep to the streets. They are drawn first, so buildings in front hide them.
  const car = (from, to, color, secs, wait) => {
    const [a, b] = [at(...from), at(...to)], len = Math.hypot(b[0] - a[0], b[1] - a[1]), [dx, dy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    return `<path class="c" d="M${f(-dx * 7)} ${f(-dy * 7)}L${f(dx * 7)} ${f(dy * 7)}" stroke="${color}" stroke-width="8" stroke-linecap="round" style="--a:${f(a[0])}px,${f(a[1] - 3)}px;--b:${f(b[0])}px,${f(b[1] - 3)}px;animation-duration:${secs}s;animation-delay:-${wait}s"/>`;
  };
  out += car([0, 7.12], [WEEKS, 7.12], "#2350e0", 11, 2) + car([WEEKS, 4], [0, 4], "#ff3b30", 13, 6) + car([5, 0], [5, 7], "#1f9d57", 7, 1) + car([10, 7], [10, 0], "#ffab0a", 8, 4) + car([WEEKS + 0.12, 0], [WEEKS + 0.12, 7], "#47091d", 6, 3);

  let flag = "";
  for (const d of days.toSorted((a, b) => a.week + a.day * 1.6 - b.week - b.day * 1.6)) {
    if (d.date > today) continue;
    if (!d.count) { // An empty plot grows a tree now and then
      if ((d.week * 5 + d.day * 3) % 4) continue;
      const [x, y] = at(d.week + 0.5, d.day + 0.5);
      out += `<g><path d="M${f(x)} ${f(y)}v-12" stroke="#8a4b2a" stroke-width="4"/><circle cx="${f(x)}" cy="${f(y - 19)}" r="11" fill="${LOOK.tree}"/><circle cx="${f(x - 3)}" cy="${f(y - 22)}" r="5" fill="#46c37c"/></g>`;
      continue;
    }
    const tall = 20 + 210 * (d.count / most) ** 0.62, level = Math.min(3, Math.floor(4 * (d.count / most) ** 0.6)), [wall, top] = PAINT[level];
    const base = box(d, 0.13), roof = base.map(([x, y]) => [x, y - tall]), [, b, c, e] = base, [, rb, rc, re] = roof;
    const [front, side] = [shade(wall, 0.97), shade(wall, 0.76)];
    // Windows, on the two walls that face the viewer
    const panes = (p, q, n) => { let w = ""; for (let y = 10; y < tall - 12; y += 17) for (let i = 0; i < n; i++) { const g = 1 / n, [l, r] = [i * g + g * 0.24, (i + 1) * g - g * 0.24], on = (k, up) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k - up]; w += path([on(l, y), on(r, y), on(r, y + 9), on(l, y + 9)]); } return w; };
    const glass = level === 3 ? "#ffe08a" : "#47091d";
    out += `<g class="b" style="animation-delay:${(0.15 + d.week * 0.07 + d.day * 0.03).toFixed(2)}s">${poly([e, c, rc, re], front)}${poly([c, b, rb, rc], side)}${poly(roof, top)}<path d="${panes(e, c, 3)}" fill="${glass}" fill-opacity=".78"/><path d="${panes(c, b, 2)}" fill="${glass}" fill-opacity=".55"/></g>`;
    if (d === best) {
      const [x, y] = [(roof[0][0] + roof[2][0]) / 2, (roof[0][1] + roof[2][1]) / 2];
      flag = `<g class="b" style="animation-delay:1.6s"><path d="M${f(x)} ${f(y)}v-54" stroke="${INK}" stroke-width="3"/><path d="M${f(x)} ${f(y - 54)}l-34 11 34 11z" fill="${LOOK.flag}"/><text x="${f(x + 14)}" y="${f(y - 36)}" font-size="25" font-weight="600">${nice(d.date)}: ${d.count}</text></g>`;
    }
  }

  let months = "";
  for (const d of days) if (d.date.endsWith("-01") || d === days[0]) {
    const [x, y] = at(d.week + (d.day ? 1 : 0), 7.25);
    if (d === days[0] && +d.date.slice(8) > 18) continue;
    months += `<text x="${f(x)}" y="${f(y + 56)}" font-size="25" font-weight="500">${nice(d.date).slice(0, 3)}</text>`;
  }

  const time = new Date().toLocaleString("en-US", { timeZone: ZONE, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const facts = [[commits.toLocaleString("en-US"), "commits"], [now, now === 1 ? "day in a row" : "days in a row"], [longest, "days, longest run"]];
  const side = facts.map(([n, word], i) => { const x = [640, 806, 988][i]; return `<text x="${x}" y="106" font-size="56" font-weight="650" letter-spacing="-2.5">${n}</text><text x="${x}" y="142" font-size="23" font-weight="500">${word}</text>`; }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${total} contributions in ${year}, ${commits} commits, ${now} days in a row, longest run ${longest} days">
<style>@font-face{font-family:G;src:url(data:font/woff2;base64,${FONT});font-weight:100 900}text{font-family:G,sans-serif}.b{animation:b .8s cubic-bezier(.2,.8,.3,1) backwards}@keyframes b{from{opacity:0;transform:translateY(26px)}}.c{animation:c linear infinite;transform:translate(var(--a))}@keyframes c{0%{transform:translate(var(--a));opacity:0}6%,94%{opacity:1}to{transform:translate(var(--b));opacity:0}}@media(prefers-reduced-motion:reduce){.b,.c{animation:none}.c{opacity:0}}</style>
<rect width="${W}" height="${H}" rx="28" fill="#ff8d9f"/>
<g fill="${INK}"><text x="48" y="118" font-size="104" font-weight="680" letter-spacing="-6">${total.toLocaleString("en-US")}</text><text x="52" y="160" font-size="28" font-weight="500">contributions in ${year}</text>${side}${out}${months}${flag}
<text x="${W - 48}" y="${H - 36}" font-size="22" text-anchor="end">Updated ${time}, Cebu time</text></g>
</svg>
`;
}

const args = process.argv.slice(2);
const saved = args[0] === "--data" ? JSON.parse(readFileSync(args[1], "utf8")) : null;
const out = args.at(-1);
const activity = saved ?? (await load(args[0]));
mkdirSync(out, { recursive: true });
writeFileSync(out + "/city.svg", draw(activity));
console.log("Drew " + activity.total + " contributions in " + out);
