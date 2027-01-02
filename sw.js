// sw.js — service worker сайта «Камеры речных круизных теплоходов».
// Что делает:
//  1. Вставляет cameras-loader.js в страницу ПЕРЕД её основным кодом.
//     Сам файл html не меняется — вставка происходит на лету, в момент отдачи.
//  2. links.txt всегда берет из сети, чтобы список камер был свежим.
//  3. При отсутствии сети отдаёт страницу и загрузчик из кэша.

var VERSION = 'cameras-v1'; // меняйте при правке sw.js, чтобы старый кэш обновился

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(VERSION).then(function (c) {
      return Promise.all(['./', 'cameras-loader.js'].map(function (u) {
        return c.add(new Request(u, { cache: 'reload' }));
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === VERSION ? Promise.resolve() : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

// Вставка загрузчика перед первым скриптом страницы (защита от повторной вставки уже есть)
function injectLoader(html) {
  if (html.indexOf('cameras-loader.js') !== -1) return html;
  var i = html.indexOf('<script');
  if (i === -1) return html;
  return html.slice(0, i) + '<script src="cameras-loader.js"></script>\n' + html.slice(i);
}

// Новый Response из текста: копируем только безопасные заголовки,
// чтобы не сломать страницу переносом content-encoding/content-length
function respFromText(text, status, statusText, srcHeaders) {
  var h = new Headers();
  ['content-type', 'cache-control', 'etag', 'last-modified'].forEach(function (k) {
    var v = srcHeaders.get(k);
    if (v) h.set(k, v);
  });
  return new Response(text, { status: status, statusText: statusText, headers: h });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== location.origin) return;

  var file = url.pathname.split('/').pop() || '';

  // Список камер — всегда из сети. Офлайн загрузчик молча пропустит замену,
  // страница продолжит работать с последним сохранённым списком.
  if (file === 'links.txt') {
    e.respondWith(fetch(req));
    return;
  }

  // Загрузчик — сеть, при отсутствии сети кэш.
  if (file === 'cameras-loader.js') {
    e.respondWith(
      fetch(req).then(function (resp) {
        if (resp && resp.ok) {
          var copy = resp.clone();
          e.waitUntil(caches.open(VERSION).then(function (c) { return c.put(req, copy); }));
        }
        return resp;
      }).catch(function () { return caches.match(req); })
    );
    return;
  }

  // Страница (переход/перезагрузка): сеть, при неудаче кэш; загрузчик вшивается в обоих случаях.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (resp) {
        var copy = resp.clone();
        e.waitUntil(caches.open(VERSION).then(function (c) { return c.put(req, copy); }));
        return resp.text().then(function (t) {
          return respFromText(injectLoader(t), resp.status, resp.statusText, resp.headers);
        });
      }).catch(function () {
        return caches.match(req).then(function (r) {
          if (r) {
            return r.text().then(function (t) {
              return respFromText(injectLoader(t), r.status, r.statusText, r.headers);
            });
          }
          return caches.match('./').then(function (r2) {
            return r2 || new Response('<h1>Нет сети</h1>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
          });
        });
      })
    );
    return;
  }

  // Остальное (иконки, manifest, apk): из кэша, обновляя в фоне
  e.respondWith(
    caches.match(req).then(function (cached) {
      var net = fetch(req).then(function (resp) {
        if (resp && resp.ok) {
          var copy = resp.clone();
          e.waitUntil(caches.open(VERSION).then(function (c) { return c.put(req, copy); }));
        }
        return resp;
      }).catch(function () { return cached; });
      return cached || net;
    })
  );
});
