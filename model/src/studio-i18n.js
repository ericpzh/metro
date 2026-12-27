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

export function detectStudioLang(
  pathname = typeof location !== 'undefined' ? location.pathname : '/',
  search = typeof location !== 'undefined' ? location.search : '',
) {
  if (/(?:^|\/)en(?:\/|$)/.test(pathname)) return 'en';
  const params = new URLSearchParams(search);
  if (params.get('lang') === 'en') return 'en';
  return 'zh';
}

export function studioLangHref(
  targetLang,
  pathname = typeof location !== 'undefined' ? location.pathname : '/',
  search = typeof location !== 'undefined' ? location.search : '',
  hash = typeof location !== 'undefined' ? location.hash : '',
) {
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

export const CITY_LABELS = {
  guangzhou: ['广州', 'Guangzhou'],
  shenzhen: ['深圳', 'Shenzhen'],
  shanghai: ['上海', 'Shanghai'],
  beijing: ['北京', 'Beijing'],
  chengdu: ['成都', 'Chengdu'],
  chongqing: ['重庆', 'Chongqing'],
  wuhan: ['武汉', 'Wuhan'],
  nanjing: ['南京', 'Nanjing'],
  tianjin: ['天津', 'Tianjin'],
  hangzhou: ['杭州', 'Hangzhou'],
  xian: ['西安', "Xi'an"],
  zhengzhou: ['郑州', 'Zhengzhou'],
};

export function localizeCity(cityKey) {
  const pair = CITY_LABELS[cityKey];
  return pair ? t(pair[0], pair[1]) : cityKey;
}

export function splitBilingual(raw, fallbackZh, fallbackEn) {
  const str = String(raw ?? '');
  const idx = str.indexOf(' / ');
  if (idx >= 0) {
    const en = str.slice(0, idx).trim();
    const zh = str.slice(idx + 3).trim();
    return t(fallbackZh ?? zh, fallbackEn ?? en);
  }
  return t(fallbackZh ?? str, fallbackEn ?? str);
}

export function localeCompare(a, b) {
  return String(a).localeCompare(String(b), IS_EN ? 'en' : 'zh-CN', { sensitivity: 'base' });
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

export function setAttr(selector, attr, zh, en) {
  const el = document.querySelector(selector);
  if (el) el.setAttribute(attr, t(zh, en));
}
