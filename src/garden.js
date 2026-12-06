import './garden.css';
import { SPECIES, STAGES, BLOOM_AT, stageOf, plantSvg, emptyPlotSvg } from './plants.js';

// ---- Garden state ----
// Focus minutes fill the watering can (1 minute = 1 unit). Each watering spends POUR units on one plant.

const gardenKey = 'seshd-garden';
const POUR = 10;
const BASE_PLOTS = 3;
const MAX_PLOTS = 9;

function readJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

function loadGarden() {
  const stored = readJson(gardenKey, null);
  if (stored && Number.isFinite(stored.water) && Array.isArray(stored.plants)) return stored;
  // First visit: focus time logged before the garden existed counts as water already collected.
  const history = readJson('seshd-focus-history', []);
  const water = Array.isArray(history) ? history.reduce((total, entry) => total + (Number(entry.minutes) || 0), 0) : 0;
  return { water, plants: [{ species: 'daisy', growth: 0, plantedAt: Date.now() }] };
}

// Loaded and saved when the app starts, before any new focus minutes, so past history is only counted once.
const garden = loadGarden();
saveGarden();

function saveGarden() { localStorage.setItem(gardenKey, JSON.stringify(garden)); }

function bloomedCount() { return garden.plants.filter((plant) => plant.growth >= BLOOM_AT).length; }
function plotCount() { return Math.max(garden.plants.length, Math.min(MAX_PLOTS, BASE_PLOTS + bloomedCount())); }

// ---- Elements ----

const gardenView = document.querySelector('#view-garden');
const tabs = { garden: document.querySelector('#tab-garden'), collage: document.querySelector('#tab-collage') };
const panels = { garden: document.querySelector('#panel-garden'), collage: document.querySelector('#panel-collage') };
const waterAmount = document.querySelector('#water-amount');
const waterHint = document.querySelector('#water-hint');
const waterFill = document.querySelector('#water-fill');
const gardenBed = document.querySelector('#garden-bed');
const gardenNote = document.querySelector('#garden-note');
const seedDialog = document.querySelector('#seed-dialog');
const seedOptions = document.querySelector('#seed-options');
const collage = document.querySelector('#collage');
const viewer = document.querySelector('#doodle-viewer');
const viewerImage = document.querySelector('#doodle-viewer-image');
const viewerCaption = document.querySelector('#doodle-viewer-caption');
const deleteButton = document.querySelector('#delete-doodle');
const deleteConfirm = document.querySelector('#delete-confirm');
const deleteConfirmText = document.querySelector('#delete-confirm-text');
const confirmDeleteButton = document.querySelector('#confirm-delete');
const cancelDeleteButton = document.querySelector('#cancel-delete');
const collageStatus = document.querySelector('#collage-status');
// Windows calls it the Recycle Bin.
const trashName = /^Win/.test(navigator.platform) ? 'Recycle Bin' : 'Trash';

let activeTab = 'garden';
let note = '';
// The doodle open in the viewer: { id, type }.
let viewedDoodle = null;

function isVisible() { return !gardenView.hidden; }

// ---- Garden rendering ----

function renderWater() {
  waterAmount.textContent = garden.water;
  const pours = Math.floor(garden.water / POUR);
  waterHint.textContent = pours > 0
    ? `Enough for ${pours} watering${pours === 1 ? '' : 's'}. Every focus minute adds one more.`
    : 'Not enough to water yet. Every focus minute you finish adds one.';
  // The can shows how close you are to the next watering, or full when one is ready.
  waterFill.style.transform = `scaleY(${pours > 0 ? 1 : (garden.water % POUR) / POUR})`;
}

function plotMarkup(plant, index) {
  const species = SPECIES[plant.species];
  const stage = stageOf(plant.growth);
  const bloomed = plant.growth >= BLOOM_AT;
  const next = STAGES[stage + 1];
  const progress = bloomed ? 1 : (plant.growth - STAGES[stage].at) / (next.at - STAGES[stage].at);
  const label = `${species.name}, ${STAGES[stage].name.toLowerCase()}`;
  const action = bloomed
    ? `<p class="plot-status">Bloomed ${new Date(plant.bloomedAt ?? plant.plantedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p>`
    : `<button class="water-button" type="button" data-water="${index}" ${garden.water < POUR ? 'disabled' : ''} aria-label="Water the ${species.name.toLowerCase()} (uses ${POUR} minutes of water)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5c3.2 4 5.5 7.2 5.5 10a5.5 5.5 0 0 1-11 0c0-2.8 2.3-6 5.5-10Z"/></svg>
        Water <small>${POUR}</small>
      </button>`;
  return `<article class="plot${bloomed ? ' bloomed' : ''}" data-plot="${index}" style="--sway-delay: ${(index * -1.3).toFixed(1)}s">
      <div class="plot-art">${plantSvg(plant.species, plant.growth, label)}</div>
      <h3>${species.name}</h3>
      <p class="plot-stage">${STAGES[stage].name}</p>
      <div class="plot-progress" aria-hidden="true"><span style="transform: scaleX(${progress})"></span></div>
      ${action}
    </article>`;
}

