import express from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.NODE_ENV === 'production' && process.env.PORT ? Number(process.env.PORT) : 3000;
const HOST = '0.0.0.0';

app.disable('x-powered-by');

const htmlPath = path.join(__dirname, 'index.html');
const imagesDir = path.join(__dirname, 'src', 'assets', 'images');
const publicAssetsDir = path.join(__dirname, 'public', 'assets', 'aistudio');

let cachedHtml = {
  mtimeMs: 0,
  raw: Buffer.alloc(0),
  gzip: Buffer.alloc(0),
  br: Buffer.alloc(0),
  etag: ''
};

function loadHtmlCache() {
  const stat = fs.statSync(htmlPath);
  if (stat.mtimeMs === cachedHtml.mtimeMs && cachedHtml.raw.length > 0) {
    return cachedHtml;
  }
  const raw = fs.readFileSync(htmlPath);
  const gzip = zlib.gzipSync(raw, { level: zlib.constants.Z_BEST_COMPRESSION });
  const br = zlib.brotliCompressSync(raw, {
    params: {
      [zlib.constants.BROTLI_PARAM_QUALITY]: 6
    }
  });
  const etag = `W/"${raw.length.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  cachedHtml = { mtimeMs: stat.mtimeMs, raw, gzip, br, etag };
  return cachedHtml;
}

// Warm cache at boot for sub-millisecond TTFB
loadHtmlCache();

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

app.use(
  '/src/assets/images',
  express.static(imagesDir, {
    immutable: true,
    maxAge: '365d',
    etag: true,
    lastModified: true,
    dotfiles: 'ignore'
  })
);

app.use(
  '/assets/aistudio',
  express.static(publicAssetsDir, {
    maxAge: '7d',
    etag: true,
    lastModified: true,
    dotfiles: 'ignore'
  })
);

function sendOptimizedHtml(req, res, statusCode = 200) {
  const entry = loadHtmlCache();
  res.status(statusCode);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=600');
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('ETag', entry.etag);

  if (statusCode === 200 && req.headers['if-none-match'] === entry.etag) {
    res.status(304).end();
    return;
  }

  const accept = String(req.headers['accept-encoding'] || '');
  if (accept.includes('br')) {
    res.setHeader('Content-Encoding', 'br');
    res.end(entry.br);
  } else if (accept.includes('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    res.end(entry.gzip);
  } else {
    res.end(entry.raw);
  }
}

function getMaritimeWatch(utcDate) {
  const h = utcDate.getUTCHours();
  const m = utcDate.getUTCMinutes();
  const watchDefs = [
    { start: 0, name: 'Middle Watch' },
    { start: 4, name: 'Morning Watch' },
    { start: 8, name: 'Forenoon Watch' },
    { start: 12, name: 'Afternoon Watch' },
    { start: 16, name: 'First Dog Watch' },
    { start: 18, name: 'Second Dog Watch' },
    { start: 20, name: 'First Watch' }
  ];
  let watch = watchDefs[0].name;
  let watchStart = 0;
  for (const def of watchDefs) {
    if (h >= def.start) {
      watch = def.name;
      watchStart = def.start;
    }
  }
  const minsIntoWatch = (h - watchStart) * 60 + m;
  const bellCount = Math.min(8, Math.max(1, Math.floor(minsIntoWatch / 30) + 1));
  return {
    watch,
    bells: bellCount,
    bellLabel: `${bellCount} ${bellCount === 1 ? 'bell' : 'bells'}`
  };
}

app.get('/api/realtime', (_req, res) => {
  const now = new Date();
  const watch = getMaritimeWatch(now);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    epochMs: now.getTime(),
    isoUtc: now.toISOString(),
    watch: watch.watch,
    bells: watch.bells,
    bellLabel: watch.bellLabel,
    uptimeSec: Math.round(process.uptime())
  });
});

app.get(['/', '/index.html'], (req, res) => {
  sendOptimizedHtml(req, res, 200);
});

app.use((req, res) => {
  sendOptimizedHtml(req, res, 404);
});

app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://${HOST}:${PORT}`);
});
