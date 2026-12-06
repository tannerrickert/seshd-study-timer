import './break.css';

const parameters = new URLSearchParams(window.location.search);
// Windowed: opened from the timer during an unprotected break, in an ordinary window you can close.
const isWindowed = parameters.get('windowed') === '1';
const type = parameters.get('type') === 'long' ? 'long' : 'short';
// Names this break's doodle file (older protected breaks were named by their end time).
const doodleId = Number(parameters.get('id')) || Number(parameters.get('endsAt'));
// endsAt is null while a windowed break is paused; the countdown then holds at remainingWhilePaused.
let endsAt = Number(parameters.get('endsAt')) || null;
let remainingWhilePaused = Number(parameters.get('remaining')) || 0;
let totalSeconds = Math.max(1, Number(parameters.get('total')) || Math.ceil(((endsAt ?? Date.now()) - Date.now()) / 1000));

// ---- Countdown ----

const countdown = document.querySelector('#break-countdown');
const progressFill = document.querySelector('#break-progress-fill');

const breakKind = document.querySelector('#break-kind');
const breakName = type === 'long' ? 'Long break' : 'Short break';
if (isWindowed) {
  document.title = 'Doodle · Seshd';
  document.querySelector('.break-footer').textContent = 'Close this window whenever you like. Your doodle saves as you draw, and this page closes when the break ends.';
}
document.querySelector('#break-title').textContent = type === 'long' ? "You've earned a longer pause." : 'Step away for a moment.';

const prompts = [
  "Something you can see from where you're sitting.",
  'The view from a window you miss.',
  'A plant that would survive on your desk.',
  'Your mood right now, as weather.',
  'One thing you just learned, as a tiny picture.',
  'A creature that would guard your focus.',
  'Your ideal study spot.',
  'A doodle using only circles.',
  'The snack you deserve after this session.',
  'Something that made you smile today.',
  'Your brain, as a garden.',
  'A map of somewhere you want to go.',
];
// Keyed on the doodle so a reopened page shows the same prompt.
document.querySelector('#doodle-prompt').textContent = prompts[Math.abs(Math.floor(doodleId / 1000)) % prompts.length];

