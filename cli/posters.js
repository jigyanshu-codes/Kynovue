'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const jpeg = require('jpeg-js');
const store = require('./store');

const PROJECT_POSTERS_DIR = path.join(__dirname, '..', 'data', 'posters');
const USER_POSTERS_DIR = path.join(os.homedir(), '.kynovue', 'posters');

const rawCache = new Map(); // id -> Buffer | null
const halfBlockCache = new Map(); // `${id}:${w}x${h}` -> string[]
const asciiCache = new Map(); // `${id}:${w}x${h}` -> string[]
const accentCache = new Map(); // id -> [r, g, b]
const inFlight = new Set();

const ASCII_RAMP = ' .:-=+*#%@';

function detectProtocol() {
  const forced = String(process.env.KYNOVUE_POSTER_MODE || '').toLowerCase();
  if (forced === 'kitty' || forced === 'iterm2' || forced === 'halfblock' || forced === 'card' || forced === 'ascii') return forced;
  const termProg = String(process.env.TERM_PROGRAM || '').toLowerCase();
  const term = String(process.env.TERM || '').toLowerCase();
  if (process.env.KITTY_WINDOW_ID || process.env.GHOSTTY_RESOURCES_DIR || term.includes('kitty') || termProg.includes('ghostty') || termProg.includes('wezterm')) {
    return 'kitty';
  }
  if (termProg.includes('iterm')) {
    return 'iterm2';
  }
  return 'card';
}

function getAsciiPosterLines(item, width, height, onReady) {
  const id = String(item?.id || '');
  const key = `${id}:${width}x${height}`;
  if (asciiCache.has(key)) return asciiCache.get(key);

  const buf = getPosterBuffer(id);
  if (!buf) {
    ensurePosterFetched(item, onReady);
    return getStyledCardLines(item, width, height, onReady);
  }

  try {
    const img = jpeg.decode(buf, { useTArray: true, tolerantDecoding: true });
    if (img && img.data && img.width && img.height) {
      const lines = [];
      for (let row = 0; row < height; row++) {
        let out = '\x1b[48;2;12;12;16m';
        for (let col = 0; col < width; col++) {
          const x0 = Math.floor((col * img.width) / width);
          const x1 = Math.max(x0 + 1, Math.floor(((col + 1) * img.width) / width));
          const y0 = Math.floor((row * img.height) / height);
          const y1 = Math.max(y0 + 1, Math.floor(((row + 1) * img.height) / height));
          let r = 0, g = 0, b = 0, n = 0;
          const sx = Math.max(1, Math.floor((x1 - x0) / 3));
          const sy = Math.max(1, Math.floor((y1 - y0) / 3));
          for (let y = y0; y < y1; y += sy) {
            const off = y * img.width * 4;
            for (let x = x0; x < x1; x += sx) {
              const i = off + x * 4;
              r += img.data[i];
              g += img.data[i + 1];
              b += img.data[i + 2];
              n++;
            }
          }
          if (!n) { out += ' '; continue; }
          r = Math.round(r / n);
          g = Math.round(g / n);
          b = Math.round(b / n);
          const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          const ch = ASCII_RAMP[Math.min(ASCII_RAMP.length - 1, Math.floor(lum * ASCII_RAMP.length))];
          // Lift dark shadows slightly so ASCII stays crisp on black bg
          const lr = Math.min(255, Math.round(r * 1.12 + 18));
          const lg = Math.min(255, Math.round(g * 1.12 + 18));
          const lb = Math.min(255, Math.round(b * 1.12 + 18));
          out += `\x1b[38;2;${lr};${lg};${lb}m${ch}`;
        }
        lines.push(out + '\x1b[0m');
      }
      if (asciiCache.size > 400) {
        asciiCache.delete(asciiCache.keys().next().value);
      }
      asciiCache.set(key, lines);
      return lines;
    }
  } catch { /* fall through */ }
  return getStyledCardLines(item, width, height, onReady);
}

function getDominantAccent(item) {
  const id = String(item?.id || '');
  if (accentCache.has(id)) return accentCache.get(id);
  const buf = getPosterBuffer(id);
  if (buf) {
    try {
      const img = jpeg.decode(buf, { useTArray: true, tolerantDecoding: true });
      if (img && img.data && img.width && img.height) {
        let r = 0, g = 0, b = 0, n = 0;
        const step = Math.max(1, Math.floor((img.width * img.height) / 160));
        for (let p = 0; p < img.width * img.height; p += step) {
          const i = p * 4;
          const pr = img.data[i], pg = img.data[i + 1], pb = img.data[i + 2];
          const max = Math.max(pr, pg, pb);
          const min = Math.min(pr, pg, pb);
          // Favor saturated mid-tone pixels for rich dark card tints
          if (max > 50 && max - min > 25) {
            r += pr; g += pg; b += pb; n++;
          }
        }
        if (n > 0) {
          const col = [Math.round((r / n) * 0.42), Math.round((g / n) * 0.42), Math.round((b / n) * 0.42)];
          accentCache.set(id, col);
          return col;
        }
      }
    } catch { /* fall through */ }
  }
  // Deterministic subtle crimson/slate fallback hash
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  const palette = [
    [58, 18, 22], [22, 34, 58], [20, 48, 42],
    [48, 28, 56], [56, 36, 18], [28, 36, 48]
  ];
  const col = palette[h % palette.length];
  if (buf) accentCache.set(id, col);
  return col;
}

