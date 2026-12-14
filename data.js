/* Vanilla Cafe — общий слой данных и логики (гостевое меню + админ-панель) */
(function (global) {
    'use strict';

    var STORAGE_KEY = 'vanilla_menu_v1';
    var AUTH_KEY = 'vanilla_admin_auth_v1';
    var SESSION_KEY = 'vanilla_admin_session_v1';

    var SUPABASE_URL = 'https://zdmhbgysfnoexejxrnhx.supabase.co';
    var SUPABASE_ANON_KEY = 'sb_publishable_lGqRMli0RM9L5kKJe7PmZw_5YxTEjz0';
    var SUPABASE_TABLE = 'menu_data';

    var DEFAULT_SEED = global.VANILLA_SEED || { version: 1, columns: [], categories: [] };

    /* ================= Данные меню (localStorage) ================= */
    function loadData() {
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                var d = JSON.parse(raw);
                if (d && d.categories && d.columns) return d;
            }
        } catch (e) { /* игнорируем и отдаём seed */ }
        return JSON.parse(JSON.stringify(DEFAULT_SEED));
    }

    function saveData(data) {
        // Локальное сохранение выполняется синхронно — перехватывает лимит ~5 МБ.
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        // Облачное сохранение — асинхронно; возвращает Promise со статусом.
        return saveRemoteData(data);
    }

    function resetData() {
        localStorage.removeItem(STORAGE_KEY);
    }

    /* ================= Облачная синхронизация (Supabase) =================
       Гостевое меню сначала пробует прочитать данные из Supabase, а при
       недоступности сети откатывается на localStorage/seed. Сохранение пишет
       и локально (резерв), и в облако (для всех гостей). */

    function supabaseHeaders() {
        return {
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
            'Content-Type': 'application/json'
        };
    }

    function loadRemoteData() {
        if (!global.fetch) return Promise.resolve(null);
        var url = SUPABASE_URL + '/rest/v1/' + SUPABASE_TABLE + '?id=eq.1&select=payload';
        var headers = supabaseHeaders();
        delete headers['Content-Type'];
        return global.fetch(url, { headers: headers })
            .then(function (r) {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
            })
            .then(function (rows) {
                if (Array.isArray(rows) && rows.length && rows[0] && rows[0].payload &&
                    rows[0].payload.columns && rows[0].payload.categories && rows[0].payload.categories.length) {
                    return rows[0].payload;
                }
                return null;
            })
            .catch(function () { return null; });
    }

    function saveRemoteData(data) {
        if (!global.fetch) return Promise.resolve({ cloud: false });
        var url = SUPABASE_URL + '/rest/v1/' + SUPABASE_TABLE;
        var headers = supabaseHeaders();
        headers['Prefer'] = 'resolution=merge-duplicates,return=minimal';
        return global.fetch(url, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({ id: 1, payload: data })
        }).then(function (r) {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return { cloud: true };
        });
    }

    function loadDataAsync() {
        return loadRemoteData().then(function (remote) {
            if (remote) {
                try { localStorage.setItem(STORAGE_KEY, JSON.stringify(remote)); } catch (e) { }
                return remote;
            }
            return loadData();
        });
    }

    /* ================= Фотографии (сжатые data-URL в localStorage) =================
       IndexedDB недоступен по file:// в Chrome/Edge, поэтому загружаемые фото
       сжимаются через canvas и хранятся прямо в данных меню как data:URL. */

    function compressImage(file, maxDim, quality) {
        maxDim = maxDim || 600;
        quality = (typeof quality === 'number') ? quality : 0.72;
        return new Promise(function (resolve, reject) {
            if (!global.FileReader || !global.Image || !global.document) {
                reject(new Error('Браузер не поддерживает обработку изображений'));
                return;
            }
            if (!file || typeof file.type !== 'string' || file.type.indexOf('image/') !== 0) {
                reject(new Error('Нужен файл изображения'));
                return;
            }
            var reader = new global.FileReader();
            reader.onerror = function () { reject(new Error('Не удалось прочитать файл')); };
            reader.onload = function () {
                var img = new global.Image();
                img.onerror = function () { reject(new Error('Не удалось открыть изображение')); };
                img.onload = function () {
                    try {
                        var w = img.naturalWidth || img.width;
                        var h = img.naturalHeight || img.height;
                        if (!w || !h) { reject(new Error('Не удалось определить размер изображения')); return; }
                        var scale = Math.min(1, maxDim / Math.max(w, h));
                        var cw = Math.max(1, Math.round(w * scale));
                        var ch = Math.max(1, Math.round(h * scale));
                        var canvas = global.document.createElement('canvas');
                        canvas.width = cw;
                        canvas.height = ch;
                        var ctx = canvas.getContext('2d');
                        if (!ctx) { reject(new Error('Не удалось создать canvas')); return; }
                        ctx.drawImage(img, 0, 0, cw, ch);
                        resolve(canvas.toDataURL('image/jpeg', quality));
                    } catch (e) { reject(e); }
                };
                img.src = reader.result;
            };
            reader.readAsDataURL(file);
        });
    }

    function photoPut(blob) {
        // Возвращает готовую ссылку (data:URL), которую можно хранить в данных меню.
        return compressImage(blob, 600, 0.72);
    }

    function photoGet(ref) {
        // Ссылка самодостаточна (data:URL или путь photos/xxx.jpg) — отдельного чтения нет.
        return Promise.resolve(ref);
    }

    function photoDelete(ref) {
        // Удаление выполняется через удаление ссылки из массивов категорий/блюд.
        return Promise.resolve();
    }

    function isBlobRef(ref) {
        return typeof ref === 'string' && ref.indexOf('data:') === 0;
    }

    function cachePhotoUrl(ref, blob) {
        // Оставлено для совместимости с admin.html: data:URL не нужно дополнительно кэшировать.
        return ref || '';
    }

    function photoUrl(ref) {
        // data:URL и обычные пути photos/xxx.jpg подставляются в src напрямую.
        return ref || '';
    }

    function preloadPhotoUrls(data) {
        // Загруженные фото уже встроены в данные (data:URL), предзагрузка не нужна.
        return Promise.resolve();
    }

    /* ================= Авторизация ================= */
    function bufToHex(buf) {
        var arr = Array.prototype.map.call(new Uint8Array(buf), function (b) {
            return ('0' + b.toString(16)).slice(-2);
        });
        return arr.join('');
    }

    function fallbackHash(str) {
        // Запасной вариант, если crypto.subtle недоступен (обычно под file:// доступен).
        var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
        for (var i = 0; i < str.length; i++) {
            var ch = str.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761);
            h2 = Math.imul(h2 ^ ch, 1597334677);
        }
        h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
        h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
        return (h2 >>> 0).toString(16) + '-' + (h1 >>> 0).toString(16);
    }

    function sha256(text) {
        if (global.crypto && global.crypto.subtle && global.TextEncoder) {
            try {
                var data = new TextEncoder().encode(text);
                return global.crypto.subtle.digest('SHA-256', data).then(bufToHex);
            } catch (e) { /* переходим на запасной вариант */ }
        }
        return Promise.resolve(fallbackHash(text));
    }

    function getAuth() {
        try {
            var raw = localStorage.getItem(AUTH_KEY);
            if (raw) return JSON.parse(raw);
        } catch (e) { }
        return null;
    }

    function isPasswordSet() { return !!getAuth(); }

    function setPassword(password) {
        var salt = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
        return sha256(salt + password).then(function (hash) {
            localStorage.setItem(AUTH_KEY, JSON.stringify({ salt: salt, hash: hash }));
        });
    }

    function verifyPassword(password) {
        var a = getAuth();
        if (!a) return Promise.resolve(false);
        return sha256(a.salt + password).then(function (hash) { return hash === a.hash; });
    }

    function createSession() {
        var token = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + Date.now().toString(36);
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token: token, expires: Date.now() + 12 * 3600 * 1000 }));
        return token;
    }

    function isAuthenticated() {
        try {
            var raw = sessionStorage.getItem(SESSION_KEY);
            if (!raw) return false;
            var s = JSON.parse(raw);
            return !!(s.token && s.expires > Date.now());
        } catch (e) { return false; }
    }

    function logout() { sessionStorage.removeItem(SESSION_KEY); }

    /* ================= Рендер гостевого меню ================= */
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    function render() {
        return loadDataAsync().then(function (data) {
            return preloadPhotoUrls(data).then(function () {
                renderToc(data);
                renderColumns(data);
            });
        });
    }

    function renderToc(data) {
        var el = document.getElementById('toc');
        if (!el) return;
        var html = '';
        (data.columns || []).forEach(function (col) {
            var cats = (data.categories || []).filter(function (c) { return c.column === col.id; });
            html += '<div class="toc-col">'
                + '<button class="toc-toggle" type="button" aria-expanded="false">' + esc(col.title) + ' <span class="chev">&#9662;</span></button>'
                + '<div class="toc-list">';
            cats.forEach(function (cat) {
                html += '<a href="#' + esc(cat.id) + '">' + esc(cat.title) + '</a>';
            });
            html += '</div></div>';
        });
        el.innerHTML = html;
    }

    function renderColumns(data) {
        var el = document.getElementById('columns');
        if (!el) return;
        var html = '';
        (data.columns || []).forEach(function (col) {
            var cats = (data.categories || []).filter(function (c) { return c.column === col.id; });
            html += '<div class="column"' + (col.id === 'bar' ? ' id="bar"' : '') + '>'
                + '<div class="column-head"><h2 class="col-title">' + esc(col.title) + '</h2><span class="col-en">' + esc(col.en) + '</span></div>';
            cats.forEach(function (cat) { html += renderCategory(cat); });
            html += '</div>';
        });
        el.innerHTML = html;
    }

    function renderCategory(cat) {
        var html = '<section class="category" id="' + esc(cat.id) + '">';

        if (cat.banner) {
            html += '<div class="slideshow banner"><span class="banner-emoji">' + esc(cat.banner) + '</span></div>';
        } else if (cat.photos && cat.photos.length) {
            html += '<div class="slideshow" data-delay="3500">';
            cat.photos.forEach(function (p, i) {
                html += '<img class="slide' + (i === 0 ? ' active' : '') + '" src="' + esc(photoUrl(p)) + '" alt="">';
            });
            if (cat.photos.length > 1) {
                html += '<button class="ss-arrow prev" type="button" aria-label="Предыдущее фото">&#10094;</button>';
                html += '<button class="ss-arrow next" type="button" aria-label="Следующее фото">&#10095;</button>';
            }
            html += '<div class="dots">';
            cat.photos.forEach(function (p, i) {
                html += '<span class="dot' + (i === 0 ? ' active' : '') + '"></span>';
            });
            html += '</div></div>';
        }

        html += '<div class="cat-head"><span class="line"></span><h2>' + esc(cat.title) + '</h2><span class="line"></span></div>';
        html += '<span class="cat-en">' + esc(cat.en) + '</span>';

        (cat.dishes || []).forEach(function (d) {
            var off = d.available === false;
            var hasPhoto = !!(d.photo && photoUrl(d.photo));
            html += '<div class="dish' + (off ? ' off' : '') + (hasPhoto ? ' has-photo' : '') + '">';
            if (hasPhoto) {
                html += '<img class="dish-photo" src="' + esc(photoUrl(d.photo)) + '" alt="">';
            }
            html += '<div class="name-row"><span class="name">' + esc(d.name) + '</span>';
            if (off) html += '<span class="off-label">нет в наличии</span>';
            html += '<span class="dots"></span><span class="price">' + esc(d.price) + '</span></div>';
            if (d.en) html += '<div class="en">' + esc(d.en) + '</div>';
            if (d.desc) html += '<div class="desc">' + esc(d.desc) + '</div>';
            html += '</div>';
        });

        html += '</section>';
        return html;
    }

    /* ================= Экспорт ================= */
    global.VANILLA = {
        loadData: loadData,
        loadDataAsync: loadDataAsync,
        loadRemoteData: loadRemoteData,
        saveRemoteData: saveRemoteData,
        saveData: saveData,
        resetData: resetData,
        photoPut: photoPut,
        photoGet: photoGet,
        photoDelete: photoDelete,
        photoUrl: photoUrl,
        cachePhotoUrl: cachePhotoUrl,
        preloadPhotoUrls: preloadPhotoUrls,
        isBlobRef: isBlobRef,
        render: render,
        renderToc: renderToc,
        renderColumns: renderColumns,
        isPasswordSet: isPasswordSet,
        setPassword: setPassword,
        verifyPassword: verifyPassword,
        createSession: createSession,
        isAuthenticated: isAuthenticated,
        logout: logout,
        sha256: sha256
    };

})(window);
