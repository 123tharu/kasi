/** Google Apps Script that copies Kasi's SMS and transactions into the sheet it is attached to. */
export function sheetsScript(url: string, key: string, token: string): string {
  return `// Kasi → Google Sheets backup
// Paste this into Extensions → Apps Script, save, then run "setup" once.
// Every hour it rewrites one SMS tab and one Transactions tab per year. Keep this sheet private.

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
  const tz = ss.getSpreadsheetTimeZone();
  const when = function (s) { return s ? new Date(s) : ''; };
  const yearOf = function (s) { return Utilities.formatDate(new Date(s), tz, 'yyyy'); };
  const io = function (d) { return d === 'credit' ? 'In' : d === 'debit' ? 'Out' : ''; };
  const num = function (n) { return n === null || n === undefined ? '' : Number(n); };
  const SMS_HEAD = ['SMS received', 'Captured by Kasi', 'From', 'Message', 'Kasi status', 'Note', 'Paid on', 'In / Out', 'Amount', 'Currency',
    'Original amount', 'Original currency', 'Merchant', 'Category', 'Account', 'Waiting for you to confirm'];
  const TX_HEAD = ['Date & time', 'Added to Kasi', 'In / Out', 'Amount', 'Currency', 'Original amount', 'Original currency', 'Rate', 'Merchant',
    'Category', 'Account', 'Note', 'Added by', 'Waiting for you to confirm'];

  // One tab per year: "SMS 2026", "Transactions 2026", then "SMS 2027"… from 1 January.
  const years = {};
  data.sms.forEach(function (r) {
    const y = yearOf(r.received_at);
    (years[y] = years[y] || { sms: [], tx: [] }).sms.push([when(r.received_at), when(r.captured_at), r.sender || '', r.body, r.status,
      r.note || '', when(r.occurred_at), io(r.direction), num(r.amount), r.currency || '', num(r.orig_amount), r.orig_currency || '',
      r.merchant || '', r.category || '', r.account || '', r.pending ? 'Yes' : '']);
  });
  data.transactions.forEach(function (r) {
    const y = yearOf(r.occurred_at);
    (years[y] = years[y] || { sms: [], tx: [] }).tx.push([when(r.occurred_at), when(r.added_at), io(r.direction), num(r.amount),
      r.currency || '', num(r.orig_amount), r.orig_currency || '', num(r.fx_rate), r.merchant || '', r.category || '',
      r.account || '', r.note || '', r.source === 'sms' ? 'SMS' : 'You', r.pending ? 'Yes' : '']);
  });
  const thisYear = Utilities.formatDate(new Date(), tz, 'yyyy');
  years[thisYear] = years[thisYear] || { sms: [], tx: [] };
  const order = Object.keys(years).sort().reverse(); // newest year first

  const about = ss.getSheetByName('About') || ss.insertSheet('About');
  const lines = [['Last copied from Kasi', new Date()]];
  order.forEach(function (y) {
    writeTab(ss, 'SMS ' + y, SMS_HEAD, years[y].sms, [1, 2, 7], 4);
    writeTab(ss, 'Transactions ' + y, TX_HEAD, years[y].tx, [1, 2], 0);
    lines.push(['SMS in ' + y, years[y].sms.length], ['Transactions in ' + y, years[y].tx.length]);
  });
  about.clearContents();
  about.getRange(1, 1, lines.length, 2).setValues(lines);
  about.getRange('A1:A' + lines.length).setFontWeight('bold');
  about.getRange('B1').setNumberFormat('d mmm yyyy, h:mm am/pm');

  // tidy up: tabs from the first version of this script, and the starter tab if it's still empty
  ['SMS', 'Transactions', 'Sheet1'].forEach(function (n) {
    const sh = ss.getSheetByName(n);
    if (sh && ss.getSheets().length > 1 && (n !== 'Sheet1' || sh.getLastRow() === 0)) ss.deleteSheet(sh);
  });
  // tab order: About, then newest year first
  ['About'].concat(order.reduce(function (a, y) { return a.concat(['SMS ' + y, 'Transactions ' + y]); }, [])).forEach(function (n, i) {
    ss.setActiveSheet(ss.getSheetByName(n));
    ss.moveActiveSheet(i + 1);
  });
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
