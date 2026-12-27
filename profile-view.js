(function (root, factory) {
  'use strict';

  const profileView = Object.freeze(factory());
  if (typeof module === 'object' && module.exports) module.exports = profileView;
  if (root) root.QAZ_PROFILE_VIEW = profileView;
}(typeof globalThis === 'undefined' ? this : globalThis, function () {
  'use strict';

  const coverageStates = new Set(['ready', 'partial', 'gap']);
  const fallbackLocale = {
    number(value, options = {}) {
      const numeric = Number(value);
      return Number.isFinite(numeric) ? new Intl.NumberFormat('ru-RU', { maximumFractionDigits: options.maximumFractionDigits ?? 2 }).format(numeric) : '—';
    },
    date(value) {
      const parsed = new Date(String(value));
      return Number.isNaN(parsed.getTime()) ? '—' : new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'UTC' }).format(parsed);
    },
    message(state) {
      return ({
        loading: 'Загружаем проверенный срез…',
        empty: 'Публичных значений пока нет.',
        offline: 'Источник временно недоступен. Показаны только границы контракта.',
        stale: 'Срез устарел. Дождитесь следующего проверенного выпуска.',
        error: 'Срез не прошёл проверку. Значения скрыты.',
      })[state] || 'Состояние среза не определено.';
    },
    snapshotState(value) {
      if (!value) return 'empty';
      const timestamp = Date.parse(String(value));
      if (Number.isNaN(timestamp) || timestamp > Date.now()) return 'error';
      return Date.now() - timestamp > 31 * 24 * 60 * 60 * 1000 ? 'stale' : 'success';
    },
    unit(value, unitLabel, options = {}) {
      const formatted = this.number(value, options);
      return formatted === '—' ? formatted : `${formatted} ${unitLabel || ''}`.trim();
    },
    t(value) {
      return String(value);
    },
  };

  function localeContract() {
    return (typeof globalThis !== 'undefined' && globalThis.QAZ_LOCALE) || fallbackLocale;
  }

  function setState(element, state) {
    if (!element) return;
    element.dataset.avState = state;
    element.classList.toggle('av-state--loading', state === 'loading');
    element.classList.toggle('av-state--success', state === 'success');
    element.classList.toggle('av-state--error', state === 'error');
    element.classList.toggle('av-state--offline', state === 'offline');
    element.classList.toggle('av-state--stale', state === 'stale');
    element.classList.toggle('av-state--empty', state === 'empty');
    element.classList.toggle('av-state--contract-only', state === 'contract-only');
  }

  function stateCard(title, body, state) {
    const safeState = ['loading', 'empty', 'offline', 'stale', 'error'].includes(state) ? state : 'empty';
    const loadingClass = safeState === 'loading' ? ' av-skeleton' : '';
    return `<div class="av-empty-state av-state--${safeState}${loadingClass}" data-av-state="${safeState}"><strong class="av-empty-state__title">${title}</strong><p class="av-empty-state__body">${body}</p></div>`;
  }

  function coverageState(value) {
    if (!coverageStates.has(value)) throw new Error(`Unsupported coverage state: ${value}`);
    return value;
  }

  function statusLabel(status) {
    return status === 'ready' ? 'Готово' : status === 'partial' ? 'Частично' : 'Пробел';
  }

  function dateLabel(value) {
    const locale = localeContract();
    return locale.date(`${value}T00:00:00Z`) === '—' ? value : locale.date(`${value}T00:00:00Z`);
  }

  function layerStatusLabel(layer) {
    if (layer.dataset_status === 'contract_only') return 'только контракт';
    if (layer.status === 'stable') return 'стабильный слой';
    return 'проверенная бета';
  }

  function layerCoverageLabel(coverage) {
    if (!coverage || typeof coverage !== 'object') return 'Покрытие уточняется';
    const parts = [];
    if (coverage.scope) parts.push(String(coverage.scope));
    if (coverage.geographies === null || coverage.status === 'unknown') parts.push('объём не наблюдался');
    const locale = localeContract();
    if (Number.isFinite(coverage.geographies) && coverage.geographies > 1) parts.push(`${locale.number(coverage.geographies)} географий`);
    if (Number.isFinite(coverage.segments)) parts.push(`${locale.number(coverage.segments)} сегментов`);
    if (Number.isFinite(coverage.features)) parts.push(`${locale.number(coverage.features)} объектов`);
    return parts.join(' · ') || 'Покрытие уточняется';
  }

  function layerFreshnessLabel(layer) {
    if (!layer?.freshness?.data_updated_at) return 'Нет данных наблюдений';
    return `данные на ${dateLabel(layer.freshness.data_updated_at)}`;
  }

  function licenseStatusLabel(status) {
    if (status === 'documented') return 'условия описаны';
    if (status === 'attribution-required') return 'требуется атрибуция';
    return 'проверяется';
  }

  function createProfileView(documentRef, runtime) {
    if (!documentRef || !runtime) throw new Error('Profile view dependencies are required');
    const { escapeHtml, httpsHref } = runtime;

    function metricValue(value) {
      const plain = value.replace(/\s/g, '').replace(',', '.');
      if (!/^[-+]?\d+(?:\.\d+)?$/.test(plain)) return escapeHtml(value);
      const digits = plain.split('.')[1]?.length || 0;
      return escapeHtml(localeContract().number(plain, { minimumFractionDigits: digits, maximumFractionDigits: digits }));
    }

    function snapshotLabel(snapshot, state) {
      const label = state === 'stale' ? 'Срез устарел' : 'Дата среза';
      return `<span>${label}</span> ${escapeHtml(dateLabel(snapshot.retrieved_at.slice(0, 10)))}`;
    }

    function required(selector) {
      const element = documentRef.querySelector(selector);
      if (!element) throw new Error(`Profile view element is missing: ${selector}`);
      return element;
    }

    function renderPassport(profile) {
      required('#passport-source').textContent = profile.sourceName;
      required('#passport-release').textContent = profile.release;
      required('#profile-machine-link').setAttribute('aria-label', `Открыть JSON профилей; выбран ${profile.name}`);
    }

    function renderTerritory(snapshot, options = {}) {
      const status = required('#territory-status');
      const grid = required('#territory-grid');
      if (!snapshot) {
        const state = options.loading ? 'loading' : (options.state || 'offline');
        setState(status, state);
        status.textContent = localeContract().message(state);
        grid.innerHTML = stateCard('Территориальный срез', state === 'loading' ? 'Проверяем локальный выпуск QazGeo…' : 'География профиля остаётся обзорной и не получает непроверенные значения.', state);
        return;
      }
      const state = localeContract().snapshotState(snapshot.retrieved_at);
      setState(status, state);
      status.innerHTML = snapshotLabel(snapshot, state);
      const cards = [
        ['Регионов', snapshot.coverage.regions, 'национальная территориальная основа'],
        ['Городов', snapshot.coverage.cities, 'публичный географический каталог'],
        ['Точек интереса', snapshot.coverage.pois, 'без передачи точных координат в QAZ'],
      ];
      if (!cards.some(([, value]) => Number.isFinite(value))) {
        setState(status, 'empty');
        grid.innerHTML = stateCard('Территориальный срез пуст', localeContract().message('empty'), 'empty');
        return;
      }
      grid.innerHTML = cards.map(([label, value, note]) => `
        <article class="av-card av-card--outlined"><span>${escapeHtml(label)}</span><strong>${escapeHtml(localeContract().number(value))}</strong></article>
      `).join('');
    }

    function renderPulse(snapshot, territorySnapshot, options = {}) {
      const status = required('#pulse-status');
      const grid = required('#pulse-grid');
      const boundary = required('#pulse-boundary-state');
      if (!snapshot) {
        const state = options.loading ? 'loading' : (options.state || 'offline');
        setState(status, state);
        required('#macro-version').textContent = localeContract().message(state);
        status.textContent = localeContract().message(state);
        grid.innerHTML = stateCard('Макро-срез QazLake', state === 'loading' ? 'Проверяем локальный выпуск…' : 'Отраслевой профиль продолжает работать без него.', state);
      } else {
        const provider = snapshot.provider;
        const state = localeContract().snapshotState(snapshot.retrieved_at);
        setState(status, state);
        status.innerHTML = snapshotLabel(snapshot, state);
        required('#macro-version').textContent = provider.service + ' · ' + provider.source_revision;
        if (!Array.isArray(snapshot.indicators) || snapshot.indicators.length === 0) {
          setState(status, 'empty');
          grid.innerHTML = stateCard('Макро-срез пуст', localeContract().message('empty'), 'empty');
        } else {
          grid.innerHTML = snapshot.indicators.map((item) => `
          <article>
            <span>${escapeHtml(item.label)}</span>
            <strong>${escapeHtml(localeContract().unit(item.value, item.unit, { maximumFractionDigits: 2 }))}</strong>
            <p>${escapeHtml(dateLabel(item.as_of))} · <a href="${httpsHref(item.source_url)}" target="_blank" rel="noreferrer">${escapeHtml(item.source)} ↗</a></p>
          </article>
          `).join('');
        }
      }
      renderTerritory(territorySnapshot, {
        loading: options.territoryLoading ?? options.loading,
        state: options.territoryState ?? options.state,
      });
      const unavailable = [
        ...(snapshot?.unavailable_modules || []),
        ...(territorySnapshot?.unavailable_modules || []),
      ].map((item) => item.reason).join(' ');
      boundary.textContent = unavailable || 'Публичные контракты QazLake и QazGeo проверены отдельно перед включением.';
    }

    function renderLayerRegistry(registry, options = {}) {
      const status = required('#layer-registry-status');
      const grid = required('#layer-registry-grid');
      const filters = required('#layer-filters');
      filters.hidden = !registry || !registry.layers.length;
      if (!registry) {
        const state = options.loading ? 'loading' : (options.state || 'offline');
        setState(status, state);
        status.textContent = localeContract().message(state);
        grid.innerHTML = stateCard('Реестр слоёв QazGeo', state === 'loading' ? 'Проверяем локальный выпуск реестра…' : 'Значения не подставляются без проверенного среза.', state);
        return;
      }
      const state = localeContract().snapshotState(registry.retrieved_at);
      setState(status, state);
      const total = registry.layers.length;
      const meta = registry.layers.filter((layer) => layer.dataset_status === 'contract_only').length;
      status.innerHTML = snapshotLabel(registry, state);
      const counts = [total, total - meta, meta];
      const buttons = Array.from(filters.querySelectorAll('button'));
      buttons.forEach((button, i) => { button.querySelector('span').textContent = counts[i]; });
      const selected = buttons.findIndex((button) => button.getAttribute('aria-pressed') === 'true');
      grid.innerHTML = registry.layers.map((layer, index) => {
        const kind = layer.dataset_status === 'contract_only' ? 2 : 1;
        const scope = layer.coverage.status === 'complete' ? layerCoverageLabel(layer.coverage) : 'Частично';
        const date = layer.freshness.data_updated_at;
        const note = kind === 2 ? 'Только описание · без наблюдений' : (layer.coverage.geographies === 20 && layer.coverage.status === 'complete' ? '20 регионов' : scope);
        return `
          <details data-complete="${layer.coverage.status === 'complete'}" data-availability="${kind}" ${selected > 0 && selected !== kind ? 'hidden' : ''}>
            <summary><b>${escapeHtml(layer.title)}</b><small><span>${escapeHtml(note)}</span>${date && kind === 1 ? ' · ' + escapeHtml(dateLabel(date)) : ''}</small></summary>
            <div class="av-layer-registry__body">
              <p class="av-layer-registry__description">${escapeHtml(layer.description)}</p>
              <dl class="av-layer-registry__metadata">
                <div class="av-layer-registry__metadata-row"><dt>Покрытие</dt><dd>${escapeHtml(layerCoverageLabel(layer.coverage))}</dd></div>
                <div class="av-layer-registry__metadata-row"><dt>Свежесть</dt><dd>${escapeHtml(layerFreshnessLabel(layer))}</dd></div>
                <div class="av-layer-registry__metadata-row"><dt>Лицензия</dt><dd>${escapeHtml(licenseStatusLabel(layer.license?.status))} · ${escapeHtml(layer.provenance?.attribution || 'QazGeo')}</dd></div>
              </dl>
              <p class="av-layer-registry__limit">${escapeHtml(layer.id === 'water_objects_catalog' ? 'Каталог не содержит результатов гидрологических наблюдений. Полнота сведений по сезонам не подтверждена.' : layer.limitations)}</p>
              <div class="av-layer-registry__actions"><a class="av-layer-registry__action" href="${httpsHref(layer.contract_url)}" target="_blank" rel="noreferrer">Открыть контракт ↗</a><a class="av-layer-registry__source" href="${httpsHref(layer.source_url)}" target="_blank" rel="noreferrer">Источник ↗</a></div>
            </div>
          </details>
        `;
      }).join('');
    }

    function renderProfile(profile) {
      documentRef.title = `${profile.name} — QAZ.INDUSTRIES`;
      required('#toolbar-current').textContent = profile.name;
      required('#profile-code').textContent = profile.code;
      required('#profile-title').textContent = profile.name;
      required('#sector-label').textContent = profile.short;
      required('#profile-date').textContent = profile.asOf;
      required('#more-indicators').href = httpsHref(profile.sourceUrl);
      required('#profile-summary').textContent = profile.summary;
      required('#profile-status').textContent = profile.status;
      required('#profile-release').textContent = profile.release;
      required('#profile-about').textContent = profile.about;
      required('#profile-evidence-source').textContent = profile.sourceName;
      required('#profile-evidence-release').textContent = profile.release;
      const evidenceLink = required('#profile-evidence-link');
      evidenceLink.href = httpsHref(profile.sourceUrl);
      evidenceLink.textContent = `Проверить ${profile.sourceName} ↗`;
      const sourceTop = required('#profile-source-top');
      sourceTop.href = httpsHref(profile.sourceUrl);
      sourceTop.textContent = `${profile.sourceName} ↗`;
      renderPassport(profile);

      documentRef.querySelectorAll('[data-sector]').forEach((button) => {
        const active = button.dataset.sector === profile.id;
        button.setAttribute('aria-pressed', String(active));
        button.classList.toggle('is-active', active);
      });

      required('#profile-kpis').innerHTML = profile.kpis.map((item) => `
        <article><strong>${escapeHtml(item.value)}</strong><span>${escapeHtml(item.label)}</span></article>
      `).join('');
      required('#indicator-rows').innerHTML = profile.indicators.map((item) => `
        <article class="av-card av-card--outlined">
          <b>${escapeHtml(item.name)}</b>
          <strong>${metricValue(item.value)} <small>${escapeHtml(item.unit)}</small></strong>
          <div class="pair"><span>${escapeHtml(item.period === 'выпуск ' + profile.sourceReleaseId ? profile.asOf : item.period)}</span>
          <a href="${httpsHref(item.url)}" target="_blank" rel="noreferrer">${escapeHtml(new URL(item.url).hostname)} ↗</a></div>
        </article>
      `).join('');
      const periodComparison = documentRef.querySelector('#period-comparison');
      if (periodComparison) {
        const comparisons = profile.indicators.filter((item) => /\sк\s|к предыдущему году|сравнени/i.test(item.period || '') || /сопоставлен/i.test(item.note || ''));
        required('#period-detail').hidden = !comparisons.length;
        periodComparison.innerHTML = comparisons.length
          ? comparisons.map((item) => `<div class="av-period-comparison__row" role="listitem"><span class="av-period-comparison__label">${escapeHtml(item.name)}</span><strong>${metricValue(item.value)} ${escapeHtml(item.unit)}</strong><span>${escapeHtml(item.period)}</span><a href="${httpsHref(item.url)}" target="_blank" rel="noreferrer">Источник ↗</a></div>`).join('')
          : stateCard('Сопоставление периодов', 'В текущем выпуске нет подтверждённых пар периодов.', 'empty');
        periodComparison.dataset.avState = comparisons.length ? 'success' : 'empty';
      }
      required('#chain-grid').innerHTML = profile.chain.map((item, index) => `
        <article class="av-card av-card--outlined"><span>0${index + 1}</span><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.text)}</p></article>
      `).join('');
      required('#geography-grid').innerHTML = profile.geography.map((item) => `
        <article class="av-card av-card--outlined"><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.text)}</p></article>
      `).join('');
      required('#coverage-list').innerHTML = Object.entries(profile.coverage).map(([label, status]) => `
        <div><strong>${escapeHtml(label)}</strong><span class="coverage-state state-${coverageState(status)}">${statusLabel(status)}</span></div>
      `).join('');
      required('#gap-list').innerHTML = profile.gaps.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
      required('#source-links').innerHTML = profile.sources.map((item, index) => `
        <article class="av-card av-card--outlined av-source-registry__record">
          <div class="av-card__body av-source-registry__record-body">
            <div class="av-source-registry__title-row">
              <div class="av-source-registry__record-header">
                <p class="av-source-registry__record-eyebrow">0${index + 1} · Проверенный источник</p>
                <h3>${escapeHtml(item.label)}</h3>
              </div>
              <span class="av-badge av-badge--success">ссылка проверена</span>
            </div>
            <dl class="av-source-registry__metadata">
              <div class="av-source-registry__metadata-row"><dt>Продукт</dt><dd>${escapeHtml(profile.sourceName)}</dd></div>
              <div class="av-source-registry__metadata-row"><dt>Срез</dt><dd>${escapeHtml(profile.release)}</dd></div>
            </dl>
            <div class="av-source-registry__actions"><a class="av-source-registry__action" href="${httpsHref(item.url)}" target="_blank" rel="noreferrer">Открыть источник ↗</a></div>
          </div>
        </article>
      `).join('');
    }

    function renderComparison(profileA, profileB, differencesOnly) {
      const rows = Object.keys(profileA.coverage);
      const diff = rows.filter((key) => profileA.coverage[key] !== profileB.coverage[key]);
      const counts = [rows.length, diff.length];
      documentRef.querySelectorAll('#difference-filters span').forEach((el, i) => { el.textContent = counts[i]; });
      const cell = (state) => `<td class="state-${coverageState(state)}">${statusLabel(state)}</td>`;
      required('#compare-table').innerHTML = `
        <table><thead><tr><th scope="col">Раздел</th><th scope="col">${escapeHtml(profileA.short)}</th><th scope="col">${escapeHtml(profileB.short)}</th></tr></thead>
        <tbody>${(differencesOnly ? diff : rows).map((key) => `
          <tr class="compare-row${diff.includes(key) ? ' different' : ''}"><th scope="row">${escapeHtml(key)}</th>${cell(profileA.coverage[key])}${cell(profileB.coverage[key])}</tr>
        `).join('')}</tbody></table>`;
      required('#coverage-chart').innerHTML = `<span>Совпадения</span> · ${rows.length - diff.length} / ${rows.length}`;
    }

    return { renderComparison, renderLayerRegistry, renderProfile, renderPulse };
  }

  return {
    coverageState,
    createProfileView,
    dateLabel,
    layerCoverageLabel,
    layerFreshnessLabel,
    layerStatusLabel,
    licenseStatusLabel,
    statusLabel,
    stateCard,
  };
}));
