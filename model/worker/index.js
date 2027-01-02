/**
 * Station Designer Studio Worker entry point.
 *
 * Served at https://stationdesigner.com/studio/ (and on its own *.workers.dev
 * root). Strips the `/studio` prefix before resolving static assets or R2
 * objects:
 *
 *   /studio              -> 308 /studio/
 *   /studio/             -> /trains.html (Trains is the default tab)
 *   /studio/trains       -> 308 /studio/
 *   /studio/vehicles     -> 308 /studio/vehicles.html
 *   /studio/cars         -> 308 /studio/vehicles.html
 *   /studio/people       -> 308 /studio/anime-people.html
 *   /studio/sounds       -> 308 /studio/sounds.html
 *   /studio/anime-people/*       -> R2 bucket `STUDIO_ASSETS` (key: `anime-people/*`)
 *   /studio/vehicle-models/*     -> R2 bucket `STUDIO_ASSETS` (key: `vehicle-models/*`)
 *   /studio/train-unity-models/* -> R2 bucket `STUDIO_ASSETS` (key: `train-unity-models/*`)
 *   /studio/train-unity-tiers/*  -> R2 bucket `STUDIO_ASSETS` (key: `train-unity-tiers/*`)
 *   /studio/train-previews/*     -> R2 bucket `STUDIO_ASSETS` (key: `train-previews/*`)
 *   everything else      -> Worker Static Assets (`model/dist-studio/`)
 */

import r2Versions from './r2-versions.json' with { type: 'json' };

const R2_PREFIXES = ['/anime-people/', '/vehicle-models/', '/train-unity-models/', '/train-unity-tiers/', '/train-previews/'];

