const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');

let win;
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); }
  catch { return { repoDir: path.join(os.homedir(), 'python-ai-notebook') }; }
}
function saveSettings(s) { fs.mkdirSync(path.dirname(settingsPath()), { recursive: true }); fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2)); }
let settings = null;

// ---------- Python kernel (persistent process, shared state) ----------
let kernel = null, kernelBuf = '', pending = null;
function startKernel() {
  const python = process.env.PYTHON || 'python3';
  kernel = spawn(python, ['-u', path.join(__dirname, 'runner.py')], { cwd: settings.repoDir });
  kernelBuf = '';
  kernel.stdout.on('data', (d) => {
    kernelBuf += d.toString();
    let i;
    while ((i = kernelBuf.indexOf('\n')) >= 0) {
      const line = kernelBuf.slice(0, i); kernelBuf = kernelBuf.slice(i + 1);
      if (pending) { const p = pending; pending = null; try { p.resolve(JSON.parse(line)); } catch { p.resolve({ count: 0, stdout: '', stderr: line }); } }
    }
  });
  kernel.on('exit', () => { kernel = null; if (pending) { pending.resolve({ count: 0, stdout: '', stderr: 'کرنل پایتون متوقف شد.' }); pending = null; } });
}
function runCode(code) {
  return new Promise((resolve) => {
    if (!kernel) startKernel();
    const timer = setTimeout(() => {
      if (pending) { pending = null; try { kernel.kill('SIGKILL'); } catch {} kernel = null;
        resolve({ count: 0, stdout: '', stderr: '⏱ زمان اجرا تمام شد (۳۰ ثانیه). کرنل ری‌استارت شد.' }); }
    }, 30000);
    pending = { resolve: (r) => { clearTimeout(timer); resolve(r); } };
    kernel.stdin.write(JSON.stringify({ code }) + '\n');
  });
}

// ---------- git ----------
function git(args) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd: settings.repoDir, timeout: 120000 }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: (stdout + stderr).trim() });
    });
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 820, backgroundColor: '#101114',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.loadFile(path.join(__dirname, 'index.html'));
}

app.whenReady().then(() => {
  settings = loadSettings();
  fs.mkdirSync(path.join(settings.repoDir, 'notebooks'), { recursive: true });
  createWindow();
  // auto-update (GitHub Releases) — only in packaged AppImage
  if (app.isPackaged) {
    try {
      const { autoUpdater } = require('electron-updater');
      autoUpdater.on('update-available', (i) => win.webContents.send('update-status', `نسخه‌ی جدید ${i.version} پیدا شد، در حال دانلود…`));
      autoUpdater.on('update-downloaded', () => win.webContents.send('update-status', 'آپدیت آماده‌ست؛ با بستن و باز کردن اپ نصب می‌شه.'));
      autoUpdater.on('error', (e) => win.webContents.send('update-status', 'خطای آپدیت: ' + e.message));
      autoUpdater.checkForUpdatesAndNotify().catch(() => {});
    } catch {}
  }
});
app.on('window-all-closed', () => { if (kernel) kernel.kill(); app.quit(); });

ipcMain.handle('get-roadmap', () => JSON.parse(fs.readFileSync(path.join(__dirname, 'roadmap.json'), 'utf8')));
ipcMain.handle('get-settings', () => settings);
ipcMain.handle('set-repo-dir', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (!r.canceled && r.filePaths[0]) { settings.repoDir = r.filePaths[0]; saveSettings(settings); fs.mkdirSync(path.join(settings.repoDir, 'notebooks'), { recursive: true }); }
  return settings;
});
ipcMain.handle('load-progress', () => {
  try { return JSON.parse(fs.readFileSync(path.join(settings.repoDir, 'progress.json'), 'utf8')); } catch { return {}; }
});
ipcMain.handle('save-progress', (_e, progress) => {
  fs.writeFileSync(path.join(settings.repoDir, 'progress.json'), JSON.stringify(progress, null, 2));
  return true;
});
ipcMain.handle('list-notebooks', () => {
  const dir = path.join(settings.repoDir, 'notebooks');
  fs.mkdirSync(dir, { recursive: true });
  return fs.readdirSync(dir).filter(f => f.endsWith('.ipynb')).sort();
});
ipcMain.handle('load-notebook', (_e, name) => {
  return JSON.parse(fs.readFileSync(path.join(settings.repoDir, 'notebooks', name), 'utf8'));
});
ipcMain.handle('save-notebook', (_e, name, nb) => {
  const safe = name.replace(/[^\w\- ]/g, '').trim() || 'untitled';
  const file = safe.endsWith('.ipynb') ? safe : safe + '.ipynb';
  fs.writeFileSync(path.join(settings.repoDir, 'notebooks', file), JSON.stringify(nb, null, 1));
  return file;
});
ipcMain.handle('run-code', (_e, code) => runCode(code));
ipcMain.handle('restart-kernel', () => { if (kernel) kernel.kill('SIGKILL'); kernel = null; return true; });
ipcMain.handle('git-push', async (_e, message) => {
  const log = [];
  let r = await git(['rev-parse', '--is-inside-work-tree']);
  if (!r.ok) return { ok: false, out: 'این پوشه ریپوی گیت نیست:\n' + settings.repoDir + '\nاول ریپو رو کلون کن یا پوشه‌ی درست رو انتخاب کن.' };
  r = await git(['add', 'notebooks', 'progress.json']); log.push(r.out);
  r = await git(['commit', '-m', message || 'notebook update']); log.push(r.out);
  r = await git(['push']); log.push(r.out);
  return { ok: r.ok, out: log.filter(Boolean).join('\n') };
});
ipcMain.handle('check-update', async () => {
  if (!app.isPackaged) return 'حالت توسعه: آپدیت خودکار فقط در نسخه‌ی AppImage کار می‌کنه.';
  try {
    const { autoUpdater } = require('electron-updater');
    const res = await autoUpdater.checkForUpdates();
    return res && res.updateInfo ? `آخرین نسخه روی گیت‌هاب: ${res.updateInfo.version} — نسخه‌ی تو: ${app.getVersion()}` : 'آپدیتی پیدا نشد.';
  } catch (e) { return 'خطای بررسی آپدیت: ' + e.message; }
});
ipcMain.handle('open-external', (_e, url) => {
  if (typeof url === 'string' && url.startsWith('https://')) return shell.openExternal(url);
  return false;
});
