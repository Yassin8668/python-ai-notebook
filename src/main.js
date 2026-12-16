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
// NOTE: in the packaged AppImage __dirname lives inside app.asar, which an
// external python3 cannot open. So the runner source is embedded here and
// written to userData (a real path) before spawning.
const RUNNER_SRC = `
import sys, io, traceback, json
ns = {"__name__": "__main__"}
count = 0
for line in sys.stdin:
    try:
        req = json.loads(line)
    except Exception:
        continue
    code = req.get("code", "")
    count += 1
    out, err = io.StringIO(), io.StringIO()
    old_out, old_err = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = out, err
    try:
        exec(compile(code, "<cell>", "exec"), ns)
    except BaseException:
        traceback.print_exc(file=err)
    finally:
        sys.stdout, sys.stderr = old_out, old_err
    sys.stdout.write(json.dumps({"count": count, "stdout": out.getvalue(), "stderr": err.getvalue()}) + "\\n")
    sys.stdout.flush()
`;
let kernel = null, kernelBuf = '', kernelErr = '', pending = null;
function resolvePython() {
  const candidates = [process.env.PYTHON, '/usr/bin/python3', '/usr/local/bin/python3', '/bin/python3'].filter(Boolean);
  for (const c of candidates) { try { if (fs.existsSync(c)) return c; } catch {} }
  return 'python3'; // last resort: PATH lookup
}
function kernelCwd() {
  for (const dir of [settings && settings.repoDir, os.homedir(), app.getPath('userData')]) {
    if (!dir) continue;
    try { fs.mkdirSync(dir, { recursive: true }); return dir; } catch {}
  }
  return os.tmpdir();
}
function startKernel() {
  const runnerPath = path.join(app.getPath('userData'), 'kernel-runner.py');
  fs.mkdirSync(path.dirname(runnerPath), { recursive: true });
  fs.writeFileSync(runnerPath, RUNNER_SRC);
  // Sanitize env: AppImage injects LD_LIBRARY_PATH/LD_PRELOAD pointing at
  // bundled libs, which can break the system python3 child process.
  const env = { ...process.env };
  delete env.LD_LIBRARY_PATH; delete env.LD_PRELOAD;
  delete env.PYTHONHOME; delete env.PYTHONPATH;
  env.PATH = ['/usr/local/bin', '/usr/bin', '/bin', env.PATH || ''].filter(Boolean).join(':');
  const python = resolvePython();
  kernel = spawn(python, ['-u', runnerPath], { cwd: kernelCwd(), env });
  kernelBuf = ''; kernelErr = '';
  const proc = kernel;
  proc.stdout.on('data', (d) => {
    kernelBuf += d.toString();
    let i;
    while ((i = kernelBuf.indexOf('\n')) >= 0) {
      const line = kernelBuf.slice(0, i); kernelBuf = kernelBuf.slice(i + 1);
      if (pending) { const p = pending; pending = null; try { p.resolve(JSON.parse(line)); } catch { p.resolve({ count: 0, stdout: '', stderr: line }); } }
    }
  });
  proc.stderr.on('data', (d) => { kernelErr = (kernelErr + d.toString()).slice(-4000); });
  const fail = (detail) => {
    if (kernel === proc) kernel = null; // next run auto-restarts the kernel
    if (pending) {
      const p = pending; pending = null;
      p.resolve({ count: 0, stdout: '', stderr: 'کرنل پایتون متوقف شد.' + (detail ? '\n' + detail : '') + '\nدوباره اجرا کن؛ کرنل خودکار ری‌استارت می‌شود.' });
    }
  };
  proc.on('error', (e) => fail(`spawn ${python}: ${e.message}`));
  proc.on('exit', (code, signal) => fail([kernelErr.trim(), `exit=${code}${signal ? ' signal=' + signal : ''}`].filter(Boolean).join('\n')));
  proc.stdin.on('error', () => {});
}
function runCode(code) {
  return new Promise((resolve) => {
    if (!kernel) startKernel();
    const timer = setTimeout(() => {
      if (pending) { pending = null; try { kernel.kill('SIGKILL'); } catch {} kernel = null;
        resolve({ count: 0, stdout: '', stderr: '⏱ زمان اجرا تمام شد (۳۰ ثانیه). کرنل ری‌استارت شد.' }); }
    }, 30000);
    pending = { resolve: (r) => { clearTimeout(timer); resolve(r); } };
    try { kernel.stdin.write(JSON.stringify({ code }) + '\n'); }
    catch (e) { pending = null; clearTimeout(timer); kernel = null; resolve({ count: 0, stdout: '', stderr: 'کرنل پایتون متوقف شد.\n' + e.message + '\nدوباره اجرا کن؛ کرنل خودکار ری‌استارت می‌شود.' }); }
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


// ---------- starter notebook (seeded once) ----------
function seedStarterNotebook() {
  const dir = path.join(settings.repoDir, 'notebooks');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'شروع کار با نوت‌بوک.ipynb');
  if (fs.existsSync(file)) return;
  if (fs.readdirSync(dir).some(f => f.endsWith('.ipynb'))) return;
  const md = (source) => ({ cell_type: 'markdown', metadata: {}, source });
  const code = (source) => ({ cell_type: 'code', metadata: {}, execution_count: null, outputs: [], source });
  const nb = { cells: [
    md('# شروع کار با نوت‌بوک\n\nاین نوت‌بوک آموزشی خود اپه. هر سلول رو با **Shift+Enter** اجرا کن و برو بعدی.'),
    md('## سلول کد\nکد پایتون روی سیستم خودت اجرا می‌شه. شماره‌ی `In [n]` ترتیب اجرا و `Out [n]` خروجی همون اجراست.'),
    code('name = "یاس"\nprint("سلام", name)'),
    md('## حالت کرنل\nمتغیرها بین سلول‌ها حفظ می‌شن؛ کرنل یه پروسه‌ی پایتون زنده‌ست. سلول بعدی `name` رو می‌شناسه:'),
    code('print(name, "در حال یادگیری AI Engineering است")'),
    md('## سلول نوت\nیادداشت با مارک‌داون: **پررنگ**، `کد` و تیتر با #. روی این سلول دابل‌کلیک کن تا ویرایشش رو ببینی؛ Shift+Enter نمایشش می‌ده.'),
    code('def mean(xs):\n    return sum(xs) / len(xs)\n\nmean([40, 42, 44])'),
    md('## میانبرها\n- **Shift+Enter** اجرا و سلول بعدی\n- **Ctrl+Enter** اجرا بدون جابه‌جایی\n- **Esc** حالت فرمان؛ بعدش **A** سلول بالا، **B** سلول پایین، **M** نوت، **Y** کد، **D D** حذف، **Enter** ویرایش'),
    md('## ذخیره و پوش\nنام رو بالای صفحه بنویس و «ذخیره» رو بزن. آخر کار از سایدبار «پوش کردن» رو بزن تا نوت‌بوک‌ها برن گیت‌هاب. آپدیت اپ هم از داخل خودش میاد؛ لازم نیست بری گیت‌هاب.'),
    code('print("تمام شد. حالا نوت‌بوک خودت رو بساز.")'),
  ], metadata: { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' }, language_info: { name: 'python' } }, nbformat: 4, nbformat_minor: 5 };
  fs.writeFileSync(file, JSON.stringify(nb, null, 1));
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
  seedStarterNotebook();
  createWindow();
  // auto-update (GitHub Releases) — packaged AppImage only, fully in-app
  if (app.isPackaged) {
    try {
      const { autoUpdater } = require('electron-updater');
      autoUpdater.autoDownload = false;
      autoUpdater.autoInstallOnAppQuit = true;
      const send = (type, data) => { if (win && !win.isDestroyed()) win.webContents.send('update-event', { type, ...data }); };
      autoUpdater.on('checking-for-update', () => send('checking', {}));
      autoUpdater.on('update-available', (i) => send('available', { version: i.version }));
      autoUpdater.on('update-not-available', (i) => send('none', { version: i.version }));
      autoUpdater.on('download-progress', (p) => send('progress', { percent: Math.round(p.percent) }));
      autoUpdater.on('update-downloaded', (i) => send('downloaded', { version: i.version }));
      autoUpdater.on('error', (e) => send('error', { message: e.message }));
      win.webContents.once('did-finish-load', () => autoUpdater.checkForUpdates().catch(() => {}));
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
  const safe = name.replace(/[^\p{L}\p{N}\-_ ]/gu, '').trim() || 'untitled';
  const file = safe.endsWith('.ipynb') ? safe : safe + '.ipynb';
  fs.writeFileSync(path.join(settings.repoDir, 'notebooks', file), JSON.stringify(nb, null, 1));
  return file;
});
ipcMain.handle('rename-notebook', (_e, oldName, newName) => {
  const dir = path.join(settings.repoDir, 'notebooks');
  const safe = newName.replace(/[^\p{L}\p{N}\-_ ]/gu, '').trim() || 'untitled';
  const file = safe.endsWith('.ipynb') ? safe : safe + '.ipynb';
  fs.renameSync(path.join(dir, path.basename(oldName)), path.join(dir, file));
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
  if (!app.isPackaged) return { type: 'dev', version: app.getVersion() };
  try {
    const { autoUpdater } = require('electron-updater');
    const res = await autoUpdater.checkForUpdates();
    return { type: 'checked', version: res && res.updateInfo ? res.updateInfo.version : app.getVersion(), current: app.getVersion() };
  } catch (e) { return { type: 'error', message: e.message }; }
});
ipcMain.handle('download-update', async () => {
  if (!app.isPackaged) return false;
  const { autoUpdater } = require('electron-updater');
  await autoUpdater.downloadUpdate();
  return true;
});
ipcMain.handle('install-update', () => {
  const { autoUpdater } = require('electron-updater');
  autoUpdater.quitAndInstall(false, true);
  return true;
});
ipcMain.handle('open-external', (_e, url) => {
  if (typeof url === 'string' && url.startsWith('https://')) return shell.openExternal(url);
  return false;
});
