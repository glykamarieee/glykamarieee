// Draws this year on GitHub as a small city, light and dark. Every day is a plot
// of land, and the more contributions that day had, the taller its building.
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
const [W, H] = [1200, 640];

const LOOKS = {
  light: { back: ["#dcebf7", "#f6f3ea"], text: "#15202b", soft: "#526273", ground: "#eef1ee", side: "#c3ccd0", plot: "#dfe5e2", later: "#e7ebe8", steps: ["#8dbcf0", "#4f8fe6", "#2467cb", "#0c4399"], flag: "#d9480f", floor: "rgb(255 255 255/.35)" },
  dark: { back: ["#0b1622", "#1a2b3c"], text: "#f2f6fa", soft: "#a3b4c5", ground: "#1c2a38", side: "#0c141d", plot: "#273747", later: "#213040", steps: ["#2d5996", "#3f7bcd", "#66a1f0", "#acd0ff"], flag: "#ffb454", floor: "rgb(255 214 130/.5)" },
};

const QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      contributionCalendar { totalContributions weeks { contributionDays { contributionCount date } } }
    }
  }
}`;

/** Today in Cebu, as 2026-12-24. */
const today = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date());
const year = today.slice(0, 4);
const nice = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

async function load(login) {
  const answer = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${process.env.GITHUB_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { login, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` } }),
    signal: AbortSignal.timeout(30_000),
  });
  const { data, errors } = await answer.json();
  if (!data?.user) throw new Error(`GitHub did not answer: ${JSON.stringify(errors ?? answer.status)}`);
  const { totalCommitContributions: commits, contributionCalendar: c } = data.user.contributionsCollection;
  return { commits, total: c.totalContributions, counts: Object.fromEntries(c.weeks.flatMap((w) => w.contributionDays).map((d) => [d.date, d.contributionCount])) };
}