function emptyPlotMarkup() {
  return `<button class="plot plot-empty" type="button" data-plant>
      <div class="plot-art">${emptyPlotSvg()}</div>
      <span class="plot-plant-label"><span aria-hidden="true">+</span> Plant a seed</span>
    </button>`;
}

function renderGarden() {
  renderWater();
  const plots = garden.plants.map(plotMarkup);
  while (plots.length < plotCount()) plots.push(emptyPlotMarkup());
  gardenBed.innerHTML = plots.join('');
  const lockedRemaining = MAX_PLOTS - plotCount();
  gardenNote.textContent = note || (lockedRemaining > 0
    ? 'Bring a plant to full bloom to open another plot.'
    : 'Every plot is open. Your garden is in full swing.');
}

function waterPlant(index) {
  const plant = garden.plants[index];
  if (!plant || garden.water < POUR || plant.growth >= BLOOM_AT) return;
  const stageBefore = stageOf(plant.growth);
  garden.water -= POUR;
  plant.growth = Math.min(BLOOM_AT, plant.growth + POUR);
  const stageAfter = stageOf(plant.growth);
  const name = SPECIES[plant.species].name.toLowerCase();
  if (plant.growth >= BLOOM_AT) {
    plant.bloomedAt = Date.now();
    note = plotCount() > garden.plants.length
      ? `Your ${name} bloomed, and a new plot opened up.`
      : `Your ${name} bloomed.`;
  } else {
    note = stageAfter > stageBefore ? `Your ${name} grew into a ${STAGES[stageAfter].name.toLowerCase()}.` : '';
  }
  saveGarden();
  renderGarden();
  const plot = gardenBed.querySelector(`[data-plot="${index}"]`);
  plot?.classList.add('watered', ...(stageAfter > stageBefore ? ['grew'] : []));
  // Keep keyboard focus on the plant's button so watering several times in a row is easy.
  gardenBed.querySelector(`[data-water="${index}"]`)?.focus();
}

function openSeedDialog() {
  seedOptions.innerHTML = Object.entries(SPECIES).map(([key, species]) => `
    <button class="seed-option" type="button" data-species="${key}">
      ${plantSvg(key, BLOOM_AT, species.name)}
      <strong>${species.name}</strong>
      <span>${species.blurb}</span>
    </button>`).join('');
  seedDialog.showModal();
}

function plantSeed(species) {
  if (!SPECIES[species] || garden.plants.length >= plotCount()) return;
  garden.plants.push({ species, growth: 0, plantedAt: Date.now() });
  note = `You planted a ${SPECIES[species].name.toLowerCase()} seed. Water it to help it grow.`;
  saveGarden();
  seedDialog.close();
  renderGarden();
}

// ---- Collage ----

function dayLabel(date) {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

async function renderCollage() {
  const doodles = (await window.seshdDoodles?.list?.()) ?? [];
  if (doodles.length === 0) {
    collage.innerHTML = `<div class="collage-empty">
        <p class="collage-empty-title">No doodles yet.</p>
        <p>During any break, open the doodle page from the timer (or turn on break protection to have it open full screen). Every doodle lands here.</p>
      </div>`;
    return;
  }
  const days = new Map();
  doodles.forEach((doodle) => {
    const label = dayLabel(new Date(doodle.id));
    if (!days.has(label)) days.set(label, []);
    days.get(label).push(doodle);
  });
  collage.innerHTML = [...days].map(([label, items]) => `
    <section class="collage-day">
      <h3>${label} <span>${items.length} doodle${items.length === 1 ? '' : 's'}</span></h3>
      <div class="collage-grid">
        ${items.map((doodle) => {
          const time = new Date(doodle.id).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
          const caption = `${time} · ${doodle.type === 'long' ? 'long' : 'short'} break`;
          // A small, steady tilt per doodle so the wall looks hand-placed but doesn't shuffle between visits.
          const tilt = (((Math.floor(doodle.id / 1000) % 7) - 3) * 0.6).toFixed(1);
          return `<figure class="doodle" style="--tilt: ${tilt}deg">
              <button type="button" data-doodle="${doodle.url}" data-id="${doodle.id}" data-type="${doodle.type}" data-caption="${caption} · ${label}" aria-label="Open doodle from ${caption}, ${label}">
                <span class="doodle-tape" aria-hidden="true"></span>
                <img src="${doodle.url}" alt="" loading="lazy" />
              </button>
              <figcaption>${caption}</figcaption>
            </figure>`;
        }).join('')}
      </div>
    </section>`).join('');
}

// ---- Tabs and events ----

function selectTab(name) {
  activeTab = name;
  Object.entries(tabs).forEach(([key, tab]) => {
    const selected = key === name;
    tab.classList.toggle('active', selected);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    panels[key].hidden = !selected;
  });
  collageStatus.textContent = '';
  if (name === 'collage') renderCollage();
  else renderGarden();
}

export function showGarden() {
  note = '';
  selectTab(activeTab);
}

export function addWater(minutes) {
  garden.water += Math.max(0, Math.round(Number(minutes) || 0));
  saveGarden();
  if (isVisible() && activeTab === 'garden') renderGarden();
}

Object.entries(tabs).forEach(([key, tab]) => tab.addEventListener('click', () => selectTab(key)));
// Arrow keys move between the two tabs, as in a standard tab list.
Object.values(tabs).forEach((tab) => tab.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  const next = activeTab === 'garden' ? 'collage' : 'garden';
  selectTab(next);
  tabs[next].focus();
}));

