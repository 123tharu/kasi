/** Google Apps Script that copies Kasi's SMS and transactions into the sheet it is attached to. */
export function sheetsScript(url: string, key: string, token: string): string {
  return `// Kasi → Google Sheets backup
// Paste this into Extensions → Apps Script, save, then run "setup" once.
// It refreshes the "SMS" and "Transactions" tabs every hour. Keep this sheet private.

const KASI_URL = '${url}';
const KASI_KEY = '${key}';
const KASI_TOKEN = '${token}';

function setup() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'syncKasi'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('syncKasi').timeBased().everyHours(1).create();
  syncKasi();
}

function syncKasi() {
  const res = UrlFetchApp.fetch(KASI_URL + '/rest/v1/rpc/kasi_export', {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: KASI_KEY },
    payload: JSON.stringify({ p_token: KASI_TOKEN }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error('Kasi answered ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  }
  const data = JSON.parse(res.getContentText());
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const when = function (s) { return s ? new Date(s) : ''; };
  const io = function (d) { return d === 'credit' ? 'In' : d === 'debit' ? 'Out' : ''; };
  const num = function (n) { return n === null || n === undefined ? '' : Number(n); };

  writeTab(ss, 'SMS',
    ['SMS received', 'Captured by Kasi', 'From', 'Message', 'Kasi status', 'Note', 'Paid on', 'In / Out', 'Amount', 'Currency',
     'Original amount', 'Original currency', 'Merchant', 'Category', 'Account', 'Waiting for you to confirm'],
    data.sms.map(function (r) {
      return [when(r.received_at), when(r.captured_at), r.sender || '', r.body, r.status, r.note || '', when(r.occurred_at), io(r.direction),
        num(r.amount), r.currency || '', num(r.orig_amount), r.orig_currency || '', r.merchant || '', r.category || '',
        r.account || '', r.pending ? 'Yes' : ''];
    }), [1, 2, 7], 4);

  writeTab(ss, 'Transactions',
    ['Date & time', 'Added to Kasi', 'In / Out', 'Amount', 'Currency', 'Original amount', 'Original currency', 'Rate', 'Merchant',
     'Category', 'Account', 'Note', 'Added by', 'Waiting for you to confirm'],
    data.transactions.map(function (r) {
      return [when(r.occurred_at), when(r.added_at), io(r.direction), num(r.amount), r.currency || '', num(r.orig_amount),
        r.orig_currency || '', num(r.fx_rate), r.merchant || '', r.category || '', r.account || '', r.note || '',
        r.source === 'sms' ? 'SMS' : 'You', r.pending ? 'Yes' : ''];
    }), [1, 2], 0);

  const about = ss.getSheetByName('About') || ss.insertSheet('About');
  about.getRange('A1:B3').setValues([
    ['Last copied from Kasi', new Date()],
    ['SMS', data.sms.length],
    ['Transactions', data.transactions.length],
  ]);
  about.getRange('B1').setNumberFormat('d mmm yyyy, h:mm am/pm');
}

function writeTab(ss, name, head, rows, dateCols, wrapCol) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  sh.clearContents();
  sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
  sh.setFrozenRows(1);
  if (!rows.length) return;
  sh.getRange(2, 1, rows.length, head.length).setValues(rows);
  dateCols.forEach(function (c) { sh.getRange(2, c, rows.length, 1).setNumberFormat('d mmm yyyy, h:mm am/pm'); });
  if (wrapCol) sh.setColumnWidth(wrapCol, 420);
}
`
}
