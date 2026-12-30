const { app, BrowserWindow, globalShortcut, ipcMain, Tray, Menu, nativeImage, screen, clipboard, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const { DEFAULT_CONFIG, createTranslator } = require('./translator');

const translator = createTranslator();

// ─── 配置持久化 ───────────────────────────────────────────────
const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      return { ...DEFAULT_CONFIG, ...saved };
    }
  } catch (e) {
    console.warn('读取配置失败，使用默认配置:', e.message);
  }
  return { ...DEFAULT_CONFIG };
}

function saveConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
}

let config = loadConfig();

// ─── 窗口与托盘引用 ───────────────────────────────────────────
let mainWindow = null;
let screenshotWindow = null;
let screenshotOrigin = { x: 0, y: 0 };
let resultWindow = null;
let tray = null;

function getIconPath() {
  // Prefer multi-resolution icon (contains 16~256px) for crisp tray & window icons
  const hqIco = path.join(__dirname, '../assets/icon-hq.ico');
  const ico = path.join(__dirname, '../assets/icon.ico');
  const png = path.join(__dirname, '../assets/icon.png');
  if (fs.existsSync(hqIco)) return hqIco;
  if (fs.existsSync(png)) return png;
  if (fs.existsSync(ico)) return ico;
  return '';
}

// ─── 主窗口 ───────────────────────────────────────────────────
function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 650,
    minWidth: 750,
    minHeight: 500,
    title: 'AI 翻译助手',
    backgroundColor: '#0f0f0f',
    frame: false,
    titleBarStyle: 'hidden',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    show: false,
    icon: getIconPath()
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('close', (e) => {
    if (!app.isQuiting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  return mainWindow;
}

// ─── 截图选区窗口（覆盖整个虚拟桌面） ──────────────────────────
function createScreenshotWindow() {
  const displays = screen.getAllDisplays();
  const minX = Math.min(...displays.map(d => d.bounds.x));
  const minY = Math.min(...displays.map(d => d.bounds.y));
  const maxX = Math.max(...displays.map(d => d.bounds.x + d.bounds.width));
  const maxY = Math.max(...displays.map(d => d.bounds.y + d.bounds.height));
  const totalBounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  screenshotOrigin = { x: totalBounds.x, y: totalBounds.y };

  const win = new BrowserWindow({
    ...totalBounds,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    enableLargerThanScreen: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    show: false
  });

  win.loadFile(path.join(__dirname, '../renderer/screenshot.html'));
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);

  win.once('ready-to-show', () => {
    win.show();
    win.focus();
    win.webContents.send('screenshot-window-ready', {
      displays: displays.map(d => d.bounds)
    });
  });

  win.on('closed', () => {
    if (screenshotWindow === win) screenshotWindow = null;
  });

  screenshotWindow = win;
}

// ─── 翻译结果浮窗 ─────────────────────────────────────────────
function createResultWindow(screenX, screenY, width) {
  if (resultWindow) {
    resultWindow.removeAllListeners('close');
    resultWindow.close();
    resultWindow = null;
  }

  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize;
  const winW = Math.min(Math.max(width || 450, 380), 640);
  const winH = 420;
  const winX = Math.max(10, Math.min(screenX || 100, sw - winW - 10));
  const winY = Math.max(10, Math.min(screenY || 100, sh - winH - 10));

  const win = new BrowserWindow({
    x: winX,
    y: winY,
    width: winW,
    height: winH,
    minHeight: 260,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    show: false
  });

  win.loadFile(path.join(__dirname, '../renderer/result.html'));
  win.setAlwaysOnTop(true, 'floating');
  win.on('closed', () => {
    if (resultWindow === win) resultWindow = null;
  });

  resultWindow = win;
  return win;
}

// ─── 系统托盘 ─────────────────────────────────────────────────
function buildTrayMenu() {
  return Menu.buildFromTemplate([
    {
      label: '显示主界面',
      click: () => {
        if (!mainWindow) createMainWindow();
        mainWindow.show();
        mainWindow.focus();
      }
    },
    {
      label: '截图翻译 (' + (config.shortcut || 'Ctrl+Shift+S') + ')',
      click: () => triggerScreenshot()
    },
    { type: 'separator' },
    {
      label: '设置',
      click: () => {
        if (!mainWindow) createMainWindow();
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('open-settings');
      }
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        app.isQuiting = true;
        app.quit();
      }
    }
  ]);
}

function createTray() {
  const icon = nativeImage.createFromPath(getIconPath());
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('AI 翻译助手');
  tray.setContextMenu(buildTrayMenu());
  tray.on('double-click', () => {
    if (!mainWindow) createMainWindow();
    mainWindow.show();
    mainWindow.focus();
  });
}

function updateTrayMenu() {
  if (tray) tray.setContextMenu(buildTrayMenu());
}

// ─── 快捷键与截图触发 ─────────────────────────────────────────
function registerShortcuts() {
  globalShortcut.unregisterAll();
  const shortcut = config.shortcut || 'Ctrl+Shift+S';
  const ok = globalShortcut.register(shortcut, () => triggerScreenshot());
  if (!ok) {
    console.error('快捷键注册失败:', shortcut);
  }
}

function triggerScreenshot() {
  if (screenshotWindow) {
    screenshotWindow.close();
    screenshotWindow = null;
    return;
  }
  createScreenshotWindow();
}