const MIME_BY_EXT = {
  '.bin': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

function contentTypeForKey(key, r2ContentType) {
  if (r2ContentType && r2ContentType !== 'application/octet-stream') return r2ContentType;
  const dot = key.lastIndexOf('.');
  if (dot >= 0) {
    const ext = key.slice(dot).toLowerCase();
    if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  }
  return r2ContentType || 'application/octet-stream';
}

function isR2AssetPath(pathname) {
  return R2_PREFIXES.some(prefix => pathname.startsWith(prefix));
}

function normalizeR2Key(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const stripped = decoded.replace(/^\/+/, '');
  if (!stripped || stripped.includes('..') || stripped.includes('\\')) return null;
  return stripped;
}

async function serveFromR2(request, env, ctx, key, requestedVersion) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  const bucket = env.STUDIO_ASSETS;
  const hasVersionQuery = Boolean(requestedVersion);
  const versionMap = env.R2_VERSIONS || r2Versions;
  const cacheVersion = requestedVersion || versionMap?.[key] || '';
  const cacheControl = hasVersionQuery
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=86400, s-maxage=604800';

  const hasRange = request.headers.has('range');
  const edgeCache = typeof caches !== 'undefined' && caches?.default ? caches.default : null;
  // Canonicalize cache key by R2 object + version so /studio/ and /studio/en/ share one Edge Cache entry,
  // while updated R2 versions bypass stale entries immediately.
  const cacheUrl = cacheVersion
    ? `https://studio-r2-cache.internal/${key}?v=${encodeURIComponent(cacheVersion)}`
    : `https://studio-r2-cache.internal/${key}`;
  const cacheKey = edgeCache && request.method === 'GET' && !hasRange
    ? new Request(cacheUrl, { method: 'GET' })
    : null;

  if (cacheKey) {
    const cached = await edgeCache.match(cacheKey);
    if (cached) {
      const inm = request.headers.get('if-none-match');
      const etag = cached.headers.get('etag');
      if (inm && etag && inm === etag) {
        return new Response(null, { status: 304, headers: cached.headers });
      }
      return cached;
    }
  }

  if (request.method === 'HEAD') {
    const head = await bucket.head(key);
    if (!head) return new Response('Not Found', { status: 404 });
    const headers = new Headers();
    head.writeHttpMetadata?.(headers);
    headers.set('Content-Type', contentTypeForKey(key, head.httpMetadata?.contentType));
    headers.set('Content-Length', String(head.size));
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Cache-Control', cacheControl);
    if (head.httpEtag) headers.set('ETag', head.httpEtag);
    return new Response(null, { status: 200, headers });
  }

  const obj = await bucket.get(key, {
    onlyIf: request.headers,
    ...(hasRange ? { range: request.headers } : {}),
  });
  if (!obj) return new Response('Not Found', { status: 404 });

  const headers = new Headers();
  obj.writeHttpMetadata?.(headers);
  headers.set('Content-Type', contentTypeForKey(key, obj.httpMetadata?.contentType));
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', cacheControl);
  if (obj.httpEtag) headers.set('ETag', obj.httpEtag);

  // Conditional request matched (e.g. If-None-Match) — R2 returns object without body
  if (!('body' in obj) || obj.body == null) {
    return new Response(null, { status: 304, headers });
  }

  if (hasRange && obj.range && typeof obj.range.offset === 'number' && typeof obj.range.length === 'number') {
    const start = obj.range.offset;
    const end = start + obj.range.length - 1;
    headers.set('Content-Range', `bytes ${start}-${end}/${obj.size}`);
    headers.set('Content-Length', String(obj.range.length));
    return new Response(obj.body, { status: 206, headers });
  }

  headers.set('Content-Length', String(obj.size));
  const response = new Response(obj.body, { status: 200, headers });
  if (cacheKey) {
    const putPromise = edgeCache.put(cacheKey, response.clone());
    if (ctx?.waitUntil) ctx.waitUntil(putPromise);
    else await putPromise;
  }
  return response;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const prefix = env.ASSET_PREFIX ?? '';
    const mine = prefix !== '' && (url.pathname === prefix || url.pathname.startsWith(prefix + '/'));

    let rest = mine ? url.pathname.slice(prefix.length) : url.pathname;
    const base = mine ? prefix : '';

    // Bare /studio or /studio/index.html -> /studio/ so relative `./assets/...` resolve cleanly.
    if (rest === '' || rest === '/index.html') {
      url.pathname = base + '/';
      return Response.redirect(url.toString(), 308);
    }

    // English language pin: /studio/en or /studio/en/index.html -> 308 /studio/en/
    if (rest === '/en' || rest === '/en/index.html') {
      url.pathname = base + '/en/';
      return Response.redirect(url.toString(), 308);
    }

    const english = rest.startsWith('/en/');
    if (english) rest = rest.slice(3);
    const langBase = base + (english ? '/en' : '');

    // Friendly tab aliases (preserve /en when present)
    if (rest === '/trains' || rest === '/trains/') {
      url.pathname = langBase + '/';
      return Response.redirect(url.toString(), 308);
    }
    if (rest === '/vehicles' || rest === '/vehicles/' || rest === '/cars' || rest === '/cars/') {
      url.pathname = langBase + '/vehicles.html';
      return Response.redirect(url.toString(), 308);
    }
    if (rest === '/people' || rest === '/people/') {
      url.pathname = langBase + '/anime-people.html';
      return Response.redirect(url.toString(), 308);
    }
    if (rest === '/sounds' || rest === '/sounds/') {
      url.pathname = langBase + '/sounds.html';
      return Response.redirect(url.toString(), 308);
    }

    // Default studio root serves Trains (trains.html)
    if (rest === '/') {
      rest = '/trains.html';
    }

    // Heavy 3D binaries & textures are served from Cloudflare R2 (with Edge Cache)
    if (isR2AssetPath(rest) && env.STUDIO_ASSETS) {
      const key = normalizeR2Key(rest);
      if (!key) return new Response('Bad Request', { status: 400 });
      return serveFromR2(request, env, ctx, key, url.searchParams.get('v') || '');
    }

    url.pathname = rest;
    return env.ASSETS.fetch(new Request(url, request));
  },
};
