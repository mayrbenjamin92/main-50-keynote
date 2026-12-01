/**
 * Scope a slide's CSS to that slide's own root element.
 *
 * A slide file is dropped in whole — including the `:root { … }` token block and
 * the `body { … }` rule that every simulation in this project carries. Injected
 * as-is those would restyle the deck itself, so every selector is rewritten to
 * live under the slide's root:
 *
 *   :root / html / body   →   #slide-1-1-circle   (they *are* the slide's root)
 *   .stage                →   #slide-1-1-circle .stage
 *   *                     →   #slide-1-1-circle, #slide-1-1-circle *
 *   @media / @supports    →   recursed into
 *   @keyframes pulse      →   @keyframes slide-1-1-circle-pulse  (+ every reference)
 *   @font-face / @import  →   passed through untouched
 *
 * The `#id` prefix also settles specificity: a slide always outranks `deck.css`
 * without needing `!important` anywhere.
 *
 * This is a deliberately small hand-rolled pass rather than a PostCSS dependency
 * — it only ever sees hand-written slide CSS, and being able to read the whole
 * transform in one sitting is worth more here than exhaustive spec coverage.
 */

/** At-rules whose body is itself a list of rules, so we recurse into them. */
const NESTED_AT_RULES = new Set(['media', 'supports', 'container', 'layer', 'document', 'scope']);

/** At-rules we must not touch: their "selectors" are not selectors. */
const OPAQUE_AT_RULES = new Set(['font-face', 'page', 'property', 'counter-style', 'viewport']);

/**
 * Walk `css` from `i`, returning the index just past the matching close brace.
 * Understands strings, comments and nesting, so a `}` inside `content: "}"`
 * doesn't end the block early.
 */
function findBlockEnd(css: string, start: number): number {
  let depth = 0;
  for (let i = start; i < css.length; i++) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? css.length : end + 1;
    } else if (c === '"' || c === "'") {
      i = skipString(css, i);
    } else if (c === '{') {
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return css.length;
}

/** Index of the closing quote for the string opening at `i`. */
function skipString(css: string, i: number): number {
  const quote = css[i];
  for (let j = i + 1; j < css.length; j++) {
    if (css[j] === '\\') j++;
    else if (css[j] === quote) return j;
  }
  return css.length;
}

/** Split on `sep` at nesting depth zero — commas inside `:is(a, b)` stay put. */
function splitTopLevel(input: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"' || c === "'") i = skipString(input, i);
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === sep && depth === 0) {
      out.push(input.slice(last, i));
      last = i + 1;
    }
  }
  out.push(input.slice(last));
  return out;
}

/**
 * Rewrite one complex selector to sit under `root`.
 *
 * `:root`, `html` and `body` are *replaced* rather than prefixed, because in a
 * slide they refer to the thing the slide root now is — `body.dark .x` becomes
 * `#slide-1-1-circle.dark .x`, which keeps any state classes the slide sets on itself.
 */
function prefixSelector(selector: string, root: string): string {
  const sel = selector.trim();
  if (!sel) return sel;

  // Never touch a nested-selector `&`, or an at-rule prelude that slipped in.
  if (sel.startsWith('@')) return sel;

  const documentRoot = /^(:root|html|body)(?![\w-])/.exec(sel);
  if (documentRoot) return root + sel.slice(documentRoot[0].length);

  // The universal selector has to cover the root itself as well as its subtree,
  // otherwise a slide's `* { box-sizing: border-box }` would skip its own root.
  if (sel === '*') return `${root}, ${root} *`;

  return `${root} ${sel}`;
}

function prefixSelectorList(selectorList: string, root: string): string {
  return splitTopLevel(selectorList, ',')
    .map((s) => prefixSelector(s, root))
    .filter(Boolean)
    .join(', ');
}

/** Collect every `@keyframes` name declared in this stylesheet. */
function collectKeyframeNames(css: string): string[] {
  const names: string[] = [];
  const re = /@(?:-webkit-)?keyframes\s+("[^"]*"|'[^']*'|[\w-]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    names.push(m[1].replace(/^["']|["']$/g, ''));
  }
  return names;
}

