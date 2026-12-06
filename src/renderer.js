import './index.css';
import { addWater, showGarden } from './garden.js';
import { refreshHistory, showHistory } from './history.js';

const timerDisplay = document.querySelector('#timer-heading');
const timerToggle = document.querySelector('#timer-toggle');
const timerReset = document.querySelector('#timer-reset');
const modeButtons = document.querySelectorAll('.mode-button');
const sessionLabel = document.querySelector('.session-label');
const timerCard = document.querySelector('.timer-card');
const timerControls = timerCard.querySelectorAll('button');
const progress = document.querySelector('#session-progress');
const cycleReset = document.querySelector('#reset-cycle');
const doodleButton = document.querySelector('#open-doodle');
const todaySessions = document.querySelector('#today-sessions');
const todayFocusMinutes = document.querySelector('#today-focus-minutes');
const nextUp = document.querySelector('#next-up');
const todayDate = document.querySelector('#today-date');
const breakWarning = document.querySelector('#break-warning');
const headline = document.querySelector('#headline');
const navTimer = document.querySelector('#nav-timer');
const views = {
  focus: document.querySelector('#view-focus'),
  garden: document.querySelector('#view-garden'),
  history: document.querySelector('#view-history'),
};
const viewLinks = document.querySelectorAll('[data-view]');
const timerPrompt = document.querySelector('#timer-prompt');
const protectionTitle = document.querySelector('#protection-title');
const protectionCopy = document.querySelector('#protection-copy');
const settingsDialog = document.querySelector('#settings-dialog');
const settingsForm = document.querySelector('#settings-form');
const settingsInputs = {
  focus: document.querySelector('#focus-duration'),
  shortBreak: document.querySelector('#short-break-duration'),
  longBreak: document.querySelector('#long-break-duration'),
  sessionsPerCycle: document.querySelector('#sessions-per-cycle'),
  breakEnforcement: document.querySelector('#break-enforcement-enabled'),
  notifications: document.querySelector('#notifications-enabled'),
  newDayCycle: document.querySelector('#new-day-cycle-enabled'),
};

const settingsKey = 'seshd-settings';
const historyKey = 'seshd-focus-history';
const timerStateKey = 'seshd-timer-state';
const modes = ['focus', 'shortBreak', 'longBreak'];
const defaults = { focus: 25, shortBreak: 5, longBreak: 15, sessionsPerCycle: 4, breakEnforcement: false, notifications: true, newDayCycle: true };
// A period counts as "just ended" for this long; ones that finished while the app was closed don't notify.
const JUST_ENDED_MS = 5000;
// A study day runs from 4 AM to 4 AM, so a session that goes past midnight still belongs to the evening it started in.
const DAY_STARTS_AT_HOUR = 4;

function readStoredJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

let settings = { ...defaults, ...readStoredJson(settingsKey, {}) };
let activeMode = 'focus';
let currentSession = 1;
// Length of the current period, fixed when it begins so a settings change mid-session doesn't alter it.
let periodSeconds = settings.focus * 60;
let timeRemaining = periodSeconds;
// Wall-clock time (ms) the running period ends; null while paused. The break window counts down to the same value.
let endsAt = null;
let timerInterval = null;
let isBreakEnforced = false;
// Names the current break's doodle file, so reopening the doodle page (or restarting Seshd) continues the same drawing.
let doodleId = null;
// When the timer last did anything (started, paused, finished, changed mode). A new study day since then starts a fresh cycle.
let lastActiveAt = null;
// Set when a new day reset the cycle, so the timer can say so until you start.
let isFreshDay = false;

function getDuration(mode) { return settings[mode] * 60; }
function isRunning() { return endsAt !== null; }
function secondsUntil(time) { return Math.max(0, Math.ceil((time - Date.now()) / 1000)); }

function studyDayOf(time) {
  const date = new Date(time);
  date.setHours(date.getHours() - DAY_STARTS_AT_HOUR);
  return date.toDateString();
}

function markActive(time = Date.now()) {
  lastActiveAt = time;
  isFreshDay = false;
}

function saveTimerState() {
  localStorage.setItem(timerStateKey, JSON.stringify({ activeMode, currentSession, periodSeconds, timeRemaining, endsAt, isBreakEnforced, doodleId, lastActiveAt }));
}