function updateCountdown() {
  const msLeft = endsAt ? endsAt - Date.now() : remainingWhilePaused * 1000;
  const secondsLeft = Math.max(0, Math.ceil(msLeft / 1000));
  countdown.textContent = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`;
  progressFill.style.transform = `scaleX(${Math.min(1, Math.max(0, 1 - msLeft / (totalSeconds * 1000)))})`;
  breakKind.textContent = endsAt ? breakName : `${breakName} · paused`;
}

updateCountdown();
window.setInterval(updateCountdown, 250);
// The timer sends the new countdown when the break is paused, resumed or reset.
window.seshdBreak?.onUpdate?.((details) => {
  endsAt = details.endsAt || null;
  remainingWhilePaused = Number(details.remaining) || 0;
  totalSeconds = Math.max(1, Number(details.total) || totalSeconds);
  updateCountdown();
});

// ---- Doodle canvas ----
// Drawn at a fixed resolution so every saved doodle has the same size, whatever the display.

const WIDTH = 1600;
const HEIGHT = 1200;
const canvas = document.querySelector('#doodle');
const context = canvas.getContext('2d');
const hint = document.querySelector('#paper-hint');
const undoButton = document.querySelector('#undo');
const clearButton = document.querySelector('#clear');
canvas.width = WIDTH;
canvas.height = HEIGHT;

// Finished strokes live on an offscreen layer; each frame copies it and draws the stroke in progress on top.
const committed = document.createElement('canvas');
committed.width = WIDTH;
committed.height = HEIGHT;
const committedContext = committed.getContext('2d');

// Strokes and "clear" markers, in order. Undo pops the last entry, so clearing the page can be undone too.
const history = [];
let currentStroke = null;
let color = '#2b2a26';
let brushSize = 14;

function visibleStrokes() {
  const lastClear = history.findLastIndex((entry) => entry.clear);
  return history.slice(lastClear + 1);
}

function drawStroke(target, stroke) {
  const points = stroke.points;
  target.strokeStyle = stroke.color;
  target.fillStyle = stroke.color;
  target.lineWidth = stroke.size;
  target.lineCap = 'round';
  target.lineJoin = 'round';
  if (points.length === 1) {
    target.beginPath();
    target.arc(points[0].x, points[0].y, stroke.size / 2, 0, Math.PI * 2);
    target.fill();
    return;
  }
  // Curve through the midpoints between samples so lines look hand-drawn rather than jagged.
  target.beginPath();
  target.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length - 1; index += 1) {
    const midX = (points[index].x + points[index + 1].x) / 2;
    const midY = (points[index].y + points[index + 1].y) / 2;
    target.quadraticCurveTo(points[index].x, points[index].y, midX, midY);
  }
  const last = points[points.length - 1];
  target.lineTo(last.x, last.y);
  target.stroke();
}

// A doodle saved earlier in this same break (before the page was closed or Seshd restarted), drawn under new strokes.
let baseImage = null;
// Clearing the page hides the earlier doodle too, until the clear is undone.
function baseVisible() { return Boolean(baseImage) && !history.some((entry) => entry.clear); }
function hasDrawing() { return visibleStrokes().length > 0 || baseVisible(); }

function rebuildCommitted() {
  committedContext.clearRect(0, 0, WIDTH, HEIGHT);
  if (baseVisible()) committedContext.drawImage(baseImage, 0, 0, WIDTH, HEIGHT);
  visibleStrokes().forEach((stroke) => drawStroke(committedContext, stroke));
}

function render() {
  context.clearRect(0, 0, WIDTH, HEIGHT);
  context.drawImage(committed, 0, 0);
  if (currentStroke) drawStroke(context, currentStroke);
}

function updateControls() {
  hint.classList.toggle('hidden', hasDrawing() || Boolean(currentStroke));
  undoButton.disabled = history.length === 0;
  clearButton.disabled = !hasDrawing();
}

// ---- Saving ----
// Saved after every change, because the break window is closed without warning when the break ends.

let saveVersion = 0;
// Saving waits until any earlier doodle has loaded, so a quick first stroke can't overwrite it.
let earlierDoodleChecked = false;
let saveWaiting = false;

function saveDoodle() {
  if (!earlierDoodleChecked) {
    saveWaiting = true;
    return;
  }
  const version = ++saveVersion;
  if (!hasDrawing()) {
    window.seshdDoodles?.save({ id: doodleId, type, png: null });
    return;
  }
  committed.toBlob(async (blob) => {
    if (!blob || version !== saveVersion) return;
    const png = new Uint8Array(await blob.arrayBuffer());
    if (version === saveVersion) window.seshdDoodles?.save({ id: doodleId, type, png });
  }, 'image/png');
}

// ---- Pointer input ----

function toCanvasPoint(event) {
  const bounds = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - bounds.left) / bounds.width) * WIDTH,
    y: ((event.clientY - bounds.top) / bounds.height) * HEIGHT,
  };
}

canvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  currentStroke = { color, size: brushSize, points: [toCanvasPoint(event)] };
  updateControls();
  render();
});

canvas.addEventListener('pointermove', (event) => {
  if (!currentStroke) return;
  // Coalesced samples give smoother lines; the list can be empty, so fall back to the event itself.
  const coalesced = event.getCoalescedEvents?.() ?? [];
  const samples = coalesced.length ? coalesced : [event];
  samples.forEach((sample) => currentStroke.points.push(toCanvasPoint(sample)));
  render();
});

function finishStroke() {
  if (!currentStroke) return;
  history.push(currentStroke);
  drawStroke(committedContext, currentStroke);
  currentStroke = null;
  render();
  updateControls();
  saveDoodle();
}

canvas.addEventListener('pointerup', finishStroke);
canvas.addEventListener('pointercancel', finishStroke);

// ---- Tools ----

function undo() {
  if (currentStroke || history.length === 0) return;
  history.pop();
  rebuildCommitted();
  render();
  updateControls();
  saveDoodle();
}

function clearPage() {
  if (!hasDrawing()) return;
  history.push({ clear: true });
  rebuildCommitted();
  render();
  updateControls();
  saveDoodle();
}

// A round cursor the size and color of the brush, scaled to how large the canvas is shown.
function updateCursor() {
  const displayScale = canvas.getBoundingClientRect().width / WIDTH || 1;
  const diameter = Math.max(4, Math.min(120, Math.round(brushSize * displayScale)));
  const size = diameter + 4;
  const center = size / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${center}" cy="${center}" r="${diameter / 2}" fill="${color}" fill-opacity=".35" stroke="${color}" stroke-width="1.5"/></svg>`;
  canvas.style.cursor = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${center} ${center}, crosshair`;
}

function selectFrom(buttons, chosen) {
  buttons.forEach((button) => button.setAttribute('aria-pressed', String(button === chosen)));
}

const swatches = document.querySelectorAll('.swatch');
swatches.forEach((button) => button.addEventListener('click', () => {
  color = button.dataset.color;
  selectFrom(swatches, button);
  updateCursor();
}));

const sizes = document.querySelectorAll('.size');
sizes.forEach((button) => button.addEventListener('click', () => {
  brushSize = Number(button.dataset.size);
  selectFrom(sizes, button);
  updateCursor();
}));

undoButton.addEventListener('click', undo);
clearButton.addEventListener('click', clearPage);
window.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    undo();
  }
});
window.addEventListener('resize', updateCursor);
// The page animates in, so measure the canvas again once it has settled.
document.querySelector('#paper').addEventListener('animationend', updateCursor);

updateCursor();
updateControls();

// Bring back anything already drawn during this break.
async function loadEarlierDoodle() {
  try {
    const bytes = await window.seshdDoodles?.load?.({ id: doodleId, type });
    if (bytes) {
      baseImage = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      rebuildCommitted();
      render();
      updateControls();
    }
  } catch {
    // No earlier doodle, or it couldn't be read: start from a blank page.
  }
  earlierDoodleChecked = true;
  if (saveWaiting) saveDoodle();
}

loadEarlierDoodle();
