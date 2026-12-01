/**
 * The build step behind the `slides/` folder.
 *
 * Drop `1.1-circle.html` in, run the build, and its markup, CSS and JavaScript are
 * inlined into the deck. This plugin is what makes that true: it reads every slide
 * file in `slides/`, takes it apart, scopes the parts that would otherwise be
 * global, and exposes the result as the virtual module `virtual:slides`.
 *
 * ## Naming
 *
 * Every `*.html` file in `slides/` is a slide, **unless its name starts with `_`**.
 * That is how `_template.html` stays out of the deck, and how a beat that has been
 * cut is parked without being deleted.
 *
 * A slide's name is a dot-separated number, a `-`, and a slug:
 *
 *     0.1-openness.html   1.1-circle.html   1.5.1-shot-build.html
 *
 * which is deliberately the same name as the `*.md` spec it implements, so the
 * folder reads as one list and no file has to be cross-referenced to know what it
 * is. Order comes from that number, compared segment by segment — `1` precedes
 * `1.1` precedes `1.1.1`, and `1.2` precedes `1.10`. Inserting a slide therefore
 * never renumbers the ones after it: `1.4.1-…` slots in between `1.4-…` and
 * `1.6-…` on its own.
 *
 * A name that does not parse, or two files claiming the same number, **fail the
 * build by name**. Silently dropping a slide the author believes is in the deck is
 * a worse failure than stopping.
 *
 * ## What happens to each part
 *
 * A slide file is a *fragment* — `<meta>` header, optional `<style>`, markup,
 * optional `<script>`. It may also be a whole document: the document furniture
 * (`<!doctype>`, `<html>`, `<head>`, `<body>`, `<title>`, `<meta charset>`) is
 * stripped, so one of this project's standalone simulation files can be dropped
 * in more or less as it stands.
 *
 *   <meta name="title" …>   read into the slide's metadata, then removed — the
 *                           framework draws the header and footer from it
 *   <style>                 selector-scoped to `#slide-1-1-circle` (see ./scope-css)
 *   <script>                handed over as a string; the runtime executes it with
 *                           a `document` that only sees this slide
 *   src=… / url(…)          relative assets are inlined as data URIs, so the
 *                           built `dist/index.html` stays one self-contained file
 *
 * Assets are inlined here rather than handed to Vite's asset pipeline on purpose:
 * a slide can reference `../diagram-product-overview.svg` from outside the project
 * root, and doing it directly behaves identically in dev and in the build.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname, extname, join } from 'node:path';
import type { Plugin } from 'vite';
import { scopeCss } from './scope-css';

const VIRTUAL_ID = 'virtual:slides';
const RESOLVED_ID = '\0virtual:slides';

/** `<dot-separated number>-<slug>.html`. See the naming note above. */
const SLIDE_NAME = /^(\d+(?:\.\d+)*)-([a-z0-9]+(?:-[a-z0-9]+)*)\.html$/i;

const MIME: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  // A QuickTime recording with H.264 inside. Chrome plays it under the mp4 type
  // (same container family); `video/quicktime` it would refuse.
  '.mov': 'video/mp4',
};

export interface SlideSource {
  /** `slide-1-1-circle` — also the DOM id, and the root the slide's CSS is scoped to. */
  id: string;
  file: string;
  meta: Record<string, string>;
  html: string;
  css: string;
  js: string;
}

/**
 * Compare two dotted numbers segment by segment.
 *
 * A plain string sort gets `1.2` and `1.10` backwards, and a single `parseFloat`
 * cannot tell `1` from `1.0` — or, worse, `1.1` from `1.10`. Segment-wise is the
 * only comparison that matches how the numbers are read out loud. A missing
 * segment counts as below every real one, so `1` sorts before `1.1`.
 */
function compareOrder(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? -1) - (b[i] ?? -1);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * The slide's DOM id, and the root its CSS is scoped to.
 *
 * It cannot simply be the filename any more: `#1.1-circle` is not a selector — it
 * starts with a digit, and the dot would read as a class. Prefixing and flattening
 * the dots gives `slide-1-1-circle`, which is a valid CSS identifier and a valid
 * DOM id, and still says which file it came from when you are in devtools.
 */
function slideId(file: string): string {
  return `slide-${file.replace(/\.html$/i, '').replace(/\./g, '-').toLowerCase()}`;
}

function stripDocumentFurniture(src: string): string {
  return src
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, '')
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\s+charset[^>]*>/gi, '')
    .replace(/<meta\s+name=["']viewport["'][^>]*>/gi, '');
}

/**
 * The named character references worth knowing about here — slide files are
 * written as HTML and the punctuation this deck uses (curly quotes, dashes,
 * arrows) is usually typed as an entity. Metadata is rendered as *text* by the
 * framework, so it has to be decoded or the audience sees `Here&rsquo;s`.
 */
const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  middot: '·',
  times: '×',
  rarr: '→',
  larr: '←',
  deg: '°',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, (all, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X'
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[body.toLowerCase()] ?? all;
  });
}

/** Pull `<meta name="x" content="y">` out of the fragment. */
function takeMeta(src: string): { meta: Record<string, string>; rest: string } {
  const meta: Record<string, string> = {};
  const rest = src.replace(/<meta\b[^>]*>/gi, (tag) => {
    const name = /\bname\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (name && content !== undefined) {
      meta[name.toLowerCase()] = decodeEntities(content);
      return '';
    }
    return tag;
  });
  return { meta, rest };
}

function takeBlocks(src: string, tag: 'style' | 'script'): { blocks: string[]; rest: string } {
  const blocks: string[] = [];
  const re = new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const rest = src.replace(re, (_all, attrs: string, body: string) => {
    if (/\bsrc\s*=/i.test(attrs)) {
      throw new Error(
        `A slide's <${tag} src="…"> cannot be inlined. Paste the file's contents into the slide instead.`,
      );
    }
    blocks.push(body);
    return '';
  });
  return { blocks, rest };
}

