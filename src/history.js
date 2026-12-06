import './history.css';

// ---- Data ----
// Completed focus sessions, as recorded by the timer: { date, minutes, completedAt }.

const historyKey = 'seshd-focus-history';
const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_DAYS_LISTED = 14;

function readSessions() {
  let entries;
  try { entries = JSON.parse(localStorage.getItem(historyKey)) ?? []; } catch { entries = []; }
  if (!Array.isArray(entries)) return [];
  return entries
    .map((entry) => ({
      minutes: Math.max(0, Number(entry.minutes) || 0),
      // Older entries may only have the day; place those at noon so they land on the right date.
      completedAt: Number(entry.completedAt) || (Date.parse(entry.date) + DAY_MS / 2) || 0,
    }))
    .filter((entry) => entry.completedAt > 0 && entry.minutes > 0)
    .sort((a, b) => a.completedAt - b.completedAt);
}

function startOfDay(time) {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

// Calendar days, so a day is always midnight to midnight even across daylight-saving changes.
function addDays(dayStart, days) {
  const date = new Date(dayStart);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

function totalsByDay(sessions) {
  const days = new Map();
  sessions.forEach((session) => {
    const day = startOfDay(session.completedAt);
    const totals = days.get(day) ?? { minutes: 0, sessions: 0 };
    totals.minutes += session.minutes;
    totals.sessions += 1;
    days.set(day, totals);
  });
  return days;
}

function minutesBetween(days, firstDay, dayCount) {
  let minutes = 0;
  for (let index = 0; index < dayCount; index += 1) minutes += days.get(addDays(firstDay, index))?.minutes ?? 0;
  return minutes;
}

// Consecutive days with at least one session. Today not studied yet doesn't break the streak.
function streaks(days, today) {
  let current = 0;
  let day = days.has(today) ? today : addDays(today, -1);
  while (days.has(day)) {
    current += 1;
    day = addDays(day, -1);
  }
  let best = 0;
  let run = 0;
  let previous = null;
  [...days.keys()].sort((a, b) => a - b).forEach((dayStart) => {
    run = previous !== null && addDays(previous, 1) === dayStart ? run + 1 : 1;
    best = Math.max(best, run);
    previous = dayStart;
  });
  return { current, best };
}

// ---- Formatting ----

function formatMinutes(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours.toLocaleString()}h ${rest}m` : `${hours.toLocaleString()}h`;
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const dayName = (dayStart, options) => new Date(dayStart).toLocaleDateString(undefined, options);
const timeOf = (time) => new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function dayHeading(dayStart, today) {
  if (dayStart === today) return 'Today';
  if (dayStart === addDays(today, -1)) return 'Yesterday';
  return dayName(dayStart, { weekday: 'long', month: 'long', day: 'numeric' });
}

// ---- Elements ----

const historyView = document.querySelector('#view-history');
const statWeek = document.querySelector('#stat-week');
const statWeekDelta = document.querySelector('#stat-week-delta');
const statStreak = document.querySelector('#stat-streak');
const statStreakBest = document.querySelector('#stat-streak-best');
const statAllTime = document.querySelector('#stat-all-time');
const statAllTimeSessions = document.querySelector('#stat-all-time-sessions');
const chart = document.querySelector('#week-chart');
const chartTotal = document.querySelector('#week-chart-total');
const tooltip = document.querySelector('#week-chart-tooltip');
const chartTable = document.querySelector('#week-chart-table tbody');
const sessionList = document.querySelector('#session-list');

// ---- Stat tiles ----

function renderStats(sessions, days, today) {
  const thisWeek = minutesBetween(days, addDays(today, -6), 7);
  const lastWeek = minutesBetween(days, addDays(today, -13), 7);
  statWeek.textContent = formatMinutes(thisWeek);
  const change = thisWeek - lastWeek;
  statWeekDelta.className = `stat-delta ${change > 0 ? 'up' : change < 0 ? 'down' : ''}`;
  statWeekDelta.textContent = lastWeek === 0 && thisWeek === 0
    ? 'Last 7 days'
    : change === 0
      ? 'Same as the 7 days before'
      : `${change > 0 ? '▲' : '▼'} ${formatMinutes(Math.abs(change))} vs the 7 days before`;

  const { current, best } = streaks(days, today);
  statStreak.textContent = plural(current, 'day');
  statStreakBest.textContent = best > current ? `Best: ${plural(best, 'day')}` : current > 0 ? 'Your best yet' : 'Study today to start one';

  const allMinutes = sessions.reduce((total, session) => total + session.minutes, 0);
  statAllTime.textContent = formatMinutes(allMinutes);
  statAllTimeSessions.textContent = `across ${plural(sessions.length, 'session')}`;
}

// ---- Chart: focus minutes per day, last 7 days ----

const BAR_WIDTH = 24;
const CHART_HEIGHT = 220;
const PADDING = { top: 26, right: 8, bottom: 34, left: 40 };
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
  return element;
}

// A clean axis: 3 to 4 ticks on round minute steps.
function axisScale(maxMinutes) {
  const step = [15, 30, 60, 90, 120, 180, 240].find((candidate) => maxMinutes / candidate <= 4) ?? Math.ceil(maxMinutes / 4 / 60) * 60;
  return { step, max: Math.max(step, Math.ceil(maxMinutes / step) * step) };
}

// Column with a 4px rounded top and a square base on the baseline.
function columnPath(x, y, width, height) {
  const radius = Math.min(4, height, width / 2);
  return `M${x} ${y + height}V${y + radius}Q${x} ${y} ${x + radius} ${y}H${x + width - radius}Q${x + width} ${y} ${x + width} ${y + radius}V${y + height}Z`;
}

function showTooltip(day, column) {
  tooltip.replaceChildren();
  const value = document.createElement('strong');
  value.textContent = day.minutes ? formatMinutes(day.minutes) : 'No focus';
  const detail = document.createElement('span');
  detail.textContent = `${dayName(day.start, { weekday: 'short', month: 'short', day: 'numeric' })}${day.sessions ? ` · ${plural(day.sessions, 'session')}` : ''}`;
  tooltip.append(value, detail);
  tooltip.hidden = false;
  const chartBox = chart.getBoundingClientRect();
  const columnBox = column.getBoundingClientRect();
  const left = columnBox.left - chartBox.left + columnBox.width / 2;
  tooltip.style.left = `${Math.min(Math.max(left, 70), chartBox.width - 70)}px`;
  tooltip.style.top = `${Math.max(0, day.capY - 8)}px`;
}

function hideTooltip() { tooltip.hidden = true; }

function renderChart(days, today) {
  const week = Array.from({ length: 7 }, (_, index) => {
    const start = addDays(today, index - 6);
    return { start, ...(days.get(start) ?? { minutes: 0, sessions: 0 }) };
  });
  const total = week.reduce((sum, day) => sum + day.minutes, 0);
  chartTotal.textContent = total ? `${formatMinutes(total)} in total` : 'Nothing yet this week';

  const width = Math.max(240, chart.clientWidth);
  const plotWidth = width - PADDING.left - PADDING.right;
  const plotHeight = CHART_HEIGHT - PADDING.top - PADDING.bottom;
  const { step, max } = axisScale(Math.max(...week.map((day) => day.minutes), 30));
  const y = (minutes) => PADDING.top + plotHeight - (minutes / max) * plotHeight;
  const band = plotWidth / 7;

  const svg = svgElement('svg', { width, height: CHART_HEIGHT, viewBox: `0 0 ${width} ${CHART_HEIGHT}`, role: 'group', 'aria-label': 'Focus minutes per day for the last 7 days' });

  for (let tick = 0; tick <= max; tick += step) {
    svg.append(svgElement('line', { class: tick === 0 ? 'chart-baseline' : 'chart-grid', x1: PADDING.left, x2: width - PADDING.right, y1: y(tick), y2: y(tick) }));
    const label = svgElement('text', { class: 'chart-tick', x: PADDING.left - 10, y: y(tick) + 4, 'text-anchor': 'end' });
    label.textContent = tick;
    svg.append(label);
  }

  // Only the best day gets a value label; the axis, tooltip and table carry the rest.
  const best = week.reduce((top, day) => (day.minutes > top.minutes ? day : top), week[0]);

  week.forEach((day, index) => {
    const center = PADDING.left + band * (index + 0.5);
    const isToday = day.start === today;
    day.capY = day.minutes ? y(day.minutes) : y(0);
    const column = svgElement('g', {
      class: `chart-column${isToday ? ' today' : ''}`,
      tabindex: 0,
      'aria-label': `${dayName(day.start, { weekday: 'long', month: 'long', day: 'numeric' })}: ${day.minutes ? `${formatMinutes(day.minutes)}, ${plural(day.sessions, 'session')}` : 'no focus'}`,
    });
    // The whole day's band is the hover target, not just the painted bar.
    column.append(svgElement('rect', { class: 'chart-hit', x: center - band / 2, y: PADDING.top - 10, width: band, height: plotHeight + 10 }));
    if (day.minutes) {
      column.append(svgElement('path', { class: 'chart-bar', d: columnPath(center - BAR_WIDTH / 2, y(day.minutes), BAR_WIDTH, y(0) - y(day.minutes)) }));
    }
    if (day === best && day.minutes) {
      const value = svgElement('text', { class: 'chart-value', x: center, y: y(day.minutes) - 8, 'text-anchor': 'middle' });
      value.textContent = formatMinutes(day.minutes);
      column.append(value);
    }
    const label = svgElement('text', { class: 'chart-day', x: center, y: CHART_HEIGHT - 10, 'text-anchor': 'middle' });
    label.textContent = isToday ? 'Today' : dayName(day.start, { weekday: 'short' });
    column.append(label);
    column.addEventListener('pointerenter', () => showTooltip(day, column));
    column.addEventListener('focus', () => showTooltip(day, column));
    column.addEventListener('pointerleave', hideTooltip);
    column.addEventListener('blur', hideTooltip);
    svg.append(column);
  });

  chart.querySelector('svg')?.remove();
  chart.prepend(svg);
  hideTooltip();

  // The same numbers as a table, for screen readers.
  chartTable.replaceChildren(...week.map((day) => {
    const row = document.createElement('tr');
    [dayName(day.start, { weekday: 'long', month: 'short', day: 'numeric' }), String(day.minutes), String(day.sessions)].forEach((text) => {
      const cell = document.createElement('td');
      cell.textContent = text;
      row.append(cell);
    });
    return row;
  }));
}

// ---- Recent sessions ----

function renderSessionList(sessions, today) {
  const since = addDays(today, -(RECENT_DAYS_LISTED - 1));
  const recent = sessions.filter((session) => session.completedAt >= since).reverse();
  if (recent.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'history-empty';
    empty.textContent = sessions.length
      ? `No sessions in the last ${RECENT_DAYS_LISTED} days. Your earlier ones still count toward your all-time total.`
      : 'No sessions yet. Finish a focus session and it will show up here.';
    sessionList.replaceChildren(empty);
    return;
  }
  const groups = new Map();
  recent.forEach((session) => {
    const day = startOfDay(session.completedAt);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(session);
  });
  sessionList.replaceChildren(...[...groups].map(([day, items]) => {
    const section = document.createElement('section');
    section.className = 'history-day';
    const heading = document.createElement('h3');
    heading.textContent = dayHeading(day, today);
    const total = document.createElement('span');
    total.textContent = `${plural(items.length, 'session')} · ${formatMinutes(items.reduce((sum, item) => sum + item.minutes, 0))}`;
    heading.append(' ', total);
    const list = document.createElement('ol');
    items.forEach((session) => {
      const item = document.createElement('li');
      const time = document.createElement('span');
      time.className = 'session-time';
      time.textContent = `${timeOf(session.completedAt - session.minutes * 60 * 1000)} – ${timeOf(session.completedAt)}`;
      const length = document.createElement('span');
      length.className = 'session-length';
      length.textContent = `${formatMinutes(session.minutes)} focus`;
      item.append(time, length);
      list.append(item);
    });
    section.append(heading, list);
    return section;
  }));
}

// ---- Public ----

function render() {
  const sessions = readSessions();
  const days = totalsByDay(sessions);
  const today = startOfDay(Date.now());
  renderStats(sessions, days, today);
  renderChart(days, today);
  renderSessionList(sessions, today);
}

export function showHistory() { render(); }

// Called when a focus session is recorded, so an open History page stays current.
export function refreshHistory() {
  if (!historyView.hidden) render();
}

let resizeFrame = 0;
window.addEventListener('resize', () => {
  if (historyView.hidden) return;
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => renderChart(totalsByDay(readSessions()), startOfDay(Date.now())));
});