function updateDate() {
  todayDate.textContent = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
}

function setBreakEnforcement(isEnforced) {
  const wasEnforced = isBreakEnforced;
  isBreakEnforced = isEnforced;
  timerCard.classList.toggle('break-active', isEnforced);
  timerControls.forEach((button) => { button.disabled = isEnforced; });
  updateProtectionCard();
  updateDoodleButton();
  if (isEnforced && isRunning()) {
    window.seshdBreak?.start({ endsAt, type: breakType(), durationSeconds: periodSeconds, id: doodleId });
  } else if (!isEnforced && wasEnforced) {
    window.seshdBreak?.end();
  }
}

function breakType() { return activeMode === 'longBreak' ? 'long' : 'short'; }

// Unprotected breaks get a button to open the doodle page in an ordinary window.
function updateDoodleButton() {
  doodleButton.hidden = activeMode === 'focus' || isBreakEnforced;
}

function openDoodleWindow() {
  if (activeMode === 'focus' || isBreakEnforced) return;
  window.seshdBreak?.openDoodle({ id: doodleId, type: breakType(), endsAt, remaining: timeRemaining, total: periodSeconds });
}

// Keeps an open doodle window's countdown in step when the break is paused, resumed or reset.
function syncDoodleWindow() {
  if (activeMode === 'focus' || isBreakEnforced) return;
  window.seshdBreak?.update({ endsAt, remaining: timeRemaining, total: periodSeconds });
}

function updateSessionLabel() {
  sessionLabel.textContent = `Session ${currentSession} of ${settings.sessionsPerCycle}`;
  progress.setAttribute('aria-label', `Session ${currentSession} of ${settings.sessionsPerCycle}`);
  progress.replaceChildren(...Array.from({ length: settings.sessionsPerCycle }, (_, index) => {
    const dot = document.createElement('span');
    dot.className = `progress-dot${index < currentSession - 1 ? ' complete' : ''}`;
    return dot;
  }));
  // Only offer a fresh cycle when there is one to leave: past session 1, or on a break.
  cycleReset.hidden = currentSession === 1 && activeMode === 'focus';
}

function updateNextUp() {
  if (activeMode === 'focus') {
    const isLongBreak = currentSession === settings.sessionsPerCycle;
    nextUp.textContent = `${isLongBreak ? settings.longBreak : settings.shortBreak} minute ${isLongBreak ? 'long' : 'short'} break`;
  } else nextUp.textContent = `${settings.focus} minute focus session`;
}

function updateProtectionCard() {
  if (isBreakEnforced) {
    protectionTitle.textContent = 'This break is protected';
    protectionCopy.textContent = 'Focus controls come back when the break timer runs out.';
  } else if (settings.breakEnforcement) {
    protectionTitle.textContent = 'Break protection is on';
    protectionCopy.textContent = activeMode === 'focus'
      ? 'Your next break opens full screen when this focus session ends.'
      : 'Breaks that follow a focus session open full screen.';
  } else {
    protectionTitle.textContent = 'Break protection is off';
    protectionCopy.textContent = 'Turn it on in Settings to give your breaks a full-screen countdown.';
  }
}

function updateBreakWarning() {
  breakWarning.hidden = !(activeMode === 'focus' && settings.breakEnforcement && isRunning() && timeRemaining <= 60);
}

function modeLabel() {
  return activeMode === 'shortBreak' ? 'short break' : activeMode === 'longBreak' ? 'long break' : 'focus';
}

function updateHeadline() {
  const inProgress = timeRemaining < periodSeconds;
  if (isFreshDay && activeMode === 'focus' && !isRunning() && !inProgress) {
    headline.textContent = 'A new day, a fresh cycle.';
    timerPrompt.textContent = 'Yesterday is done. Start with one task.';
  } else if (activeMode === 'focus') {
    headline.textContent = isRunning() ? 'Deep in it.' : inProgress ? 'Pick up where you left off.' : 'Ready to focus?';
    timerPrompt.textContent = 'One task. No rush.';
  } else {
    headline.textContent = isRunning() ? 'Time to rest.' : 'Ready for a break?';
    timerPrompt.textContent = 'Look away. Stretch. Breathe.';
  }
}