function isInlinableUrl(url: string): boolean {
  return !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(url.trim());
}

/** Replace a relative asset reference with a data URI of the file's bytes. */
function inlineAsset(url: string, baseDir: string, warn: (m: string) => void): string {
  const clean = url.trim().split(/[?#]/)[0];
  const file = resolve(baseDir, clean);
  if (!existsSync(file)) {
    warn(`slide asset not found, left as-is: ${url}`);
    return url;
  }
  const ext = extname(file).toLowerCase();
  const mime = MIME[ext];
  if (!mime) {
    warn(`slide asset type ${ext} is not inlinable, left as-is: ${url}`);
    return url;
  }
  if (ext === '.svg') {
    // Percent-encoding keeps SVG readable in devtools and is smaller than base64.
    const text = readFileSync(file, 'utf8').replace(/\s+/g, ' ').trim();
    return `data:image/svg+xml,${encodeURIComponent(text).replace(/'/g, '%27').replace(/"/g, '%22')}`;
  }
  return `data:${mime};base64,${readFileSync(file).toString('base64')}`;
}

function inlineAssetsInHtml(html: string, baseDir: string, warn: (m: string) => void): string {
  return html.replace(
    /\b(src|href|xlink:href)\s*=\s*["']([^"']+)["']/gi,
    (all, attr: string, url: string) =>
      isInlinableUrl(url) ? `${attr}="${inlineAsset(url, baseDir, warn)}"` : all,
  );
}

function inlineAssetsInCss(css: string, baseDir: string, warn: (m: string) => void): string {
  return css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (all, quote: string, url: string) =>
    isInlinableUrl(url) ? `url(${quote}${inlineAsset(url, baseDir, warn)}${quote})` : all,
  );
}

export function parseSlide(
  file: string,
  id: string,
  raw: string,
  baseDir: string,
  warn: (m: string) => void,
): SlideSource {
  const { meta, rest: withoutMeta } = takeMeta(stripDocumentFurniture(raw));
  const { blocks: styles, rest: withoutStyles } = takeBlocks(withoutMeta, 'style');
  const { blocks: scripts, rest: markup } = takeBlocks(withoutStyles, 'script');

  const css = scopeCss(inlineAssetsInCss(styles.join('\n'), baseDir, warn), `#${id}`, id);

  return {
    id,
    file,
    meta,
    html: inlineAssetsInHtml(markup, baseDir, warn).trim(),
    css: css.trim(),
    js: scripts.join('\n;\n').trim(),
  };
}

/** Reporting back to Rollup/Vite — `error` aborts the build, naming the file. */
interface Reporter {
  warn(message: string): void;
  error(message: string): never;
}

export function slidesPlugin(dir = 'slides'): Plugin {
  let slidesDir = '';

  const read = (report: Reporter): SlideSource[] => {
    if (!existsSync(slidesDir)) return [];

    const entries = readdirSync(slidesDir)
      .filter((f: string) => /\.html$/i.test(f) && !f.startsWith('_'))
      .map((file: string) => {
        const match = SLIDE_NAME.exec(file);
        if (!match) {
          report.error(
            `slides/${file} is not a valid slide name. Expected <number>-<slug>.html — ` +
              `e.g. "1.1-circle.html", named after the spec it implements. ` +
              `Prefix it with "_" to keep the file but leave it out of the deck.`,
          );
        }
        return { file, id: slideId(file), order: match[1].split('.').map(Number) };
      });

    // Both clashes are silent-wrong-order bugs at run time, so they stop the build.
    const seenOrder = new Map<string, string>();
    const seenId = new Map<string, string>();
    for (const entry of entries) {
      const orderKey = entry.order.join('.');
      const orderClash = seenOrder.get(orderKey);
      if (orderClash) {
        report.error(
          `slides/${orderClash} and slides/${entry.file} both claim ${orderKey}, ` +
            `so which one comes first would be up to the filesystem. Renumber one of them.`,
        );
      }
      seenOrder.set(orderKey, entry.file);

      const idClash = seenId.get(entry.id);
      if (idClash) {
        report.error(
          `slides/${idClash} and slides/${entry.file} both resolve to the id "${entry.id}", ` +
            `so one slide's CSS would be scoped onto the other. Rename one of them.`,
        );
      }
      seenId.set(entry.id, entry.file);
    }

    return entries
      .sort((a, b) => compareOrder(a.order, b.order))
      .map((entry) =>
        parseSlide(
          entry.file,
          entry.id,
          readFileSync(join(slidesDir, entry.file), 'utf8'),
          slidesDir,
          (m) => report.warn(m),
        ),
      );
  };

  return {
    name: 'keynote-slides',

    configResolved(config) {
      slidesDir = resolve(config.root, dir);
    },

    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },

    load(id) {
      if (id !== RESOLVED_ID) return null;
      const report: Reporter = {
        warn: (m) => this.warn(m),
        error: (m) => this.error(m),
      };
      const slides = read(report);
      if (slides.length === 0) {
        report.warn(`no slide files found in ${slidesDir}`);
      }
      // Every part is emitted as a JSON string: the slide's JavaScript must reach
      // the runtime as source text, untouched by the bundler, because it is
      // executed later against a scoped `document`.
      return `export const slides = ${JSON.stringify(slides, null, 2)};\n`;
    },

    configureServer(server) {
      server.watcher.add(slidesDir);
      const reload = (file: string) => {
        if (dirname(resolve(file)) !== slidesDir) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', reload);
      server.watcher.on('change', reload);
      server.watcher.on('unlink', reload);
    },
  };
}
