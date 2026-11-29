import {mergeSnapshots} from './cloudmerge.js?v=sheets-sync-2';

const app = window.trainingCloud;
const byId = id => document.getElementById('cloud-' + id);
const status = text => { byId('status').textContent = text; };
const metaKey = 'training-base-sheets-meta';
const connectionKey = 'training-base-sheets-connection';
const copy = value => JSON.parse(JSON.stringify(value));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
let activeRef;
let metadata, remote, resolution = false, busy = false, confirmedResult, scheduled;

function readMetadata(uid) {
  try {
    const value = JSON.parse(localStorage.getItem(metaKey));
    return value?.uid === uid && Number.isSafeInteger(value.version) && value.state?.version === 2
      ? {...value, state: window.AppModel.normalizeMigratedData(value.state)} : null;
  } catch {
    return null;
  }
}

function remember(version, state) {
  metadata = {uid: activeRef.url, version, state};
  try {
    localStorage.setItem(metaKey, JSON.stringify(metadata));
  } catch {
    status('同步成功，但瀏覽器無法保存同步狀態。請先匯出備份。');
    return false;
  }
  return true;
}

function updateButtons() {
  byId('connect').hidden = Boolean(activeRef);
  byId('sign-out').hidden = !activeRef;
  byId('sync-now').hidden = !activeRef || resolution;
  byId('choice').hidden = !activeRef || !resolution;
  byId('upload').disabled = busy;
  byId('download').disabled = busy || !remote;
  byId('sign-out').disabled = busy;
}

function encode(state) {
  const payload = JSON.stringify(state);
  if (new TextEncoder().encode(payload).length > 850000) throw new Error('too-large');
  return payload;
}

function decode(snapshot) {
  if (!snapshot) return null;
  const {version, payload} = snapshot;
  if (!Number.isSafeInteger(version) || version < 1 || typeof payload !== 'string') throw new Error('invalid');
  const parsed = JSON.parse(payload);
  if (parsed?.version !== 2) throw new Error('invalid');
  return {version, state: window.AppModel.normalizeMigratedData(parsed)};
}

function askForChoice(documentState, message) {
  remote = documentState;
  resolution = true;
  status(message);
  updateButtons();
}

function schedule() {
  clearTimeout(scheduled);
  scheduled = setTimeout(sync, 500);
}

function finishResult(result) {
  const latest = copy(app.snapshot());
  let state;
  try {
    state = mergeSnapshots(result.captured, latest, result.state);
  } catch {
    askForChoice(result, '同步期間本機和雲端都有修改。請先匯出本機備份，再選擇要保留的版本。');
    return;
  }
  if (!equal(state, latest) && !app.apply(state)) {
    askForChoice(result, '雲端資料已讀取，本機瀏覽器無法保存。請先匯出備份。');
    return;
  }
  const remembered = remember(result.version, result.state);
  if (remembered) status('已同步至雲端。');
  if (!equal(state, result.state)) schedule();
}

async function sync() {
  if (!activeRef || resolution) return;
  if (busy) { schedule(); return; }
  if (!app.ready()) {
    schedule();
    return;
  }
  if (confirmedResult) {
    const result = confirmedResult;
    confirmedResult = null;
    finishResult(result);
    return;
  }
  busy = true;
  const current = activeRef;
  const captured = copy(app.snapshot());
  const known = metadata;
  updateButtons();
  try {
    const result = await runSnapshotTransaction(current, async transaction => {
      const existing = decode(await transaction.get());
      if (!known || !existing || existing.version < known.version) return {choice: true, existing};
      let merged;
      try {
        merged = mergeSnapshots(known.state, captured, existing.state);
      } catch {
        return {choice: true, existing};
      }
      if (equal(merged, existing.state)) return {...existing, captured};
      const version = existing.version + 1;
      transaction.set({version, payload: encode(merged)});
      return {version, state: merged, captured};
    });
    if (current !== activeRef) return;
    if (result.choice) {
      const message = !result.existing
        ? '這份試算表還沒有同步資料。請在已有紀錄的手機選「使用本機資料」。'
        : !known ? '找到雲端資料。第一次在此裝置使用時，請確認要用哪一份。'
          : '本機和雲端有無法自動合併的變更。請先匯出本機備份，再選擇要保留的版本。';
      askForChoice(result.existing, message);
    } else if (app.ready()) {
      finishResult(result);
    } else {
      confirmedResult = result;
      schedule();
    }
  } catch (error) {
    if (current === activeRef) status(connectionError(error));
  } finally {
    busy = false;
    updateButtons();
    if (current !== activeRef && activeRef) schedule();
  }
}