// Every change of timer state (start, pause, reset, new mode) relabels this button, so the headline follows it here.
function setToggleLabel(label, icon) {
  timerToggle.innerHTML = `<span aria-hidden="true">${icon}</span> ${label}`;
  timerToggle.setAttribute('aria-label', label);
  updateHeadline();
}

function setStartLabel() { setToggleLabel(`Start ${modeLabel()}`, '▶'); }

function updateDisplay() {
  timerDisplay.textContent = `${Math.floor(timeRemaining / 60)}:${String(timeRemaining % 60).padStart(2, '0')}`;
  timerCard.style.setProperty('--progress', String(1 - timeRemaining / periodSeconds));
  // A session in progress stays visible in the sidebar while you're on another page.
  navTimer.hidden = !isRunning() && timeRemaining === periodSeconds;
  navTimer.textContent = timerDisplay.textContent;
}

function updateModeButtons() {
  modeButtons.forEach((button) => {
    const isActive = button.dataset.mode === activeMode;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', isActive);
  });
}

function updateDashboard() {
  const today = new Date().toDateString();
  const history = readStoredJson(historyKey, []).filter((entry) => entry.date === today);
  todaySessions.textContent = history.length;
  todayFocusMinutes.textContent = history.reduce((total, entry) => total + entry.minutes, 0);
}

function recordCompletedFocus(completedAt) {
  const history = readStoredJson(historyKey, []);
  history.push({ date: new Date(completedAt).toDateString(), minutes: Math.round(periodSeconds / 60), completedAt });
  localStorage.setItem(historyKey, JSON.stringify(history.slice(-500)));
  updateDashboard();
  addWater(Math.round(periodSeconds / 60));
  refreshHistory();
}

function stopInterval() {
  clearInterval(timerInterval);
  timerInterval = null;
}

// Begins ticking toward the already-set endsAt. tick() runs immediately, so an endsAt in the past completes at once.
function runToEndsAt() {
  stopInterval();
  timerInterval = setInterval(tick, 250);
  setToggleLabel(`Pause ${modeLabel()}`, 'Ⅱ');
  updateDisplay();
  saveTimerState();
  syncDoodleWindow();
  tick();
}

// badge is the one word shown on the Dock icon until you come back: what's happening now.
function notifySessionEnd(endedAt, title, body, badge) {
  if (!settings.notifications || Date.now() - endedAt > JUST_ENDED_MS) return;
  window.seshdNotify?.sessionEnd({ title, body, badge });
}

// endedAt is when the period actually ended, which can be in the past if the app was closed.
// The next period is timed from that moment, so a break that should already be under way resumes part-way through.
function finishTimer(endedAt) {
  stopInterval();
  endsAt = null;
  // Timed from when it ended, not now, so a break that ended late last night still counts as last night.
  markActive(endedAt);
  if (activeMode === 'focus') {
    recordCompletedFocus(endedAt);
    const breakMode = currentSession === settings.sessionsPerCycle ? 'longBreak' : 'shortBreak';
    selectMode(breakMode);
    // With break protection on, the full-screen break is the alert.
    if (!settings.breakEnforcement) {
      notifySessionEnd(endedAt, 'Focus session complete', `Nice work. Your ${Math.round(periodSeconds / 60)} minute ${breakMode === 'longBreak' ? 'long' : 'short'} break has started.`, 'Break');
    }
    endsAt = endedAt + timeRemaining * 1000;
    // When catching up after the app was closed, skip the lock for a break that has already ended.
    if (settings.breakEnforcement && endsAt > Date.now()) setBreakEnforcement(true);
    runToEndsAt();
  } else {
    setBreakEnforcement(false);
    const wasLongBreak = activeMode === 'longBreak';
    currentSession = wasLongBreak ? 1 : currentSession + 1;
    selectMode('focus');
    notifySessionEnd(endedAt, "Break's over", wasLongBreak
      ? `A fresh cycle is ready: session 1 of ${settings.sessionsPerCycle}. Start when you are.`
      : `Session ${currentSession} of ${settings.sessionsPerCycle} is ready when you are.`, 'Focus');
  }
}

