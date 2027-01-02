// cameras-loader.js
// Этот файл service worker вставляет в страницу ПЕРЕД её основным кодом.
// Сам html при этом не меняется: загрузчик читает links.txt и кладёт список
// в хранилище браузера, а страница (у которой список читается из хранилища,
// а вшитый вариант — лишь запасной) подхватывает его при загрузке.
(function () {
  var STORE_KEY = 'cam_data_v4';      // должен совпадать с STORE_KEY в html
  var TAB_KEY = 'cam_active_tab_v1';  // должен совпадать с TAB_KEY в html
  var HASH_KEY = 'cam_file_hash_v1';
  var FILE = 'links.txt';

  var xhr;
  try {
    xhr = new XMLHttpRequest();
    xhr.open('GET', FILE + '?_=' + Date.now(), false); // синхронно — до старта кода страницы
    xhr.send(null);
  } catch (e) { return; }
  var text = xhr.responseText || '';
  if (!text.trim()) return;

  // Хэш файла: если не менялся, ничего не трогаем (не затираем правки из настроек)
  function hashOf(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; }
    return String(h);
  }
  var h = hashOf(text);
  var prev = null;
  try { prev = localStorage.getItem(HASH_KEY); } catch (e) {}
  if (prev === h) return;

  // --- Разбор файла ---
  // "Название, адрес" — камера; "# Название" — новая вкладка с плеерами;
  // "@ Название" — вкладка с текстом (строки ниже, до следующего # или @, — её текст).
  text = text.replace(/^\uFEFF/, ''); // на случай BOM
  var tabs = [];
  var cur = null, kind = null, buf = [];
  function addItem(line) {
    var idx = line.indexOf(',');
    var name = idx === -1 ? line : line.slice(0, idx).trim();
    var link = idx === -1 ? '' : line.slice(idx + 1).trim();
    if (!name) return;
    if (!cur) { cur = { title: 'Камеры', refresh: 0, items: [] }; tabs.push(cur); kind = 'tab'; }
    cur.items.push({ name: name, link: link });
  }
  text.split(/\r?\n/).forEach(function (raw) {
    var line = raw.replace(/\s+$/, '');
    if (/^[@#]\s/.test(line) || line === '#' || line === '@') {
      if (kind === 'text' && cur) { cur.text = buf.join('\n'); }
      var marker = line.charAt(0);
      cur = { title: line.slice(1).trim() || (marker === '#' ? 'Камеры' : 'Текст'), refresh: 0, items: [] };
      tabs.push(cur);
      kind = marker === '#' ? 'tab' : 'text';
      buf = [];
      return;
    }
    if (kind === 'text') { buf.push(raw.replace(/\s+$/, '')); return; }
    if (!line.trim()) return;
    addItem(line.trim());
  });
  if (kind === 'text' && cur) { cur.text = buf.join('\n'); }
  if (!tabs.length) return;

  // --- Слияние с сохранённым ---
  var old = null;
  try { old = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) {}
  var oldTabs = (old && old.tabs) ? old.tabs : [];

  // Запоминаем открытую вкладку по названию, чтобы она не «перепрыгнула» после обновления
  var activeIdx = parseInt((function () {
    try { return localStorage.getItem(TAB_KEY); } catch (e) { return null; }
  })(), 10);
  var activeTitle = (!isNaN(activeIdx) && oldTabs[activeIdx]) ? oldTabs[activeIdx].title : null;

  // Автообновление вкладок (задается в настройках) переносим со старых данных
  var merged = tabs.map(function (t) {
    for (var i = 0; i < oldTabs.length; i++) {
      if (oldTabs[i].title === t.title) {
        t.refresh = (typeof oldTabs[i].refresh === 'number') ? oldTabs[i].refresh : 0;
        break;
      }
    }
    return t;
  });
  // Вкладки, которых нет в файле (созданные в настройках), оставляем в конце списка
  oldTabs.forEach(function (o) {
    for (var i = 0; i < tabs.length; i++) { if (tabs[i].title === o.title) return; }
    merged.push(o);
  });

  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ tabs: merged }));
    localStorage.setItem(HASH_KEY, h);
    if (activeTitle) {
      for (var j = 0; j < merged.length; j++) {
        if (merged[j].title === activeTitle) { localStorage.setItem(TAB_KEY, String(j)); break; }
      }
    }
  } catch (e) {}
})();
