/**
 * NATURPRO Partners — приём заявок с сайта.
 *
 * Что делает: принимает заявку (POST, JSON), пишет строку в лист «Заявки»
 * этой Google-таблицы и отправляет сообщение в Telegram.
 *
 * Секреты НЕ хранятся в коде. Их нужно вписать в
 * «Настройки проекта» → «Свойства скрипта» (Script Properties):
 *   TELEGRAM_BOT_TOKEN — токен бота от @BotFather
 *   TELEGRAM_CHAT_ID   — кому слать сообщения (личный чат или группа)
 *   TURNSTILE_SECRET   — необязательно; секретный ключ Cloudflare Turnstile
 *
 * Пошаговая инструкция: integrations/README.md
 */

var SHEET_NAME = 'Заявки';

// Колонки таблицы: [ключ, заголовок]
var COLUMNS = [
  ['received_at', 'Дата і час (Київ)'],
  ['name', 'Ім’я'],
  ['phone', 'Телефон'],
  ['messenger', 'Telegram / Viber'],
  ['shop', 'Магазин / Instagram / маркетплейс'],
  ['format', 'Формат'],
  ['intent', 'Кнопка (intent)'],
  ['utm_source', 'utm_source'],
  ['utm_medium', 'utm_medium'],
  ['utm_campaign', 'utm_campaign'],
  ['utm_content', 'utm_content'],
  ['utm_term', 'utm_term'],
  ['referrer', 'Referrer'],
  ['page_url', 'Сторінка'],
  ['submitted_at', 'Час у браузері'],
];

var FORMAT_LABELS = { drop: 'Дропшипінг', opt: 'Гурт', undecided: 'Ще не визначився' };
var INTENT_LABELS = {
  hero: 'Стати партнером (перший екран)',
  price: 'Отримати прайс',
  content: 'Отримати доступ до контенту',
  drop: 'Стати дроп-партнером',
  wholesale: 'Запитати гуртові умови',
  sticky: 'Кнопка внизу екрана (телефон)',
};

function doPost(e) {
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    // Honeypot: люди это поле не видят и не заполняют. Боту отвечаем «ок» и ничего не сохраняем.
    if (data.website) return json_({ ok: true });

    var lead = {};
    COLUMNS.forEach(function (c) { lead[c[0]] = clean_(data[c[0]], c[0] === 'page_url' || c[0] === 'referrer' ? 500 : 200); });
    if (!lead.name || !lead.phone) return json_({ ok: false, error: 'required' });
    lead.format = FORMAT_LABELS[lead.format] || lead.format || FORMAT_LABELS.drop;
    lead.intent = INTENT_LABELS[lead.intent] || lead.intent;
    lead.received_at = Utilities.formatDate(new Date(), 'Europe/Kyiv', 'yyyy-MM-dd HH:mm:ss');

    if (!checkTurnstile_(data.turnstile_token)) return json_({ ok: false, error: 'captcha' });

    saveRow_(lead);

    // Ошибка Telegram не должна терять заявку: строка уже в таблице.
    try { sendTelegram_(formatMessage_(lead)); } catch (err) { console.error('Telegram: ' + err); }

    return json_({ ok: true });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server' });
  }
}

// Открыв ссылку /exec в браузере, увидите «OK» — значит скрипт развёрнут.
function doGet() {
  return ContentService.createTextOutput('OK');
}

/**
 * Находит chat_id автоматически. Перед запуском: впишите TELEGRAM_BOT_TOKEN
 * в «Свойства скрипта» и напишите боту (или в группу с ботом) любое сообщение.
 * Скрипт сохранит в TELEGRAM_CHAT_ID чат, из которого пришло ПОСЛЕДНЕЕ сообщение.
 */