function tick() {
  if (!isRunning()) return;
  const nextRemaining = secondsUntil(endsAt);
  if (nextRemaining !== timeRemaining) {
    timeRemaining = nextRemaining;
    updateDisplay();
  }
  updateBreakWarning();
  if (timeRemaining === 0) finishTimer(endsAt);
}

function startTimer() {
  if (isRunning()) return;
  markActive();
  endsAt = Date.now() + timeRemaining * 1000;
  runToEndsAt();
}

function pauseTimer() {
  if (!isRunning()) return;
  markActive();
  timeRemaining = secondsUntil(endsAt);
  endsAt = null;
  stopInterval();
  updateDisplay();
  updateBreakWarning();
  setToggleLabel(`Resume ${modeLabel()}`, '▶');
  saveTimerState();
  syncDoodleWindow();
}

function selectMode(mode) {
  stopInterval();
  endsAt = null;
  // Leaving a break closes its doodle window; the drawing is already saved.
  if (activeMode !== 'focus') window.seshdBreak?.end();
  activeMode = mode;
  doodleId = mode === 'focus' ? null : Date.now();
  periodSeconds = getDuration(mode);
  timeRemaining = periodSeconds;
  setBreakEnforcement(false);
  updateDisplay();
  updateBreakWarning();
  setStartLabel();
  updateSessionLabel();
  updateNextUp();
  updateModeButtons();
  updateProtectionCard();
  saveTimerState();
}

function resetTimer() {
  markActive();
  stopInterval();
  endsAt = null;
  periodSeconds = getDuration(activeMode);
  timeRemaining = periodSeconds;
  updateDisplay();
  updateBreakWarning();
  setStartLabel();
  saveTimerState();
  syncDoodleWindow();
}

// Back to session 1 of a fresh cycle, e.g. when picking up studying on a new day.
function resetCycle() {
  markActive();
  currentSession = 1;
  selectMode('focus');
}

// Picking up on a new study day starts again at session 1. A running timer is never interrupted;
// the check runs again once it stops.
function startNewDayIfNeeded() {
  if (!settings.newDayCycle || isRunning()) return;
  if (lastActiveAt === null) {
    // Saved before Seshd tracked this: start tracking from now.
    lastActiveAt = Date.now();
    saveTimerState();
    return;
  }
  if (studyDayOf(lastActiveAt) === studyDayOf(Date.now())) return;
  const alreadyFresh = currentSession === 1 && activeMode === 'focus' && timeRemaining === periodSeconds;
  lastActiveAt = Date.now();
  if (alreadyFresh) {
    saveTimerState();
    return;
  }
  currentSession = 1;
  selectMode('focus');
  isFreshDay = true;
  updateHeadline();
}

