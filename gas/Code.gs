// 自治会 物品販売 ― Googleシート連携用（任意）
// Googleシートの「拡張機能」→「Apps Script」に、このファイルの中身をすべて貼り付けて使います。
// 各スマホから送られた販売記録を「販売記録」シートにためて、全体の状況をスマホへ返します。

const SHEET_NAME = '販売記録';
const HEADER = ['記録ID', '販売会ID', '販売会', '日時', 'スマホ', '内容', '代金', '商品券', '預かり現金', 'お釣り', '取消', 'データ'];

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(HEADER);
    sh.setFrozenRows(1);
  }
  return sh;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function itemsText_(r) {
  const a = (r.items || []).map(i => i.name + '×' + i.n).join('、');
  const v = (r.vouchers || []).map(x => x.name + '×' + x.n).join('、');
  return v ? a + ' ／券 ' + v : a;
}

// スマホから：全体の記録を読む（?action=list&eventId=...）
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action !== 'list') return json_({ ok: true, message: '動いています' });
  const sh = sheet_();
  const last = sh.getLastRow();
  if (last < 2) return json_({ ok: true, sales: [] });
  const rows = sh.getRange(2, 1, last - 1, HEADER.length).getValues();
  const sales = [];
  for (const row of rows) {
    if (String(row[1]) !== String(p.eventId)) continue;
    try { sales.push(JSON.parse(row[11])); } catch (err) {}
  }
  return json_({ ok: true, sales: sales });
}

// スマホから：販売記録を送る（同じ記録IDは上書き＝取消の反映）
function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'JSONが読めません' }); }
  if (body.action !== 'upsert' || !Array.isArray(body.sales)) return json_({ ok: false, error: '不明な操作です' });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_();
    const last = sh.getLastRow();
    const ids = last >= 2 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0])) : [];
    const index = {};
    ids.forEach((id, i) => index[id] = i + 2);
    const append = [];
    for (const r of body.sales) {
      const copy = Object.assign({}, r, { synced: true });
      const row = [r.id, body.eventId, body.eventName || '', new Date(r.t), r.devName || r.dev, itemsText_(r),
                   r.total, r.vv, r.cash, r.change, r.cancel ? '取消' : '', JSON.stringify(copy)];
      if (index[r.id]) sh.getRange(index[r.id], 1, 1, row.length).setValues([row]);
      else append.push(row);
    }
    if (append.length) sh.getRange(sh.getLastRow() + 1, 1, append.length, HEADER.length).setValues(append);
    return json_({ ok: true, n: body.sales.length });
  } finally {
    lock.releaseLock();
  }
}