function getStyledCardLines(item, width, height, onReady) {
  const id = String(item?.id || '');
  if (!getPosterBuffer(id)) ensurePosterFetched(item, onReady);

  const [ar, ag, ab] = getDominantAccent(item);
  const title = String(item?.title || 'Title').replace(/\s+/g, ' ').trim();
  const words = title.split(' ').filter(Boolean);
  const wrapped = [];
  let line = '';
  const maxW = Math.max(4, width - 4);
  for (const w of words) {
    if (!line) line = w.slice(0, maxW);
    else if (line.length + 1 + w.length <= maxW) line += ' ' + w;
    else {
      wrapped.push(line);
      if (wrapped.length >= Math.max(1, height - 2)) break;
      line = w.slice(0, maxW);
    }
  }
  if (line && wrapped.length < Math.max(1, height - 2)) wrapped.push(line);

  const textStart = Math.max(1, Math.floor((height - wrapped.length) / 2));
  const lines = [];
  for (let y = 0; y < height; y++) {
    const shade = y / Math.max(1, height - 1);
    const rr = Math.max(14, Math.round(ar * (1 - shade * 0.55) + 12 * shade));
    const gg = Math.max(14, Math.round(ag * (1 - shade * 0.55) + 12 * shade));
    const bb = Math.max(16, Math.round(ab * (1 - shade * 0.55) + 14 * shade));
    const bg = `\x1b[48;2;${rr};${gg};${bb}m`;

    if (y === 0) {
      const kBadge = `\x1b[38;2;229;9;20m\x1b[1m K\x1b[0m${bg}`;
      const tag = item?.type === 't' ? 'SERIES' : 'FILM';
      const padCount = Math.max(0, width - 2 - tag.length - 1);
      lines.push(`${bg}${kBadge}${' '.repeat(padCount)}\x1b[38;2;195;195;205m${tag} \x1b[0m`);
    } else if (y >= textStart && y < textStart + wrapped.length) {
      const txt = wrapped[y - textStart];
      const padL = Math.max(0, Math.floor((width - txt.length) / 2));
      const padR = Math.max(0, width - txt.length - padL);
      lines.push(`${bg}${' '.repeat(padL)}\x1b[38;2;250;250;252m\x1b[1m${txt}\x1b[0m${bg}${' '.repeat(padR)}\x1b[0m`);
    } else {
      lines.push(`${bg}${' '.repeat(width)}\x1b[0m`);
    }
  }
  return lines;
}

function getLocalPosterPath(id) {
  const clean = String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!clean) return null;
  const p1 = path.join(PROJECT_POSTERS_DIR, `${clean}.jpg`);
  if (fs.existsSync(p1)) return p1;
  const p2 = path.join(USER_POSTERS_DIR, `${clean}.jpg`);
  if (fs.existsSync(p2)) return p2;
  return null;
}

function getPosterBuffer(id) {
  const key = String(id || '');
  if (rawCache.has(key)) return rawCache.get(key);
  const localPath = getLocalPosterPath(key);
  if (localPath) {
    try {
      const buf = fs.readFileSync(localPath);
      rawCache.set(key, buf);
      return buf;
    } catch { /* ignore */ }
  }
  return null;
}

function ensurePosterFetched(item, onReady) {
  const id = String(item?.id || '');
  if (!id || rawCache.has(id) || inFlight.has(id)) return;
  if (getLocalPosterPath(id)) {
    getPosterBuffer(id);
    return;
  }

  inFlight.add(id);
  const candidates = [];
  if (item.poster && /^https:\/\//i.test(item.poster)) candidates.push(item.poster);
  if (/^\d+$/.test(id)) {
    candidates.push(`https://imgcdn.kim/poster/341/${id}.jpg`);
    candidates.push(`https://img.nfmirrorcdn.top/poster/341/${id}.jpg`);
  }

  (async () => {
    const cfg = store.loadConfig();
    for (const url of candidates) {
      try {
        const res = await fetch(url, {
          signal: AbortSignal.timeout(5000),
          headers: {
            'User-Agent': cfg.userAgent,
            Referer: `${cfg.upstreamUrl}/`
          }
        });
        if (!res.ok) continue;
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('jpeg') && !ct.includes('jpg')) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1000) continue;
        rawCache.set(id, buf);
        try {
          fs.mkdirSync(USER_POSTERS_DIR, { recursive: true });
          fs.writeFileSync(path.join(USER_POSTERS_DIR, `${id.replace(/[^a-zA-Z0-9_-]/g, '')}.jpg`), buf);
        } catch { /* ignore cache write errors */ }
        if (typeof onReady === 'function') onReady(id);
        return;
      } catch { /* try next */ }
    }
    rawCache.set(id, null);
  })().finally(() => {
    inFlight.delete(id);
  });
}