/** Every day of the year, with its week and weekday (Sunday first, like GitHub). */
function calendar(counts) {
  const first = new Date(`${year}-01-01T00:00:00Z`);
  const lead = first.getUTCDay();
  const days = [];
  for (let n = 0; ; n++) {
    const at = new Date(first.getTime() + n * 86_400_000);
    if (at.getUTCFullYear() !== first.getUTCFullYear()) return days;
    const date = at.toISOString().slice(0, 10);
    days.push({ date, count: counts[date] ?? 0, week: Math.floor((n + lead) / 7), day: at.getUTCDay() });
  }
}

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
const poly = (points, fill, more = "") => `<path d="M${points.map(([x, y]) => `${f(x)} ${f(y)}`).join("L")}Z" fill="${fill}"${more}/>`;
/** The same color with less light on it. */
const shade = (hex, k) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("")}`;

function draw({ counts, total, commits }, look) {
  const days = calendar(counts);
  const past = days.filter((d) => d.date <= today);
  const { now, longest } = streaks(past);
  const best = past.reduce((a, b) => (b.count > a.count ? b : a), past[0]);
  const most = Math.max(1, best.count);

  // One week to the right, one weekday toward the viewer.
  const [ux, uy, vx, vy] = [19.4, 3.1, -11.5, 11.5];
  const at = (u, v, up = 0) => [118 + u * ux + v * vx, 318 + u * uy + v * vy - up];
  const weeks = days.at(-1).week + 1;
  const slab = [at(-0.7, -0.7), at(weeks + 0.7, -0.7), at(weeks + 0.7, 7.7), at(-0.7, 7.7)];
  const down = ([x, y]) => [x, y + 16];
  let out = poly([slab[3], slab[2], down(slab[2]), down(slab[3])], look.side) + poly([slab[2], slab[1], down(slab[1]), down(slab[2])], shade(look.side, 0.86)) + poly(slab, look.ground);

  const towers = [];
  for (const d of days) {
    const [u, v, g] = [d.week, d.day, 0.1];
    const base = [at(u + g, v + g), at(u + 1 - g, v + g), at(u + 1 - g, v + 1 - g), at(u + g, v + 1 - g)];
    if (!d.count) out += poly(base, d.date > today ? look.later : look.plot);
    else towers.push({ ...d, base });
  }
  towers.sort((a, b) => a.week + a.day - b.week - b.day || a.week - b.week);
  let flag = "";
  for (const d of towers) {
    const tall = 9 + 185 * (d.count / most) ** 0.72;
    const color = look.steps[Math.min(3, Math.floor(4 * (d.count / most) ** 0.6))];
    const roof = d.base.map(([x, y]) => [x, y - tall]);
    const [, b, c, e] = d.base, [, rb, rc, re] = roof;
    let floors = "";
    for (let y = 11; y < tall - 4; y += 9) floors += `M${f(e[0] + 2)} ${f(e[1] - y)}L${f(c[0] - 2)} ${f(c[1] - y)}`;
    out += `<g class="b" style="animation-delay:${(0.2 + d.week * 0.022).toFixed(2)}s">${poly([e, c, rc, re], shade(color, 0.86))}${poly([c, b, rb, rc], shade(color, 0.68))}${poly(roof, color)}${floors ? `<path d="${floors}" stroke="${look.floor}" stroke-width="2.5"/>` : ""}</g>`;
    if (d === best || d.date === best.date) {
      const [x, y] = [(roof[0][0] + roof[2][0]) / 2, (roof[0][1] + roof[2][1]) / 2];
      flag = `<g class="b" style="animation-delay:1.6s"><path d="M${f(x)} ${f(y)}v-44" stroke="${look.text}" stroke-width="2.5"/><path d="M${f(x)} ${f(y - 44)}l-26 8 26 8z" fill="${look.flag}"/><text x="${f(x - 36)}" y="${f(y - 30)}" text-anchor="end" font-size="22" font-weight="600">Busiest day: ${nice(d.date)}, ${d.count}</text></g>`;
    }
  }

  let months = "";
  for (let m = 0; m < 12; m++) {
    const start = days.find((d) => +d.date.slice(5, 7) === m + 1);
    const [x, y] = at(start.week + (start.day ? 1 : 0), 7.7);
    months += `<text x="${f(x)}" y="${f(y + 44)}" font-size="20" fill="${look.soft}">${nice(start.date).slice(0, 3)}</text>`;
  }

  const time = new Date().toLocaleString("en-US", { timeZone: ZONE, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const facts = [[commits.toLocaleString("en-US"), "commits"], [now, now === 1 ? "day in a row" : "days in a row"], [longest, "days, longest streak"]];
  const side = facts.map(([n, word], i) => `<text x="${[640, 808, 984][i]}" y="98" font-size="50" font-weight="650" letter-spacing="-2">${n}</text><text x="${[640, 808, 984][i]}" y="130" font-size="20" fill="${look.soft}">${word}</text>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${total} contributions in ${year}, ${commits} commits, ${now} days in a row, longest streak ${longest} days. Busiest day ${nice(best.date)} with ${best.count}.">
<style>@font-face{font-family:G;src:url(data:font/woff2;base64,${FONT});font-weight:100 900}text{font-family:G,sans-serif}.b{animation:b .7s cubic-bezier(.2,.8,.3,1) backwards}@keyframes b{from{opacity:0;transform:translateY(16px)}}@media(prefers-reduced-motion:reduce){.b{animation:none}}</style>
<defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${look.back[0]}"/><stop offset="1" stop-color="${look.back[1]}"/></linearGradient></defs>
<rect width="${W}" height="${H}" rx="28" fill="url(#s)"/>
<g fill="${look.text}"><text x="48" y="112" font-size="96" font-weight="680" letter-spacing="-5">${total.toLocaleString("en-US")}</text><text x="50" y="152" font-size="26" font-weight="500">contributions in ${year}</text>${side}${out}${flag}${months}</g>
<text x="48" y="${H - 34}" font-size="20" fill="${look.soft}">Updated ${time}, Cebu time</text>
</svg>
`;
}

const args = process.argv.slice(2);
const saved = args[0] === "--data" ? JSON.parse(readFileSync(args[1], "utf8")) : null;
const out = args.at(-1);
const activity = saved ?? (await load(args[0]));
mkdirSync(out, { recursive: true });
for (const [name, look] of Object.entries(LOOKS)) writeFileSync(`${out}/city-${name}.svg`, draw(activity, look));
console.log(`Drew ${activity.total} contributions in ${out}`);
