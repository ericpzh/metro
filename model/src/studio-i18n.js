/**
 * Shared zh / en route detection, language switcher, and UI strings for the
 * Station Designer Studio (People, Trains, Sound studio).
 *
 * Canonical routes:
 *   Chinese (default): /studio/           /studio/trains.html      /studio/sounds.html
 *   English:           /studio/en/        /studio/en/trains.html   /studio/en/sounds.html
 *   Local dev:         /                  /trains.html             /sounds.html
 *                      /en/               /en/trains.html          /en/sounds.html
 */

export function detectStudioLang(pathname = location.pathname, search = location.search) {
  if (/(?:^|\/)en(?:\/|$)/.test(pathname)) return 'en';
  const params = new URLSearchParams(search);
  if (params.get('lang') === 'en') return 'en';
  return 'zh';
}

export function studioLangHref(targetLang, pathname = location.pathname, search = location.search, hash = location.hash) {
  const params = new URLSearchParams(search);
  params.delete('lang');
  const cleanSearch = params.toString() ? `?${params.toString()}` : '';

  const isStudioPrefix = pathname === '/studio' || pathname.startsWith('/studio/');
  const prefix = isStudioPrefix ? '/studio' : '';
  let rest = isStudioPrefix ? pathname.slice('/studio'.length) : pathname;
  if (!rest) rest = '/';
  if (rest === '/en' || rest === '/en/') rest = '/';
  else if (rest.startsWith('/en/')) rest = rest.slice(3);

  const file = rest === '/anime-people.html' ? '/' : rest;
  const langSegment = targetLang === 'en' ? '/en' : '';
  return `${prefix}${langSegment}${file}${cleanSearch}${hash || ''}`;
}

export const STUDIO_LANG = detectStudioLang();
export const IS_EN = STUDIO_LANG === 'en';

export function t(zh, en) {
  return IS_EN ? en : zh;
}

const SHARED = {
  zh: {
    brand: '车站设计师',
    people: '人物',
    trains: '列车',
    sounds: '音效工坊',
    langLabel: '语言切换',
  },
  en: {
    brand: 'STATION DESIGNER',
    people: 'People',
    trains: 'Trains',
    sounds: 'Sound studio',
    langLabel: 'Language',
  },
};

export function initStudioChrome(pageKey) {
  document.documentElement.lang = IS_EN ? 'en' : 'zh-CN';
  const copy = SHARED[STUDIO_LANG];

  const brand = document.querySelector('.topbar .brand');
  if (brand) {
    brand.textContent = `▦ ${copy.brand}`;
    brand.setAttribute('href', './');
  }

  const navLinks = document.querySelectorAll('.topbar nav a');
  for (const a of navLinks) {
    const href = a.getAttribute('href') || '';
    if (href.includes('anime-people') || href === './') {
      a.textContent = copy.people;
      a.setAttribute('href', './');
    } else if (href.includes('trains')) {
      a.textContent = copy.trains;
      a.setAttribute('href', './trains.html');
    } else if (href.includes('sounds')) {
      a.textContent = copy.sounds;
      a.setAttribute('href', './sounds.html');
    }
  }

  const right = document.querySelector('.topbar-right');
  if (right && !right.querySelector('.lang-switch')) {
    const wrap = document.createElement('div');
    wrap.className = 'lang-switch';
    wrap.setAttribute('role', 'navigation');
    wrap.setAttribute('aria-label', copy.langLabel);

    const zhLink = document.createElement('a');
    zhLink.href = studioLangHref('zh');
    zhLink.textContent = '中文';
    if (!IS_EN) zhLink.classList.add('active');

    const enLink = document.createElement('a');
    enLink.href = studioLangHref('en');
    enLink.textContent = 'EN';
    if (IS_EN) enLink.classList.add('active');

    wrap.append(zhLink, enLink);
    right.append(wrap);
  }

  if (pageKey === 'people') {
    document.title = t('人物 — 角色工坊 · 车站设计师', 'People — Character Studio · Station Designer');
  } else if (pageKey === 'trains') {
    document.title = t('列车 — 车辆工坊 · 车站设计师', 'Trains — Rolling Stock Studio · Station Designer');
  } else if (pageKey === 'sounds') {
    document.title = t('音效工坊 · 车站设计师', 'Sound studio · Station Designer');
  }
}

export function setText(selector, zh, en) {
  const el = document.querySelector(selector);
  if (el) el.textContent = t(zh, en);
}