async function choose(direction) {
  if (!activeRef || busy || !app.ready()) return;
  const upload = direction === 'upload';
  const initial = !remote;
  if (!upload && initial) return;
  if (!confirm(upload
    ? (initial ? '將這台裝置的紀錄設為雲端起始資料？' : '以這台裝置的資料取代雲端版本？')
    : '以雲端版本取代這台裝置的資料？')) return;
  busy = true;
  const current = activeRef;
  const expected = remote?.version ?? 0;
  const captured = copy(app.snapshot());
  updateButtons();
  try {
    const result = await runSnapshotTransaction(current, async transaction => {
      const existing = decode(await transaction.get());
      if ((existing?.version ?? 0) !== expected) return {changed: true, existing};
      if (!upload) return {...existing, captured};
      const version = expected + 1;
      transaction.set({version, payload: encode(captured)});
      return {version, state: captured, captured};
    });
    if (current !== activeRef) return;
    if (result.changed) {
      askForChoice(result.existing, '雲端版本已更新，請重新確認要使用哪一份。');
      return;
    }
    resolution = false;
    if (app.ready()) finishResult(result);
    else {
      confirmedResult = result;
      schedule();
    }
  } catch (error) {
    if (current === activeRef) status(connectionError(error));
  } finally {
    busy = false;
    updateButtons();
    if (current !== activeRef && activeRef) schedule();
  }
}

async function request(connection, fields) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(connection.url, {
      method: 'POST',
      headers: {'Content-Type': 'text/plain;charset=utf-8'},
      body: JSON.stringify({...fields, passcode: connection.passcode}),
      credentials: 'omit',
      redirect: 'follow',
      signal: controller.signal
    });
    if (!response.ok) throw new Error('network');
    const result = await response.json();
    if (!result.ok && result.error !== 'conflict') throw new Error(result.error || 'invalid');
    return result;
  } finally {
    clearTimeout(timeout);
  }
}

async function runSnapshotTransaction(connection, handler) {
  let snapshot = (await request(connection, {action: 'read'})).snapshot;
  for (let attempt = 0; attempt < 4; attempt++) {
    let write;
    const result = await handler({get: () => snapshot, set: value => { write = value; }});
    if (!write) return result;
    const response = await request(connection, {
      action: 'write', expected: snapshot?.version ?? 0, payload: write.payload
    });
    if (response.ok) return result;
    snapshot = response.snapshot;
  }
  throw new Error('busy');
}

function connectionError(error) {
  return ({
    unauthorized: '通行碼有誤，請解除連線後重新輸入。',
    setup: 'Apps Script 尚未設定試算表或通行碼。',
    'too-large': '紀錄超出同步容量，請保留本機資料並匯出 JSON。',
    busy: '另一台裝置正在同步，請稍後按「立即同步」。'
  })[error.message] || '目前無法連線。請確認網路、Apps Script 網址和部署權限。';
}

async function connect(connection) {
  busy = true;
  byId('connect').querySelector('button').disabled = true;
  try {
    await request(connection, {action: 'read'});
    localStorage.setItem(connectionKey, JSON.stringify(connection));
    activeRef = connection;
    metadata = readMetadata(connection.url);
    status('正在讀取試算表資料…');
    schedule();
  } catch (error) {
    status(connectionError(error));
  } finally {
    busy = false;
    byId('connect').querySelector('button').disabled = false;
    updateButtons();
  }
}

byId('connect').addEventListener('submit', event => {
  event.preventDefault();
  const url = byId('url').value.trim();
  const passcode = byId('passcode').value.trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) || passcode.length < 24) {
    status('請輸入以 /exec 結尾的 Apps Script 網址，以及至少 24 字元的通行碼。');
    return;
  }
  connect({url, passcode});
});

byId('sign-out').onclick = () => {
  try { localStorage.removeItem(connectionKey); }
  catch { status('無法移除此瀏覽器儲存的連線設定。'); return; }
  activeRef = null;
  confirmedResult = null;
  resolution = false;
  remote = null;
  byId('passcode').value = '';
  clearTimeout(scheduled);
  status('已解除連線。本機紀錄仍可使用。');
  updateButtons();
};
byId('sync-now').onclick = sync;
byId('upload').onclick = () => choose('upload');
byId('download').onclick = () => choose('download');
window.addEventListener('online', schedule);
window.addEventListener('pageshow', schedule);
document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });
app.onChange(() => {
  if (activeRef && !resolution) status('已儲存在本機，等待雲端同步…');
  schedule();
});
setInterval(() => { if (!document.hidden && activeRef) schedule(); }, 15000);

try {
  const saved = JSON.parse(localStorage.getItem(connectionKey));
  if (saved && /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(saved.url) && typeof saved.passcode === 'string') {
    activeRef = saved;
    metadata = readMetadata(saved.url);
    byId('url').value = saved.url;
    status('正在讀取試算表資料…');
    schedule();
  } else {
    status('輸入 Apps Script 網址和通行碼後即可連線。');
  }
} catch {
  status('瀏覽器無法讀取同步設定。仍可使用本機備份。');
}
updateButtons();
