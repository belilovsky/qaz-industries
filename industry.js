(function () {
  'use strict';

  const profiles = window.QAZ_INDUSTRIES;
  const runtime = window.QAZ_RUNTIME;
  const contracts = window.QAZ_SNAPSHOT_CONTRACTS;
  const profileView = window.QAZ_PROFILE_VIEW;
  const locale = window.QAZ_LOCALE;
  if (!profiles || !runtime || !contracts || !profileView) {
    throw new Error('QAZ profile dependencies are unavailable');
  }

  const profileKeys = Object.keys(profiles);
  const view = profileView.createProfileView(document, runtime);
  const snapshots = { public: null, territory: null, layers: null };
  const snapshotStates = { public: 'loading', territory: 'loading', layers: 'loading' };
  let activeProfile = profiles.energy;

  function renderSnapshotModules() {
    view.renderPulse(snapshots.public, snapshots.territory, {
      loading: snapshotStates.public === 'loading',
      state: snapshotStates.public,
      territoryLoading: snapshotStates.territory === 'loading',
      territoryState: snapshotStates.territory,
    });
    view.renderLayerRegistry(snapshots.layers, {
      loading: snapshotStates.layers === 'loading',
      state: snapshotStates.layers,
    });
  }

  function selectProfile(key, updateUrl = true) {
    activeProfile = profiles[key] || profiles.energy;
    first.value = activeProfile.id;
    if (first.value === second.value) second.value = first.value === 'energy' ? 'farm' : 'energy';
    renderComparison();
    view.renderProfile(activeProfile);
    renderSnapshotModules();
    if (updateUrl) {
      const next = new URL(window.location.href);
      next.searchParams.set('sector', activeProfile.id);
      history.replaceState({}, '', next);
    }
  }

  const first = document.querySelector('#compare-a');
  const second = document.querySelector('#compare-b');
  const differences = document.querySelectorAll('#difference-filters button');
  function renderComparison() {
    for (const [control, other] of [[first, second], [second, first]]) {
      for (const option of control.options) option.disabled = option.value === other.value;
    }
    view.renderComparison(profiles[first.value], profiles[second.value], differences[1].getAttribute('aria-pressed') === 'true');
  }
  differences.forEach((button) => button.addEventListener('click', () => {
    differences.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    renderComparison();
  }));
  document.querySelector('#exchange').addEventListener('click', () => {
    [first.value, second.value] = [second.value, first.value];
    renderComparison();
  });
  const filters = document.querySelectorAll('#layer-filters button');
  filters.forEach((button, index) => button.addEventListener('click', () => {
    filters.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    for (const layer of document.querySelectorAll('[data-availability]')) {
      layer.hidden = index !== 0 && Number(layer.dataset.availability) !== index;
    }
  }));

  async function loadSnapshot({ path, validate, assign, stateKey, label, render }) {
    try {
      assign(await runtime.fetchJsonAsset(path, { validate }));
      snapshotStates[stateKey] = 'success';
    } catch (error) {
      snapshotStates[stateKey] = 'offline';
      console.warn(`${label} unavailable:`, error);
    }
    render();
  }

  document.querySelectorAll('[data-sector]').forEach((button) => {
    button.addEventListener('click', () => selectProfile(button.dataset.sector));
  });
  document.querySelector('#compare-a')?.addEventListener('change', renderComparison);
  document.querySelector('#compare-b')?.addEventListener('change', renderComparison);

  const initialSector = new URLSearchParams(window.location.search).get('sector');
  selectProfile(profileKeys.includes(initialSector) ? initialSector : 'energy', false);
  locale?.onChange?.(() => {
    view.renderProfile(activeProfile);
    renderSnapshotModules();
    renderComparison();
  });
  void Promise.all([
    loadSnapshot({
      path: 'data/qazlake-public-snapshot.v1.json',
      validate: contracts.validateQazLake,
      assign: (snapshot) => { snapshots.public = snapshot; },
      stateKey: 'public',
      label: 'QazLake public snapshot',
      render: renderSnapshotModules,
    }),
    loadSnapshot({
      path: 'data/qazgeo-public-snapshot.v1.json',
      validate: contracts.validateQazGeoSummary,
      assign: (snapshot) => { snapshots.territory = snapshot; },
      stateKey: 'territory',
      label: 'QazGeo public snapshot',
      render: renderSnapshotModules,
    }),
    loadSnapshot({
      path: 'data/qazgeo-public-layer-registry.v1.json',
      validate: contracts.validateLayerRegistry,
      assign: (snapshot) => { snapshots.layers = snapshot; },
      stateKey: 'layers',
      label: 'QazGeo public layer registry',
      render: renderSnapshotModules,
    }),
  ]);
}());