function showView(name) {
  Object.entries(views).forEach(([key, view]) => { view.hidden = key !== name; });
  viewLinks.forEach((link) => {
    const isCurrent = link.dataset.view === name;
    if (link.classList.contains('nav-item')) link.classList.toggle('active', isCurrent);
    if (isCurrent && link.classList.contains('nav-item')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (name === 'garden') showGarden();
  if (name === 'history') showHistory();
}

function toggleTimer() { if (isRunning()) pauseTimer(); else startTimer(); }

function populateSettings() {
  settingsInputs.focus.value = settings.focus;
  settingsInputs.shortBreak.value = settings.shortBreak;
  settingsInputs.longBreak.value = settings.longBreak;
  settingsInputs.sessionsPerCycle.value = settings.sessionsPerCycle;
  settingsInputs.breakEnforcement.checked = settings.breakEnforcement;
  settingsInputs.notifications.checked = settings.notifications;
  settingsInputs.newDayCycle.checked = settings.newDayCycle;
}

function openSettings() { populateSettings(); settingsDialog.showModal(); }

function saveSettings(event) {
  event.preventDefault();
  if (!settingsForm.reportValidity()) return;
  const timerUntouched = !isRunning() && timeRemaining === periodSeconds;
  settings = {
    focus: Number(settingsInputs.focus.value),
    shortBreak: Number(settingsInputs.shortBreak.value),
    longBreak: Number(settingsInputs.longBreak.value),
    sessionsPerCycle: Number(settingsInputs.sessionsPerCycle.value),
    breakEnforcement: settingsInputs.breakEnforcement.checked,
    notifications: settingsInputs.notifications.checked,
    newDayCycle: settingsInputs.newDayCycle.checked,
  };
  localStorage.setItem(settingsKey, JSON.stringify(settings));
  if (currentSession > settings.sessionsPerCycle) currentSession = 1;
  // A timer that hasn't started picks up the new length; one in progress keeps counting.
  if (timerUntouched) {
    periodSeconds = getDuration(activeMode);
    timeRemaining = periodSeconds;
    updateDisplay();
  }
  if (isBreakEnforced && !settings.breakEnforcement) setBreakEnforcement(false);
  updateSessionLabel();
  updateNextUp();
  updateProtectionCard();
  updateBreakWarning();
  saveTimerState();
  settingsDialog.close();
}

function restoreTimerState() {
  const stored = readStoredJson(timerStateKey, null);
  if (!stored || !modes.includes(stored.activeMode)) return;
  activeMode = stored.activeMode;
  lastActiveAt = Number.isFinite(stored.lastActiveAt) ? stored.lastActiveAt : null;
  currentSession = Math.min(Math.max(Number(stored.currentSession) || 1, 1), settings.sessionsPerCycle);
  periodSeconds = Number(stored.periodSeconds) > 0 ? Number(stored.periodSeconds) : getDuration(activeMode);
  const storedRemaining = Number(stored.timeRemaining);
  timeRemaining = Number.isFinite(storedRemaining) ? Math.min(Math.max(Math.round(storedRemaining), 0), periodSeconds) : periodSeconds;
  // Older saves have no doodleId; protected breaks used to be named by their end time.
  if (activeMode !== 'focus') doodleId = Number.isFinite(stored.doodleId) ? stored.doodleId : (Number.isFinite(stored.endsAt) ? stored.endsAt : Date.now());
  setStartLabel();
  if (!Number.isFinite(stored.endsAt)) {
    // Was paused (or saved by an older version without endsAt): restore paused, never locked.
    if (timeRemaining < periodSeconds) setToggleLabel(`Resume ${modeLabel()}`, '▶');
    return;
  }
  // Was running: keep counting against the wall clock, catching up on anything that finished while closed.
  endsAt = stored.endsAt;
  isBreakEnforced = Boolean(stored.isBreakEnforced) && activeMode !== 'focus';
  runToEndsAt();
  // Apply the lock's UI and reopen its window if the protected break is still under way.
  setBreakEnforcement(isBreakEnforced && isRunning());
}

timerToggle.addEventListener('click', toggleTimer);
viewLinks.forEach((link) => link.addEventListener('click', (event) => {
  event.preventDefault();
  showView(link.dataset.view);
}));
timerReset.addEventListener('click', resetTimer);
cycleReset.addEventListener('click', resetCycle);
doodleButton.addEventListener('click', openDoodleWindow);
modeButtons.forEach((button) => button.addEventListener('click', () => {
  markActive();
  selectMode(button.dataset.mode);
}));
document.querySelector('#open-settings').addEventListener('click', openSettings);
document.querySelector('#open-timer-options').addEventListener('click', openSettings);
document.querySelector('#close-settings').addEventListener('click', () => settingsDialog.close());
document.querySelector('#restore-defaults').addEventListener('click', () => {
  settingsInputs.focus.value = defaults.focus;
  settingsInputs.shortBreak.value = defaults.shortBreak;
  settingsInputs.longBreak.value = defaults.longBreak;
  settingsInputs.sessionsPerCycle.value = defaults.sessionsPerCycle;
  settingsInputs.breakEnforcement.checked = defaults.breakEnforcement;
  settingsInputs.notifications.checked = defaults.notifications;
  settingsInputs.newDayCycle.checked = defaults.newDayCycle;
});
settingsForm.addEventListener('submit', saveSettings);

restoreTimerState();
startNewDayIfNeeded();
updateDate();
updateDisplay();
updateSessionLabel();
updateNextUp();
updateDashboard();
updateProtectionCard();
updateBreakWarning();
updateModeButtons();
updateDoodleButton();
// Keep the date, today's totals and the cycle correct if the app stays open overnight.
setInterval(() => { updateDate(); updateDashboard(); startNewDayIfNeeded(); }, 60 * 1000);
window.addEventListener('focus', startNewDayIfNeeded);
