/*
 * Service worker демо MOLLY — работа без интернета (по образцу движка price-factory).
 *
 * Страница (index.html) — «сначала сеть с таймаутом»: сеть ответила за 3 с — свежая версия и обновление кэша;
 * сети нет — сохранённая копия. Manifest и иконки — «сначала кэш».
 * Фото галереи (foto/*.webp) и фото изделий (izdeliya/*.webp) при установке не загружаются: кэшируются при первом показе, дальше — «сначала кэш».
 * Логотип из примерки сюда не попадает: он не загружается по сети и не кэшируется.
 *
 * CACHE_VERSION проставляет tools/build.js (хеш публичных файлов, включая фото) в dist/sw.js — вручную не менять.
 */
'use strict';

const CACHE_VERSION = '181a0822bf';
const CACHE_PREFIX = 'molly-';
const CACHE = CACHE_PREFIX + CACHE_VERSION;
const PAGE = './';
const PAGE_FILE = './index.html';
const ASSETS = ['./manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
const NET_TIMEOUT = 3000;
const FOTO_RE = /\/(foto|izdeliya)\/[a-z0-9-]+\.webp$/;

const scopeUrl = new URL(PAGE, self.location).href;
const pageFileUrl = new URL(PAGE_FILE, self.location).href;
const assetUrls = ASSETS.map(function (a) { return new URL(a, self.location).href; });

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll([PAGE, PAGE_FILE].concat(ASSETS).map(function (f) { return new Request(f, { cache: 'no-cache' }); }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE) return caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // wa.me, Instagram, 2ГИС — мимо service worker
  const path = url.origin + url.pathname;
  if (req.mode === 'navigate' || path === scopeUrl || path === pageFileUrl) event.respondWith(pageResponse(event, req));
  else if (assetUrls.indexOf(path) !== -1 || (path.indexOf(scopeUrl) === 0 && FOTO_RE.test(url.pathname))) event.respondWith(assetResponse(req));
});

// Ответ после перенаправления нельзя отдавать на переход по странице (Safari) — копируем без него
function clean(res) {
  if (!res.redirected) return Promise.resolve(res);
  return res.blob().then(function (body) {
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  });
}

function fromCache(req) {
  return caches.match(req, { ignoreSearch: true }).then(function (res) { return res || caches.match(PAGE); });
}

function pageResponse(event, req) {
  const net = fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
    .then(function (res) {
      if (!res.ok) return null;
      return clean(res).then(function (fresh) {
        const copy = fresh.clone();
        event.waitUntil(caches.open(CACHE).then(function (cache) {
          return Promise.all([cache.put(PAGE, copy.clone()), cache.put(PAGE_FILE, copy)]);
        }));
        return fresh;
      });
    })
    .catch(function () { return null; });
  event.waitUntil(net);
  const timeout = new Promise(function (resolve) { setTimeout(resolve, NET_TIMEOUT, null); });
  return Promise.race([net, timeout])
    .then(function (res) { return res || fromCache(req); })
    .then(function (res) { return res || net; })          // кэш пуст (самое первое открытие) — ждём сеть
    .then(function (res) { return res || fetch(req); });
}

function assetResponse(req) {
  return caches.match(req, { ignoreSearch: true }).then(function (res) {
    if (res) return res;
    return fetch(req).then(function (fresh) {
      if (fresh.ok) {
        const copy = fresh.clone();
        caches.open(CACHE).then(function (cache) { return cache.put(req, copy); });
      }
      return fresh;
    });
  });
}