gardenBed.addEventListener('click', (event) => {
  const waterButton = event.target.closest('[data-water]');
  if (waterButton) waterPlant(Number(waterButton.dataset.water));
  else if (event.target.closest('[data-plant]')) openSeedDialog();
});
gardenBed.addEventListener('animationend', (event) => {
  event.target.closest('.plot')?.classList.remove('watered', 'grew');
});

seedOptions.addEventListener('click', (event) => {
  const option = event.target.closest('[data-species]');
  if (option) plantSeed(option.dataset.species);
});
document.querySelector('#close-seed-dialog').addEventListener('click', () => seedDialog.close());

collage.addEventListener('click', (event) => {
  const doodle = event.target.closest('[data-doodle]');
  if (!doodle) return;
  viewedDoodle = { id: Number(doodle.dataset.id), type: doodle.dataset.type };
  viewerImage.src = doodle.dataset.doodle;
  viewerCaption.textContent = doodle.dataset.caption;
  showDeleteConfirm(false);
  viewer.showModal();
});
document.querySelector('#close-doodle-viewer').addEventListener('click', () => viewer.close());

// ---- Deleting a doodle ----

function showDeleteConfirm(isShown, message = `Move this doodle to the ${trashName}? You can restore it from there.`) {
  deleteConfirm.hidden = !isShown;
  deleteButton.hidden = isShown;
  deleteConfirmText.textContent = message;
  confirmDeleteButton.textContent = `Move to ${trashName}`;
  confirmDeleteButton.hidden = false;
  cancelDeleteButton.textContent = 'Keep it';
  confirmDeleteButton.disabled = false;
  if (isShown) cancelDeleteButton.focus();
}

async function deleteViewedDoodle() {
  if (!viewedDoodle) return;
  confirmDeleteButton.disabled = true;
  const result = await window.seshdDoodles?.delete?.(viewedDoodle);
  if (result === 'open' || (result !== 'trashed' && result !== 'missing')) {
    // Nothing was deleted: say why, and leave one button to go back.
    showDeleteConfirm(true, result === 'open'
      ? "This doodle's break page is still open. Close it, then try again."
      : `Seshd couldn't move this doodle to the ${trashName}. It's still in your collage.`);
    confirmDeleteButton.hidden = true;
    cancelDeleteButton.textContent = 'OK';
    return;
  }
  // Remember where it was, so focus can land on the doodle that takes its place.
  const buttons = [...collage.querySelectorAll('[data-doodle]')];
  const index = buttons.findIndex((button) => Number(button.dataset.id) === viewedDoodle.id && button.dataset.type === viewedDoodle.type);
  viewedDoodle = null;
  viewer.close();
  await renderCollage();
  collageStatus.textContent = result === 'trashed' ? `Doodle moved to the ${trashName}.` : 'That doodle was already gone.';
  const remaining = [...collage.querySelectorAll('[data-doodle]')];
  (remaining[Math.min(Math.max(index, 0), remaining.length - 1)] ?? tabs.collage).focus();
}

deleteButton.addEventListener('click', () => showDeleteConfirm(true));
cancelDeleteButton.addEventListener('click', () => {
  showDeleteConfirm(false);
  deleteButton.focus();
});
confirmDeleteButton.addEventListener('click', deleteViewedDoodle);
viewer.addEventListener('close', () => showDeleteConfirm(false));
// Clicking outside the dialog's content closes it.
[viewer, seedDialog].forEach((dialog) => dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close();
}));
