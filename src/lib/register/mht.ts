/**
 * The official instructions for use are Word documents saved as MHT (MHTML):
 * one MIME message holding the page and its pictures. This unpacks one and
 * cleans the page down to plain, safe HTML: text, headings, lists, tables and
 * embedded pictures. No scripts, styles, links or outside resources survive.
 */
import sanitizeHtml from 'sanitize-html';

type Part = { headers: Map<string, string>; body: Buffer };

/** Header block → lower-cased names (continuation lines joined). */
function readHeaders(block: string): Map<string, string> {
  const headers = new Map<string, string>();
  for (const line of block.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) headers.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());
  }
  return headers;
}

/** "text/html; charset=\"us-ascii\"" → the charset parameter. */
const param = (value: string | undefined, name: string) =>
  new RegExp(`${name}\\s*=\\s*"?([^";]+)"?`, 'i').exec(value ?? '')?.[1];

export function decodeQuotedPrintable(text: string): Buffer {
  const bytes: number[] = [];
  const src = text.replace(/=\r?\n/g, '');
  for (let i = 0; i < src.length; i++) {
    const hex = src[i] === '=' ? src.slice(i + 1, i + 3) : '';
    if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      i += 2;
    } else {
      const code = src.charCodeAt(i);
      bytes.push(code < 256 ? code : 63);
    }
  }
  return Buffer.from(bytes);
}

/** Split an MHT file into its parts, bodies decoded (quoted-printable, base64). */
export function parseMht(file: Buffer): Part[] {
  // MIME is ASCII on the wire; latin1 keeps every byte as one character.
  const text = file.toString('latin1');
  const split = text.search(/\r?\n\r?\n/);
  if (split < 0) return [];
  const boundary = param(readHeaders(text.slice(0, split)).get('content-type'), 'boundary');
  if (!boundary) return [];
  const parts: Part[] = [];
  for (const chunk of text.split(`--${boundary}`).slice(1)) {
    if (chunk.startsWith('--')) break;
    const at = chunk.search(/\r?\n\r?\n/);
    if (at < 0) continue;
    const headers = readHeaders(chunk.slice(0, at).replace(/^\r?\n/, ''));
    const raw = chunk
      .slice(at)
      .replace(/^\r?\n\r?\n/, '')
      .replace(/\r?\n$/, '');
    const encoding = (headers.get('content-transfer-encoding') ?? '').toLowerCase();
    const body =
      encoding === 'base64'
        ? Buffer.from(raw.replace(/\s+/g, ''), 'base64')
        : encoding === 'quoted-printable'
          ? decodeQuotedPrintable(raw)
          : Buffer.from(raw, 'latin1');
    parts.push({ headers, body });
  }
  return parts;
}

const decode = (body: Buffer, charset: string | undefined) => {
  const cs = (charset ?? '').toLowerCase();
  // us-ascii pages carry Cyrillic as &#1053; entities; anything else is decoded as declared.
  const label = !cs || cs === 'us-ascii' ? 'windows-1251' : cs;
  try {
    return new TextDecoder(label).decode(body);
  } catch {
    return new TextDecoder('windows-1251').decode(body);
  }
};

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif']);
const MAX_IMAGE = 500_000;

/** The instruction's page as clean HTML, or null when the file holds no page. */
export function instructionHtml(file: Buffer): string | null {
  const parts = parseMht(file);
  const page = parts.find((p) => /^text\/html/i.test(p.headers.get('content-type') ?? ''));
  if (!page) return null;
  const html = decode(page.body, param(page.headers.get('content-type'), 'charset'));

  // Pictures, by file name ("image001.png"), as data: URLs.
  const images = new Map<string, string>();
  for (const p of parts) {
    const type = (p.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const name = (p.headers.get('content-location') ?? '').split(/[\\/]/).pop();
    if (IMAGE_TYPES.has(type) && name && p.body.length <= MAX_IMAGE)
      images.set(name.toLowerCase(), `data:${type};base64,${p.body.toString('base64')}`);
  }

  return sanitizeHtml(html, {
    allowedTags: [
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'p',
      'br',
      'b',
      'strong',
      'i',
      'em',
      'u',
      'sub',
      'sup',
      'ul',
      'ol',
      'li',
      'table',
      'thead',
      'tbody',
      'tr',
      'td',
      'th',
      'img',
    ],
    allowedAttributes: {
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
      img: ['src', 'alt'],
    },
    allowedSchemes: [],
    allowedSchemesByTag: { img: ['data'] },
    allowProtocolRelative: false,
    transformTags: {
      // Only pictures packed in the file itself; anything pointing elsewhere is dropped.
      img: (tagName, attribs): sanitizeHtml.Tag => {
        const name = (attribs.src ?? '').split(/[\\/]/).pop()?.toLowerCase() ?? '';
        const src = images.get(name);
        const none: Record<string, string> = {};
        return src
          ? { tagName, attribs: { src, alt: attribs.alt ?? '' } }
          : { tagName: 'span', attribs: none };
      },
    },
    // Word's spacer paragraphs.
    exclusiveFilter: (frame) =>
      frame.tag === 'p' && !frame.text.replace(/[\s ]/g, '') && !frame.mediaChildren.length,
  });
}
