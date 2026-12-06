import { app, BrowserWindow, ipcMain, net, Notification, protocol, screen, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import started from 'electron-squirrel-startup';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

// The app was first released as "seshd". Keep its data (settings, history, garden, doodles) in that folder
// now that the name shows as "Seshd", since some systems treat the two as different folders.
app.setPath('userData', path.join(app.getPath('appData'), 'seshd'));

// Windows only shows notifications for an app with an AppUserModelID; this matches the Squirrel installer's ID.
if (process.platform === 'win32') app.setAppUserModelId('com.squirrel.seshd.seshd');

// Saved doodles are served to pages as seshd-doodle://file/<name>.png, never as raw file paths.
protocol.registerSchemesAsPrivileged([
  { scheme: 'seshd-doodle', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
const DOODLE_FILE = /^(\d+)-(short|long)\.png$/;
const doodlesDirectory = () => path.join(app.getPath('userData'), 'doodles');
// The PNG icon: in the resources folder once packaged, in assets/ during npm start.
const iconPng = () => (app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(app.getAppPath(), 'assets', 'icon.png'));

let mainWindow;
let breakWindow;
let breakTimeout;
// What the open break window is showing ("protected:<endsAt>" or "doodle:<id>"), so repeat requests reuse it.
let breakWindowKey;
let breakWindowIsDoodle = false;
// The doodle the open break window is drawing on, so it can't be deleted out from under it.
let breakWindowDoodleId;

const MAX_BREAK_SECONDS = 90 * 60;
const clampSeconds = (value, minimum = 1) => Math.min(Math.max(Math.round(Number(value)) || 0, minimum), MAX_BREAK_SECONDS);
const doodleIdOf = (value) => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined);
const breakTypeOf = (value) => (value === 'long' ? 'long' : 'short');

function closeBreakWindow() {
  clearTimeout(breakTimeout);
  breakWindowKey = undefined;
  breakWindowIsDoodle = false;
  breakWindowDoodleId = undefined;
  if (!breakWindow || breakWindow.isDestroyed()) return;
  const windowToClose = breakWindow;
  breakWindow = null;
  windowToClose.destroy();
}

function loadBreakPage(window, query) {
  const params = Object.fromEntries(Object.entries(query)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => [key, String(value)]));
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    const url = new URL('break.html', MAIN_WINDOW_VITE_DEV_SERVER_URL);
    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
    window.loadURL(url.toString());
  } else {
    window.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/break.html`), { query: params });
  }
}

function trackBreakWindow(thisWindow, key, isDoodle, doodleId) {
  breakWindow = thisWindow;
  breakWindowKey = key;
  breakWindowIsDoodle = isDoodle;
  breakWindowDoodleId = doodleId;
  thisWindow.once('ready-to-show', () => {
    if (thisWindow.isDestroyed()) return;
    thisWindow.show();
    thisWindow.focus();
  });
  // Only clear the reference if it still points at this window, not a replacement opened since.
  thisWindow.on('closed', () => {
    if (breakWindow !== thisWindow) return;
    breakWindow = null;
    breakWindowKey = undefined;
    breakWindowIsDoodle = false;
    breakWindowDoodleId = undefined;
  });
}

// Protected break: full screen, always on top, hard to dismiss. endsAt is the renderer's wall-clock end time,
// so both windows count down to the same moment.
function createBreakWindow({ endsAt: requestedEndsAt, type, durationSeconds, id }) {
  const now = Date.now();
  const endsAt = Math.min(Math.max(Number(requestedEndsAt) || 0, now + 1000), now + MAX_BREAK_SECONDS * 1000);
  const key = `protected:${Number(requestedEndsAt)}`;
  // The renderer re-sends start when it restores a protected break; keep the window that is already up.
  if (breakWindow && !breakWindow.isDestroyed() && breakWindowKey === key) return;
  closeBreakWindow();
  const targetDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const thisWindow = new BrowserWindow({
    x: targetDisplay.bounds.x,
    y: targetDisplay.bounds.y,
    width: targetDisplay.bounds.width,
    height: targetDisplay.bounds.height,
    show: false,
    frame: false,
    alwaysOnTop: true,
    closable: false,
    minimizable: false,
    maximizable: false,
    movable: false,
    resizable: false,
    skipTaskbar: true,
    backgroundColor: '#101511',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  const doodleId = doodleIdOf(id) ?? doodleIdOf(requestedEndsAt);
  trackBreakWindow(thisWindow, key, false, doodleId);
  thisWindow.setAlwaysOnTop(true, 'screen-saver');
  thisWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  thisWindow.setKiosk(true);
  thisWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'Escape' || (input.meta && input.key.toLowerCase() === 'w') || (input.alt && input.key === 'F4')) event.preventDefault();
  });
  loadBreakPage(thisWindow, {
    endsAt,
    type: breakTypeOf(type),
    total: clampSeconds(durationSeconds),
    id: doodleId,
  });

  // Backstop in case the renderer never calls end (e.g. its window was closed).
  breakTimeout = setTimeout(closeBreakWindow, endsAt - now + 250);
}

// Unprotected break: the same doodle page in an ordinary window you can move, resize and close.
// endsAt is null while the break is paused; remaining is then the time left.
function openDoodleWindow({ id, type, endsAt, remaining, total } = {}) {
  const doodleId = doodleIdOf(id);
  if (!doodleId) return;
  const key = `doodle:${doodleId}`;
  if (breakWindow && !breakWindow.isDestroyed() && breakWindowKey === key) {
    if (breakWindow.isMinimized()) breakWindow.restore();
    breakWindow.focus();
    return;
  }
  closeBreakWindow();
  const display = mainWindow && !mainWindow.isDestroyed() ? screen.getDisplayMatching(mainWindow.getBounds()) : screen.getPrimaryDisplay();
  const { workArea } = display;
  const width = Math.min(1180, workArea.width - 40);
  const height = Math.min(800, workArea.height - 40);
  const thisWindow = new BrowserWindow({
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + (workArea.height - height) / 2),
    width,
    height,
    minWidth: 860,
    minHeight: 600,
    show: false,
    backgroundColor: '#101511',
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  trackBreakWindow(thisWindow, key, true, doodleId);
  loadBreakPage(thisWindow, {
    windowed: 1,
    id: doodleId,
    type: breakTypeOf(type),
    endsAt: Number(endsAt) > 0 ? Number(endsAt) : undefined,
    remaining: clampSeconds(remaining, 0),
    total: clampSeconds(total),
  });
}

const createWindow = () => {
  // Create the browser window.
  mainWindow = new BrowserWindow({
    width: 1200,
    // Linux uses this as the window and taskbar icon; macOS and Windows use the packaged app's icon.
    ...(process.platform === 'linux' && { icon: iconPng() }),
    height: 700,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      // Keep the timer on time while the window is hidden or minimized, so breaks start when they should.
      backgroundThrottling: false,
    },
  });

  mainWindow.on('focus', clearAttention);

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }

};

// Only the main window runs the timer, so only it may open or close break windows.
const fromMainWindow = (event) => mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents;

ipcMain.handle('break-enforcement:start', (event, breakDetails) => {
  if (fromMainWindow(event)) createBreakWindow(breakDetails ?? {});
});

ipcMain.handle('break-enforcement:end', (event) => {
  if (fromMainWindow(event)) closeBreakWindow();
});

ipcMain.handle('doodle:open', (event, details) => {
  if (fromMainWindow(event)) openDoodleWindow(details);
});

// Pausing, resuming or resetting a break moves its countdown; pass that on to an open doodle window.
ipcMain.handle('doodle:update', (event, { endsAt, remaining, total } = {}) => {
  if (!fromMainWindow(event) || !breakWindowIsDoodle || !breakWindow || breakWindow.isDestroyed()) return;
  breakWindow.webContents.send('break:update', {
    endsAt: Number(endsAt) > 0 ? Number(endsAt) : null,
    remaining: clampSeconds(remaining, 0),
    total: clampSeconds(total),
  });
});

// Notifications are kept referenced until dismissed; otherwise they can be garbage-collected and lose their click handler.
const activeNotifications = new Set();

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// Dock badge (macOS) or flashing taskbar button (Windows/Linux) until you come back to Seshd.
// Unlike system notifications, these work even when the app isn't code-signed.
function requestAttention(badge) {
  if (process.platform === 'darwin') {
    app.dock?.bounce('informational');
    app.dock?.setBadge(String(badge ?? '').slice(0, 8) || '•');
  } else {
    mainWindow.flashFrame(true);
  }
}

function clearAttention() {
  if (process.platform === 'darwin') app.dock?.setBadge('');
  else if (mainWindow && !mainWindow.isDestroyed()) mainWindow.flashFrame(false);
}

// When a session ends and Seshd isn't the window you're looking at: get your attention, and show a silent
// notification. macOS refuses notifications from unsigned builds (including development), so the Dock cue
// is what you'll see there until the app is signed.
ipcMain.handle('session:notify', (event, { title, body, badge } = {}) => {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return false;
  if (mainWindow.isFocused()) return false;
  requestAttention(badge);
  if (!Notification.isSupported()) return true;
  const notification = new Notification({ title: String(title ?? '').slice(0, 100), body: String(body ?? '').slice(0, 240), silent: true });
  activeNotifications.add(notification);
  const release = () => activeNotifications.delete(notification);
  notification.on('click', () => { showMainWindow(); release(); });
  notification.on('close', release);
  notification.on('failed', release);
  notification.show();
  return true;
});

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_DOODLE_BYTES = 10 * 1024 * 1024;

// Break doodles are kept as PNG files in the app's data folder, one per break, named by its end time.
// png: null deletes the file (the page was cleared).
// The break page loads its doodle back if it is reopened (or Seshd restarts) during the same break.
ipcMain.handle('doodles:load', (event, { id, type } = {}) => {
  if (!breakWindow || event.sender !== breakWindow.webContents) return null;
  const doodleId = doodleIdOf(id);
  if (!doodleId) return null;
  try {
    return fs.readFileSync(path.join(doodlesDirectory(), `${doodleId}-${breakTypeOf(type)}.png`));
  } catch {
    return null;
  }
});

ipcMain.handle('doodles:save', (event, { id, type, png } = {}) => {
  if (!breakWindow || event.sender !== breakWindow.webContents) return false;
  if (!Number.isSafeInteger(id) || id <= 0) return false;
  const directory = doodlesDirectory();
  const file = path.join(directory, `${id}-${type === 'long' ? 'long' : 'short'}.png`);
  if (png === null) {
    fs.rmSync(file, { force: true });
    return true;
  }
  const bytes = Buffer.from(png);
  if (bytes.length > MAX_DOODLE_BYTES || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return false;
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(file, bytes);
  return true;
});

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
// Newest first. The version query changes whenever a file is rewritten, so pages never show a stale copy.
// Deleting moves the file to the system Trash (Recycle Bin on Windows), so it can still be restored.
// Answers 'trashed', 'missing', 'open' (its break page is still open) or 'failed'.
ipcMain.handle('doodles:delete', async (event, { id, type } = {}) => {
  if (!fromMainWindow(event)) return 'failed';
  const doodleId = doodleIdOf(id);
  if (!doodleId) return 'failed';
  if (breakWindow && !breakWindow.isDestroyed() && breakWindowDoodleId === doodleId) return 'open';
  const file = path.join(doodlesDirectory(), `${doodleId}-${breakTypeOf(type)}.png`);
  if (!fs.existsSync(file)) return 'missing';
  try {
    await shell.trashItem(file);
    return 'trashed';
  } catch {
    return 'failed';
  }
});

ipcMain.handle('doodles:list', (event) => {
  if (!fromMainWindow(event)) return [];
  let names;
  try { names = fs.readdirSync(doodlesDirectory()); } catch { return []; }
  return names
    .map((name) => DOODLE_FILE.exec(name))
    .filter(Boolean)
    .map(([name, id, type]) => {
      const { mtimeMs } = fs.statSync(path.join(doodlesDirectory(), name));
      return { id: Number(id), type, url: `seshd-doodle://file/${name}?v=${Math.round(mtimeMs)}` };
    })
    .sort((a, b) => b.id - a.id);
});

app.whenReady().then(() => {
  // Packaged builds get their icon from the app bundle; show it in the Dock during npm start too.
  if (!app.isPackaged && process.platform === 'darwin') app.dock.setIcon(iconPng());
  protocol.handle('seshd-doodle', (request) => {
    const name = path.basename(decodeURIComponent(new URL(request.url).pathname));
    if (!DOODLE_FILE.test(name)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(path.join(doodlesDirectory(), name)).toString());
  });
  createWindow();

  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => closeBreakWindow());

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.
