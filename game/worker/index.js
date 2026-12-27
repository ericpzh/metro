/**
 * The game's Worker entry point.
 *
 * The game is served at https://stationdesigner.com/game/ (English:
 * /game/en/). Assets sit at the root of the Worker, so the `/game` prefix has to
 * be stripped before the asset layer sees it.
 *
 * With `assets` configured and no `run_worker_first`, this handler only runs
 * when no static asset matches. Prefixed paths never match (the assets are at
 * the root), so every prefixed request lands here.
 *
 * The Worker's own https://metro-game.<account>.workers.dev root keeps working
 * at the same time: non-prefixed requests fall straight through to the assets.
 */
const CLIENT_ROUTES = new Set(['/lab', '/zoo', '/tanwei', '/tianhe', '/benchmark'])

function isClientRoute(rest, english) {
  return CLIENT_ROUTES.has(rest) || (!english && rest === '/benchmark/en')
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const prefix = env.ASSET_PREFIX ?? ''
    const mine = prefix !== '' && (url.pathname === prefix || url.pathname.startsWith(prefix + '/'))

    let rest = mine ? url.pathname.slice(prefix.length) : url.pathname
    const base = mine ? prefix : ''
    if (rest === '/en' || rest === '/en/index.html') {
      url.pathname = base + '/en/'
      return Response.redirect(url.toString(), 308)
    }
    const english = rest.startsWith('/en/')
    if (english) rest = rest.slice(3)

    // The directory URL must carry its trailing slash or the game's relative
    // `./assets/...` would resolve one level too high. Same for an explicit
    // /index.html, which the asset layer would otherwise redirect to the root.
    if (rest === '' || rest === '/index.html') {
      url.pathname = base + (english ? '/en/' : '/')
      return Response.redirect(url.toString(), 308)
    }

    // A client route (/lab, /zoo, /tanwei, /tianhe, /benchmark, /benchmark/en)
    // has no directory of its own: with a trailing slash its relative
    // `./assets/...` would resolve inside the route. Drop the slash and let the
    // SPA fallback below serve the app. Unknown paths (including retired
    // `/unity` routes) fall through to 404.
    if (rest.length > 1 && rest.endsWith('/') && isClientRoute(rest.slice(0, -1), english)) {
      url.pathname = base + (english ? '/en' : '') + rest.slice(0, -1)
      return Response.redirect(url.toString(), 308)
    }

    // `/benchmark/en` is a client route in the portable static build. Since its
    // English pin follows the route name, relative bundle URLs resolve under
    // `/benchmark/assets`; alias those resources back to the root asset folder.
    if (rest.startsWith('/benchmark/assets/') || rest.startsWith('/benchmark/module-thumbnails/') || rest.startsWith('/benchmark/anime-crowd/') || rest.startsWith('/benchmark/trains/') || rest.startsWith('/benchmark/draco/')) {
      rest = rest.slice('/benchmark'.length)
    }

    url.pathname = rest
    const res = await env.ASSETS.fetch(new Request(url, request))

    // Known client routes such as /lab, /zoo, /benchmark have no file behind
    // them: serve the document and let the app route. Missing assets and unknown
    // paths (such as /unity or /unity/benchmark) stay 404. Fetch the directory
    // root, not /index.html — asking for /index.html explicitly is itself a
    // redirect.
    if (res.status === 404 && isClientRoute(rest, english)) {
      url.pathname = '/'
      return env.ASSETS.fetch(new Request(url, request))
    }
    return res
  },
}