function makePlaceholder(title, width, height) {
  const lines = [];
  const label = String(title || 'K').replace(/\s+/g, ' ').trim();
  const mid = Math.floor(height / 2);
  for (let y = 0; y < height; y++) {
    const bg = `\x1b[48;2;${24 + Math.min(28, y * 4)};16;22m`;
    if (y === mid && width >= 6) {
      const text = label.slice(0, width - 2);
      const padL = Math.max(0, Math.floor((width - text.length) / 2));
      const padR = Math.max(0, width - text.length - padL);
      lines.push(`${bg}\x1b[38;2;220;220;225m${' '.repeat(padL)}${text}${' '.repeat(padR)}\x1b[0m`);
    } else {
      lines.push(`${bg}${' '.repeat(width)}\x1b[0m`);
    }
  }
  return lines;
}

function decodeToHalfBlocks(buf, width, height) {
  const img = jpeg.decode(buf, { useTArray: true, tolerantDecoding: true });
  if (!img || !img.data || !img.width || !img.height) return null;

  const srcW = img.width;
  const srcH = img.height;
  const pxW = Math.max(1, width);
  const pxH = Math.max(2, height * 2);

  // Sample average RGB for each target pixel cell
  const sample = (tx, ty) => {
    const x0 = Math.floor((tx * srcW) / pxW);
    const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * srcW) / pxW));
    const y0 = Math.floor((ty * srcH) / pxH);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * srcH) / pxH));
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    const stepX = Math.max(1, Math.floor((x1 - x0) / 3));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 3));
    for (let y = y0; y < y1; y += stepY) {
      const rowOff = y * srcW * 4;
      for (let x = x0; x < x1; x += stepX) {
        const i = rowOff + x * 4;
        r += img.data[i];
        g += img.data[i + 1];
        b += img.data[i + 2];
        n++;
      }
    }
    if (!n) return [20, 20, 24];
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  };

  const lines = [];
  for (let row = 0; row < height; row++) {
    let out = '';
    for (let col = 0; col < pxW; col++) {
      const [tr, tg, tb] = sample(col, row * 2);
      const [br, bg, bb] = sample(col, row * 2 + 1);
      out += `\x1b[38;2;${tr};${tg};${tb};48;2;${br};${bg};${bb}m▀`;
    }
    lines.push(out + '\x1b[0m');
  }
  return lines;
}

function getHalfBlockLines(item, width, height, onReady) {
  const id = String(item?.id || '');
  const key = `${id}:${width}x${height}`;
  if (halfBlockCache.has(key)) return halfBlockCache.get(key);

  const buf = getPosterBuffer(id);
  if (!buf) {
    ensurePosterFetched(item, onReady);
    return makePlaceholder(item?.title, width, height);
  }

  try {
    const lines = decodeToHalfBlocks(buf, width, height);
    if (lines) {
      if (halfBlockCache.size > 400) {
        const firstKey = halfBlockCache.keys().next().value;
        halfBlockCache.delete(firstKey);
      }
      halfBlockCache.set(key, lines);
      return lines;
    }
  } catch { /* fall back to placeholder */ }
  return makePlaceholder(item?.title, width, height);
}

function buildGraphicsOverlay(proto, buf, col, row, width, height) {
  if (!buf || (proto !== 'kitty' && proto !== 'iterm2')) return '';
  const b64 = buf.toString('base64');
  const move = `\x1b[${row};${col}H`;
  if (proto === 'iterm2') {
    return `${move}\x1b]1337;File=inline=1;width=${width};height=${height};preserveAspectRatio=0:${b64}\x07`;
  }
  // Kitty graphics protocol (chunked at 4096 bytes for compatibility)
  const chunkSize = 4096;
  let seq = move;
  for (let i = 0; i < b64.length; i += chunkSize) {
    const chunk = b64.slice(i, i + chunkSize);
    const m = i + chunkSize < b64.length ? 1 : 0;
    if (i === 0) {
      seq += `\x1b_Ga=T,f=100,c=${width},r=${height},q=2,m=${m};${chunk}\x1b\\`;
    } else {
      seq += `\x1b_Gm=${m};${chunk}\x1b\\`;
    }
  }
  return seq;
}

function clearKittyGraphics(proto) {
  if (proto === 'kitty') return '\x1b_Ga=d,d=A,q=2\x1b\\';
  return '';
}

module.exports = {
  detectProtocol,
  getPosterBuffer,
  ensurePosterFetched,
  getHalfBlockLines,
  getAsciiPosterLines,
  getStyledCardLines,
  buildGraphicsOverlay,
  clearKittyGraphics
};