/**
 * Rename animation references inside a declaration block.
 *
 * Two slides may each define `@keyframes pulse`; without this the second
 * definition would silently win for both, because keyframe names are global no
 * matter how well the selectors are scoped.
 */
function renameAnimations(declarations: string, renames: Map<string, string>): string {
  if (renames.size === 0) return declarations;
  return declarations.replace(
    /(^|;)(\s*(?:-webkit-)?animation(?:-name)?\s*:)([^;]*)/gi,
    (_all, lead: string, prop: string, value: string) => {
      let next = value;
      for (const [from, to] of renames) {
        next = next.replace(new RegExp(`(^|[\\s,])${escapeRegExp(from)}(?=$|[\\s,])`, 'g'), `$1${to}`);
      }
      return lead + prop + next;
    },
  );
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function transformRules(css: string, root: string, renames: Map<string, string>): string {
  let out = '';
  let i = 0;

  while (i < css.length) {
    // Comments and whitespace pass straight through, so the output stays readable.
    if (css[i] === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      const stop = end === -1 ? css.length : end + 2;
      out += css.slice(i, stop);
      i = stop;
      continue;
    }
    if (/\s/.test(css[i])) {
      out += css[i++];
      continue;
    }

    // Read the prelude up to the `{` that opens this rule, or the `;` that ends
    // a statement at-rule such as `@import url(…);`.
    let j = i;
    let brace = -1;
    let semi = -1;
    for (; j < css.length; j++) {
      const c = css[j];
      if (c === '"' || c === "'") j = skipString(css, j);
      else if (c === '/' && css[j + 1] === '*') {
        const end = css.indexOf('*/', j + 2);
        j = end === -1 ? css.length : end + 1;
      } else if (c === '{') {
        brace = j;
        break;
      } else if (c === ';') {
        semi = j;
        break;
      }
    }

    if (brace === -1) {
      // A statement at-rule, or trailing junk. Either way, emit verbatim.
      const stop = semi === -1 ? css.length : semi + 1;
      out += css.slice(i, stop);
      i = stop;
      continue;
    }

    const prelude = css.slice(i, brace);
    const blockEnd = findBlockEnd(css, brace);
    const body = css.slice(brace + 1, blockEnd - 1);

    if (prelude.trimStart().startsWith('@')) {
      const name = /^\s*@(-webkit-)?([\w-]+)/.exec(prelude)?.[2]?.toLowerCase() ?? '';

      if (NESTED_AT_RULES.has(name)) {
        out += `${prelude}{${transformRules(body, root, renames)}}`;
      } else if (name === 'keyframes') {
        // Body is a list of percentage keyframes, not selectors — leave it, but
        // rename the animation itself.
        let renamedPrelude = prelude;
        for (const [from, to] of renames) {
          renamedPrelude = renamedPrelude.replace(
            new RegExp(`(@(?:-webkit-)?keyframes\\s+)(["']?)${escapeRegExp(from)}\\2(?=\\s*$)`),
            `$1$2${to}$2`,
          );
        }
        out += `${renamedPrelude}{${body}}`;
      } else if (OPAQUE_AT_RULES.has(name)) {
        out += `${prelude}{${body}}`;
      } else {
        // Unknown at-rule: recursing is the safer guess than mangling selectors.
        out += `${prelude}{${transformRules(body, root, renames)}}`;
      }
    } else {
      out += `${prefixSelectorList(prelude, root)}{${renameAnimations(body, renames)}}`;
    }

    i = blockEnd;
  }

  return out;
}

/**
 * @param css   the slide's raw stylesheet
 * @param root  the slide's root selector, e.g. `#slide-1-1-circle`
 * @param ns    prefix for keyframe names, normally the slide id
 */
export function scopeCss(css: string, root: string, ns: string): string {
  const renames = new Map<string, string>();
  for (const name of collectKeyframeNames(css)) {
    renames.set(name, `${ns}-${name}`);
  }
  return transformRules(css, root, renames);
}
