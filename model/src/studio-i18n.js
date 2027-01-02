/**
 * Shared zh / en route detection, language switcher, and message lookup for the
 * Station Designer Studio (Trains, Vehicles, People, Sound studio).
 * All display strings live in `./i18n/messages.js`.
 *
 * Canonical routes:
 *   Chinese (default): /studio/           /studio/vehicles.html      /studio/anime-people.html      /studio/sounds.html
 *   English:           /studio/en/        /studio/en/vehicles.html   /studio/en/anime-people.html   /studio/en/sounds.html
 *   Local dev:         /                  /vehicles.html             /anime-people.html             /sounds.html
 *                      /en/               /en/vehicles.html          /en/anime-people.html          /en/sounds.html
 */
import { messages } from './i18n/messages.js';

export { messages };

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

  const file = rest === '/trains.html'
    ? '/'
    : (rest === '/vehicles' || rest === '/vehicles/' || rest === '/cars' || rest === '/cars/')
      ? '/vehicles.html'
      : rest;
  const langSegment = targetLang === 'en' ? '/en' : '';
  return `${prefix}${langSegment}${file}${cleanSearch}${hash || ''}`;
}

export const STUDIO_LANG = detectStudioLang();
export const IS_EN = STUDIO_LANG === 'en';

export function msg(key, vars, fallback) {
  const entry = messages[key];
  let out = entry ? (entry[STUDIO_LANG] ?? entry.en ?? entry.zh) : (fallback ?? key);
  if (vars) {
    out = out.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
  }
  return out;
}

export function hasMsg(key) {
  return Object.prototype.hasOwnProperty.call(messages, key);
}

export function localizeCity(cityKey) {
  return msg(`city_${cityKey}`, null, cityKey);
}

export function localeCompare(a, b) {
  return String(a).localeCompare(String(b), IS_EN ? 'en' : 'zh-CN', { sensitivity: 'base' });
}

export function setMsg(selector, key, vars) {
  const el = document.querySelector(selector);
  if (el) el.textContent = msg(key, vars);
}

export function setMsgAttr(selector, attr, key, vars) {
  const el = document.querySelector(selector);
  if (el) el.setAttribute(attr, msg(key, vars));
}

export function markStudioLocaleReady() {
  if (typeof document !== 'undefined') {
    delete document.documentElement.dataset.i18nPending;
  }
}

export function initStudioChrome(pageKey) {
  document.documentElement.lang = IS_EN ? 'en' : 'zh-CN';

  const brand = document.querySelector('.topbar .brand');
  if (brand) {
    brand.setAttribute('href', './');
    let mark = brand.querySelector('.brand-mark');
    let nameEl = brand.querySelector('.brand-name');
    if (!mark || !nameEl) {
      brand.textContent = '';
      mark = document.createElement('span');
      mark.className = 'brand-mark';
      mark.setAttribute('aria-hidden', 'true');
      nameEl = document.createElement('span');
      nameEl.className = 'brand-name';
      brand.append(mark, nameEl);
    }
    nameEl.textContent = msg('brand');
  }

  const navLinks = document.querySelectorAll('.topbar nav a');
  for (const a of navLinks) {
    const href = a.getAttribute('href') || '';
    if (href.includes('trains') || href === './') {
      a.textContent = msg('nav_trains');
      a.setAttribute('href', './');
    } else if (href.includes('vehicles') || href.includes('cars')) {
      a.textContent = msg('nav_vehicles');
      a.setAttribute('href', './vehicles.html');
    } else if (href.includes('anime-people')) {
      a.textContent = msg('nav_people');
      a.setAttribute('href', './anime-people.html');
    } else if (href.includes('sounds')) {
      a.textContent = msg('nav_sounds');
      a.setAttribute('href', './sounds.html');
    }
  }

  const right = document.querySelector('.topbar-right');
  if (right && !right.querySelector('.lang-switch')) {
    const wrap = document.createElement('div');
    wrap.className = 'lang-switch';
    wrap.setAttribute('role', 'navigation');
    wrap.setAttribute('aria-label', msg('lang_label'));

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

  if (pageKey === 'people') document.title = msg('title_people');
  else if (pageKey === 'trains') document.title = msg('title_trains');
  else if (pageKey === 'vehicles') document.title = msg('title_vehicles');
  else if (pageKey === 'sounds') document.title = msg('title_sounds');
}
