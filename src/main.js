import { app, BrowserWindow, ipcMain, net, Notification, protocol, screen } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import started from 'electron-squirrel-startup';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

// Windows only shows notifications for an app with an AppUserModelID; this matches the Squirrel installer's ID.
if (process.platform === 'win32') app.setAppUserModelId('com.squirrel.seshd.seshd');

// Saved doodles are served to pages as seshd-doodle://file/<name>.png, never as raw file paths.
protocol.registerSchemesAsPrivileged([
  { scheme: 'seshd-doodle', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
const DOODLE_FILE = /^(\d+)-(short|long)\.png$/;
const doodlesDirectory = () => path.join(app.getPath('userData'), 'doodles');

let mainWindow;
let breakWindow;
let breakTimeout;
let breakEndsAt;

function closeBreakWindow() {
  clearTimeout(breakTimeout);
  breakEndsAt = undefined;
  if (!breakWindow || breakWindow.isDestroyed()) return;
  const windowToClose = breakWindow;
  breakWindow = null;
  windowToClose.destroy();
}

// endsAt is the renderer's wall-clock end time, so both windows count down to the same moment.
function createBreakWindow({ endsAt: requestedEndsAt, type: requestedType, durationSeconds }) {
  const now = Date.now();
  const endsAt = Math.min(Math.max(Number(requestedEndsAt) || 0, now + 1000), now + 90 * 60 * 1000);
  const type = requestedType === 'long' ? 'long' : 'short';
  const total = String(Math.min(Math.max(Math.round(Number(durationSeconds)) || 1, 1), 90 * 60));
  // The renderer re-sends start when it restores a protected break; keep the window that is already up.
  if (breakWindow && !breakWindow.isDestroyed() && breakEndsAt === Number(requestedEndsAt)) return;
  closeBreakWindow();
  breakEndsAt = Number(requestedEndsAt);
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
  breakWindow = thisWindow;
  breakWindow.setAlwaysOnTop(true, 'screen-saver');
  breakWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  breakWindow.setKiosk(true);
  breakWindow.once('ready-to-show', () => {
    if (thisWindow.isDestroyed()) return;
    thisWindow.show();
    thisWindow.focus();
  });
  breakWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'Escape' || (input.meta && input.key.toLowerCase() === 'w') || (input.alt && input.key === 'F4')) event.preventDefault();
  });
  // Only clear the reference if it still points at this window, not a replacement opened since.
  breakWindow.on('closed', () => { if (breakWindow === thisWindow) breakWindow = null; });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    const breakUrl = new URL('break.html', MAIN_WINDOW_VITE_DEV_SERVER_URL);
    breakUrl.searchParams.set('endsAt', String(endsAt));
    breakUrl.searchParams.set('type', type);
    breakUrl.searchParams.set('total', total);
    breakWindow.loadURL(breakUrl.toString());
  } else {
    breakWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/break.html`), { query: { endsAt: String(endsAt), type, total } });
  }

  // Backstop in case the renderer never calls end (e.g. its window was closed).
  breakTimeout = setTimeout(closeBreakWindow, endsAt - now + 250);
}

const createWindow = () => {
  // Create the browser window.
  mainWindow = new BrowserWindow({
    width: 1200,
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

ipcMain.handle('break-enforcement:start', (_event, breakDetails) => {
  createBreakWindow(breakDetails ?? {});
});

ipcMain.handle('break-enforcement:end', () => {
  closeBreakWindow();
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
ipcMain.handle('doodles:list', () => {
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