/**
 * Capture selected screen region with correct multi-monitor and DPI scaling.
 * rect: { x, y, width, height } in overlay CSS px; selection absolute = screenshotOrigin + rect.
 */
async function captureRegion(rect) {
  const absX = screenshotOrigin.x + Number(rect.x || 0);
  const absY = screenshotOrigin.y + Number(rect.y || 0);
  const w = Math.max(1, Number(rect.width || 0));
  const h = Math.max(1, Number(rect.height || 0));

  const targetDisplay = screen.getDisplayNearestPoint({
    x: Math.round(absX + w / 2),
    y: Math.round(absY + h / 2)
  });

  // Ask for physical-pixel resolution to avoid downscaling on HiDPI displays
  const sf = targetDisplay.scaleFactor || 1;
  const thumbSize = {
    width: Math.round(targetDisplay.bounds.width * sf),
    height: Math.round(targetDisplay.bounds.height * sf)
  };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: thumbSize });
  if (!sources.length) throw new Error('无法获取屏幕图像');

  const displayId = String(targetDisplay.id);
  const src = sources.find(s => String(s.display_id) === displayId) || sources[0];
  const imgSize = src.thumbnail.getSize();
  if (!imgSize.width || !imgSize.height) throw new Error('屏幕截图为空');

  const scaleX = imgSize.width / targetDisplay.bounds.width;
  const scaleY = imgSize.height / targetDisplay.bounds.height;
  const cx = Math.max(0, Math.round((absX - targetDisplay.bounds.x) * scaleX));
  const cy = Math.max(0, Math.round((absY - targetDisplay.bounds.y) * scaleY));
  const cw = Math.min(imgSize.width - cx, Math.max(1, Math.round(w * scaleX)));
  const ch = Math.min(imgSize.height - cy, Math.max(1, Math.round(h * scaleY)));

  const cropped = src.thumbnail.crop({ x: cx, y: cy, width: cw, height: ch });
  return {
    base64: cropped.toDataURL(),
    popupX: Math.round(absX),
    popupY: Math.round(absY + h + 12),
    cssWidth: w
  };
}

// ─── IPC 处理 ─────────────────────────────────────────────────
ipcMain.on('window-minimize', () => { if (mainWindow) mainWindow.minimize(); });
ipcMain.on('window-maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window-close', () => { if (mainWindow) mainWindow.hide(); });

ipcMain.handle('get-config', () => config);
ipcMain.handle('save-config', (e, newConfig) => {
  config = { ...config, ...newConfig };
  saveConfig(config);
  registerShortcuts();
  updateTrayMenu();
  return { success: true };
});

ipcMain.on('trigger-screenshot', () => triggerScreenshot());

ipcMain.on('screenshot-selected', async (e, rect) => {
  if (screenshotWindow) screenshotWindow.hide();
  try {
    // Allow overlay window to finish hiding before capturing desktop
    await new Promise(r => setTimeout(r, 180));
    const shot = await captureRegion(rect || {});

    if (config.copyToClipboard) {
      try {
        clipboard.writeImage(nativeImage.createFromDataURL(shot.base64));
      } catch (clipErr) {
        console.error('复制截图到剪贴板失败:', clipErr.message);
      }
    }

    if (screenshotWindow) {
      screenshotWindow.close();
      screenshotWindow = null;
    }

    const rw = createResultWindow(shot.popupX, shot.popupY, shot.cssWidth);
    rw.webContents.once('did-finish-load', () => {
      if (!rw.isDestroyed()) {
        rw.webContents.send('translate-image', {
          imageData: shot.base64,
          sourceLang: config.sourceLang,
          targetLang: config.targetLang
        });
      }
    });
  } catch (err) {
    console.error('截图失败:', err.message);
    if (screenshotWindow) {
      screenshotWindow.close();
      screenshotWindow = null;
    }
    if (mainWindow) {
      mainWindow.show();
      mainWindow.webContents.send('screenshot-error', err.message);
    }
  }
});

ipcMain.on('screenshot-cancelled', () => {
  if (screenshotWindow) {
    screenshotWindow.close();
    screenshotWindow = null;
  }
});

ipcMain.handle('translate-text', async (e, { text, sourceLang, targetLang } = {}) => {
  return translator.translateText(config, { text, sourceLang, targetLang });
});

ipcMain.handle('translate-image', async (e, { imageData, sourceLang, targetLang } = {}) => {
  return translator.translateImage(config, { imageData, sourceLang, targetLang });
});

ipcMain.handle('toggle-pin', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win || win.isDestroyed()) return false;
  const next = !win.isAlwaysOnTop();
  win.setAlwaysOnTop(next, 'floating');
  return next;
});

ipcMain.on('close-result', () => {
  if (resultWindow) resultWindow.close();
});

ipcMain.on('copy-text', (e, text) => {
  if (typeof text === 'string') clipboard.writeText(text);
});

ipcMain.on('copy-image', (e, dataUrl) => {
  if (typeof dataUrl === 'string') clipboard.writeImage(nativeImage.createFromDataURL(dataUrl));
});

// ─── App 生命周期 ─────────────────────────────────────────────
app.whenReady().then(() => {
  createMainWindow();
  createTray();
  registerShortcuts();
  app.on('activate', () => {
    if (!mainWindow) createMainWindow();
    mainWindow.show();
  });
});

app.on('before-quit', () => {
  app.isQuiting = true;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  // Keep running in system tray on Windows
});
