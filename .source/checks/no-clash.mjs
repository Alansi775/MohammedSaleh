/* No class name declared by two stylesheets.
 *
 * This is here because of a real one. The row of organisation logos
 * was given the class .mark, which was already the name of the
 * wordmark at the top of every page. Nothing failed: the nav simply
 * acquired a grey background and half its opacity, in a place nobody
 * was looking at while working on a section nine screens further
 * down.
 *
 * A collision never announces itself. It looks like a styling bug
 * somewhere unrelated, and it is found by someone sending a
 * screenshot and asking what the grey box is.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import np from 'node:path';

const ROOT = np.join(np.dirname(new URL(import.meta.url).pathname), '..', '..');
const CSS  = np.join(ROOT, 'css');

/* Two sheets sharing a name only matters if a page loads both. The
 * case studies have their own stylesheet and their own page; it is
 * allowed to call something .lbl without asking the home page. */
const PAGES = ['index.html', 'case/omr.html', 'case/pcbai.html']
  .filter(f => existsSync(np.join(ROOT, f)))
  .map(f => ({
    page: f,
    sheets: [...readFileSync(np.join(ROOT, f), 'utf8')
      .matchAll(/<link[^>]+rel=\"stylesheet\"[^>]*href=\"([^\"]+)\"/g)]
      .map(m => np.basename(m[1]))
  }));

/* Shared vocabulary: these are meant to be set in one sheet and used
 * everywhere, so two sheets touching them is not a mistake. */
const SHARED = new Set([
  'wrap', 'sec', 'head', 'kicker', 'mono', 'display', 'reveal', 'reveal-lines',
  'btn', 'btn--solid', 'is-in', 'is-on', 'is-ready', 'rb'
]);

const files = readdirSync(CSS).filter(f => f.endsWith('.css'));
const owner = new Map();            /* class -> [files] */

for (const f of files) {
  const src = readFileSync(np.join(CSS, f), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');        /* comments are not rules */
  const seen = new Set();
  /* What counts is a rule whose subject is the bare class: .thing,
     not .section .thing. A sheet that writes `.fig .lbl` is naming a
     label inside its own figure and can never reach anyone else's,
     so flagging it only teaches people to ignore the check. The
     collision that bites is two sheets both writing `.thing {`. */
  for (const m of src.matchAll(/(^|[{}])([^{}]+)\{/g)) {
    for (const sel of m[2].split(',')) {
      const key = sel.trim().split(/[\s>+~]+/).pop() || '';
      const bare = key.match(/^\.([A-Za-z_][\w-]*)(:[\w-()]+)*$/);
      if (bare && !/[\s>+~]/.test(sel.trim())) seen.add(bare[1]);
    }
  }
  for (const c of seen) {
    if (SHARED.has(c)) continue;
    if (!owner.has(c)) owner.set(c, []);
    owner.get(c).push(f);
  }
}

let bad = 0;
for (const [cls, fs] of [...owner].sort()) {
  if (fs.length < 2) continue;
  for (const { page, sheets } of PAGES) {
    const together = fs.filter(f => sheets.includes(f));
    if (together.length < 2) continue;
    console.error(`  CLASH  .${cls}  —  ${together.join(' + ')}  on ${page}`);
    bad++;
  }
}
console.log(bad
  ? `\n${bad} collision(s): a class claimed by two stylesheets the same page loads`
  : `no class claimed twice on any page (${files.length} stylesheets, ${PAGES.length} pages)`);
process.exit(bad ? 1 : 0);
