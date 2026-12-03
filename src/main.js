import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';
import started from 'electron-squirrel-startup';

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (started) {
  app.quit();
}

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
function createBreakWindow({ endsAt: requestedEndsAt, type: requestedType }) {
  const now = Date.now();
  const endsAt = Math.min(Math.max(Number(requestedEndsAt) || 0, now + 1000), now + 90 * 60 * 1000);
  const type = requestedType === 'long' ? 'long' : 'short';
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
    breakWindow.loadURL(breakUrl.toString());
  } else {
    breakWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/break.html`), { query: { endsAt: String(endsAt), type } });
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

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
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
