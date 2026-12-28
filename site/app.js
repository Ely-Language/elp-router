/* ==========================================================================
   Ely Packages registry — index + package detail rendering.
   Uses the same visual language as ely-language.github.io: ink surfaces,
   signal-yellow accents, mono details, pill buttons / inputs.
   ========================================================================== */
(function () {
    'use strict';

    var listEl = document.getElementById('list');
    var pkgEl = document.getElementById('pkg');

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    }

    async function loadIndex() {
        var res = await fetch('index.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error('index.json HTTP ' + res.status);
        return res.json();
    }

    function repoOf(p) {
        return String(p.repository || '').replace(/^https?:\/\/github\.com\//i, '').replace(/\/$/, '');
    }

    function bareNameFor(index, repo) {
        var names = index.names || {};
        var keys = Object.keys(names);
        for (var i = 0; i < keys.length; i++) {
            if (names[keys[i]] === repo) return keys[i];
        }
        return null;
    }

    function copyToClipboard(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text);
        }
        return Promise.reject(new Error('clipboard unavailable'));
    }

    /* ---------- List page ------------------------------------------------ */
    function packageCard(p, index) {
        var versions = p.versions || [];
        var latest = versions[versions.length - 1] || {};
        var repo = repoOf(p);
        var card = el('a', 'package-card');
        card.href = 'package.html?repo=' + encodeURIComponent(p.repository);

        var head = el('div', 'package-card-head');
        head.appendChild(el('span', 'package-name', p.name));
        if (latest.version) head.appendChild(el('span', 'package-version', 'v' + latest.version));
        card.appendChild(head);

        card.appendChild(el('p', 'package-desc', p.description || 'Без описания.'));

        var foot = el('div', 'package-foot');
        foot.appendChild(el('span', 'owner', repo || p.repository || ''));
        var count = versions.length;
        foot.appendChild(el('span', null, count + ' ' + plural(count, 'версия', 'версии', 'версий')));
        card.appendChild(foot);
        return card;
    }

    function plural(n, one, few, many) {
        var mod10 = n % 10;
        var mod100 = n % 100;
        if (mod10 === 1 && mod100 !== 11) return one;
        if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
        return many;
    }

    function renderList(index, query) {
        var q = String(query || '').trim().toLowerCase();
        var packages = index && index.packages ? index.packages : {};
        var items = Object.keys(packages)
            .map(function (repo) { return packages[repo]; })
            .filter(function (p) {
                if (!q) return true;
                return String(p.name || '').toLowerCase().indexOf(q) !== -1 ||
                    String(p.description || '').toLowerCase().indexOf(q) !== -1 ||
                    repoOf(p).toLowerCase().indexOf(q) !== -1;
            })
            .sort(function (a, b) {
                return String(a.name || '').localeCompare(String(b.name || ''));
            });

        listEl.innerHTML = '';
        var countEl = document.getElementById('resultCount');
        if (countEl) {
            countEl.textContent = items.length + ' ' + plural(items.length, 'пакет', 'пакета', 'пакетов');
        }

        if (!items.length) {
            listEl.appendChild(el('p', 'registry-state',
                q ? 'По запросу ничего не найдено.' : 'В реестре пока нет пакетов.'));
            return;
        }
        items.forEach(function (p) {
            listEl.appendChild(packageCard(p, index));
        });
    }

    async function initList() {
        try {
            var index = await loadIndex();
            renderList(index, '');
            var search = document.getElementById('search');
            if (search) {
                search.addEventListener('input', function () {
                    renderList(index, search.value);
                });
                search.addEventListener('keydown', function (e) {
                    if (e.key === 'Escape') { search.value = ''; renderList(index, ''); }
                });
            }
        } catch (err) {
            console.error('[registry]', err);
            listEl.innerHTML = '';
            listEl.appendChild(el('p', 'registry-state',
                'Не удалось загрузить индекс пакетов. Проверьте index.json рядом со страницей.'));
        }
    }

    /* ---------- Package detail page ------------------------------------- */
    function addCopy(cmd) {
        var wrap = el('div', 'pkg-add');
        var text = el('span', null, cmd);
        var btn = el('button', 'copy-btn', 'Копировать');
        btn.type = 'button';
        btn.addEventListener('click', function () {
            copyToClipboard(cmd).then(function () {
                btn.textContent = 'Скопировано';
                btn.classList.add('is-copied');
            }, function () {
                btn.textContent = 'Не удалось';
            });
            window.setTimeout(function () {
                btn.textContent = 'Копировать';
                btn.classList.remove('is-copied');
            }, 1600);
        });
        wrap.appendChild(text);
        wrap.appendChild(btn);
        return wrap;
    }

    function renderReadme(host, markdown) {
        if (window.marked && typeof window.marked.parse === 'function') {
            host.innerHTML = window.marked.parse(markdown, { gfm: true, breaks: false });
        } else {
            host.textContent = markdown;
        }
        host.querySelectorAll('a[href]').forEach(function (a) {
            if (/^https?:/i.test(a.getAttribute('href'))) {
                a.target = '_blank';
                a.rel = 'noopener';
            }
        });
    }

    async function initPackage() {
        var params = new URLSearchParams(location.search);
        var repo = params.get('repo');
        if (!repo) {
            pkgEl.innerHTML = '';
            pkgEl.appendChild(el('p', 'registry-state', 'Не указан пакет: откройте страницу со ссылкой из списка.'));
            return;
        }

        var index;
        try {
            index = await loadIndex();
        } catch (err) {
            pkgEl.innerHTML = '';
            pkgEl.appendChild(el('p', 'registry-state', 'Не удалось загрузить индекс пакетов.'));
            return;
        }

        var p = index.packages ? index.packages[repo] : null;
        if (!p) {
            pkgEl.innerHTML = '';
            pkgEl.appendChild(el('p', 'registry-state', 'Пакет не найден в индексе.'));
            return;
        }

        var versions = (p.versions || []).slice().reverse();
        var latest = versions[0] || {};
        var bare = bareNameFor(index, repo);
        var ownerRepo = repoOf(p);

        document.title = p.name + ' — Ely Packages';
        pkgEl.innerHTML = '';

        var head = el('div', 'pkg-head');
        head.appendChild(el('h1', null, p.name));
        if (latest.version) head.appendChild(el('span', 'package-version', 'v' + latest.version));
        pkgEl.appendChild(head);

        pkgEl.appendChild(el('p', 'pkg-desc', p.description || 'Без описания.'));

        var meta = el('div', 'pkg-meta');
        meta.appendChild(el('span', null, 'Лицензия: ' + (p.license || 'UNKNOWN')));
        var repoLink = el('a', null, ownerRepo);
        repoLink.href = p.repository;
        repoLink.target = '_blank';
        repoLink.rel = 'noopener';
        var repoWrap = el('span');
        repoWrap.appendChild(document.createTextNode('Репозиторий: '));
        repoWrap.appendChild(repoLink);
        meta.appendChild(repoWrap);
        if (p.createdAt) {
            var date = new Date(p.createdAt);
            if (!isNaN(date.getTime())) {
                meta.appendChild(el('span', null, 'Создан: ' + date.toLocaleDateString('ru-RU')));
            }
        }
        pkgEl.appendChild(meta);

        pkgEl.appendChild(el('h2', 'pkg-section-title', 'Установка'));
        if (bare) {
            pkgEl.appendChild(addCopy('elp add ' + bare));
            pkgEl.appendChild(addCopy('elp add @' + ownerRepo));
        } else {
            pkgEl.appendChild(addCopy('elp add @' + ownerRepo));
            pkgEl.appendChild(el('p', 'registry-state', 'Имя «' + p.name + '» занято другим пакетом — используйте форму @owner/repo.'));
        }

        pkgEl.appendChild(el('h2', 'pkg-section-title', 'Версии'));
        var list = el('ul', 'pkg-versions');
        versions.forEach(function (v) {
            var li = el('li');
            var left = el('span');
            left.appendChild(el('span', 'v', v.version));
            if (v.tag) left.appendChild(el('span', 'tag', ' — ' + v.tag));
            li.appendChild(left);

            var right = el('span');
            if (v.commit) right.appendChild(el('span', 'tag', v.commit.slice(0, 7)));
            var reqs = v.requirements || {};
            var reqKeys = Object.keys(reqs);
            if (reqKeys.length) {
                right.appendChild(el('span', 'pkg-requirements',
                    ' · требует: ' + reqKeys.map(function (k) { return k + ' ' + reqs[k]; }).join(', ')));
            }
            li.appendChild(right);
            list.appendChild(li);
        });
        pkgEl.appendChild(list);

        pkgEl.appendChild(el('h2', 'pkg-section-title', 'README'));
        var readme = el('div', 'pkg-readme', 'Загрузка README…');
        pkgEl.appendChild(readme);
        try {
            var res = await fetch('https://raw.githubusercontent.com/' + ownerRepo + '/HEAD/README.md');
            if (!res.ok) throw new Error('README HTTP ' + res.status);
            renderReadme(readme, await res.text());
        } catch (err) {
            readme.textContent = 'README не найден или недоступен. Откройте репозиторий: ' + p.repository;
        }
    }

    if (listEl) initList();
    if (pkgEl) initPackage();
})();