function findChatId() {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('TELEGRAM_BOT_TOKEN');
  if (!token) throw new Error('Спочатку впишіть TELEGRAM_BOT_TOKEN у «Свойства скрипта».');
  var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/getUpdates', { muteHttpExceptions: true });
  var body = JSON.parse(res.getContentText());
  if (!body.ok) throw new Error('Telegram відповів помилкою: ' + body.description + '. Перевірте токен.');
  var chats = [];
  body.result.forEach(function (u) {
    var m = u.message || u.channel_post || u.my_chat_member || {};
    if (m.chat) chats.push(m.chat);
  });
  if (!chats.length) throw new Error('Повідомлень не знайдено. Напишіть боту будь-яке повідомлення й запустіть ще раз.');
  chats.forEach(function (c) {
    console.log('Чат: ' + (c.title || [c.first_name, c.last_name].join(' ').trim()) + ' → ' + c.id);
  });
  var last = chats[chats.length - 1];
  props.setProperty('TELEGRAM_CHAT_ID', String(last.id));
  console.log('✅ Збережено TELEGRAM_CHAT_ID = ' + last.id + ' (' + (last.title || last.first_name) + ')');
}

/** Запустите вручную в редакторе, чтобы дать доступы и проверить таблицу и Telegram. */
function testSetup() {
  saveRow_({
    received_at: Utilities.formatDate(new Date(), 'Europe/Kyiv', 'yyyy-MM-dd HH:mm:ss'),
    name: 'ТЕСТ — можна видалити', phone: '+380000000000', format: 'Дропшипінг',
  });
  sendTelegram_('✅ NATURPRO: тестове повідомлення. Таблиця й Telegram підключені.');
}

function saveRow_(lead) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(COLUMNS.map(function (c) { return c[1]; }));
      sheet.getRange(1, 1, 1, COLUMNS.length).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
    sheet.appendRow(COLUMNS.map(function (c) { return safeCell_(lead[c[0]] || ''); }));
  } finally {
    lock.releaseLock();
  }
}

function formatMessage_(l) {
  var lines = [
    '<b>Нова заявка — NATURPRO Partners</b>',
    '',
    'Ім’я: ' + esc_(l.name),
    'Телефон: ' + esc_(l.phone),
  ];
  if (l.messenger) lines.push('Telegram / Viber: ' + esc_(l.messenger));
  if (l.shop) lines.push('Магазин: ' + esc_(l.shop));
  lines.push('Формат: ' + esc_(l.format));
  if (l.intent) lines.push('Кнопка: ' + esc_(l.intent));
  var utm = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']
    .filter(function (k) { return l[k]; })
    .map(function (k) { return k.replace('utm_', '') + '=' + l[k]; });
  if (utm.length) lines.push('UTM: ' + esc_(utm.join(', ')));
  if (l.referrer) lines.push('Звідки: ' + esc_(l.referrer));
  lines.push('', l.received_at);
  return lines.join('\n');
}

function sendTelegram_(text) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('TELEGRAM_BOT_TOKEN');
  var chatId = props.getProperty('TELEGRAM_CHAT_ID');
  if (!token || !chatId) throw new Error('Не задані TELEGRAM_BOT_TOKEN або TELEGRAM_CHAT_ID у властивостях скрипта');
  var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ chat_id: chatId, text: text, parse_mode: 'HTML', disable_web_page_preview: true }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error('Telegram ' + res.getResponseCode() + ': ' + res.getContentText());
}

/** Проверка Cloudflare Turnstile — только если задан TURNSTILE_SECRET. */
function checkTurnstile_(token) {
  var secret = PropertiesService.getScriptProperties().getProperty('TURNSTILE_SECRET');
  if (!secret) return true;
  if (!token) return false;
  var res = UrlFetchApp.fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'post',
    payload: { secret: secret, response: String(token) },
    muteHttpExceptions: true,
  });
  try { return JSON.parse(res.getContentText()).success === true; } catch (e) { return false; }
}

function clean_(v, max) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, max);
}

// Чтобы текст вида «=…» не стал формулой в таблице.
function safeCell_(v) {
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
