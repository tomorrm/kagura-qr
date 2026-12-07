/**
 * Common, portable QR payload formats.
 * These serializers are pure and contain no network or storage operations.
 * The QR generator enforces the final 2,200-byte payload limit.
 */
const text = value => String(value ?? '').trim();
const noControl = value => !/[\u0000-\u001F\u007F]/u.test(value);

export function emailPayload({address, subject='', body=''}={}) {
  const mail=text(address);
  if (!mail || mail.length>320 || !noControl(mail) ||
      !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/u.test(mail)) {
    throw new Error('有効なメールアドレスを入力してください。');
  }
  const query=[];
  if (subject) query.push('subject='+encodeURIComponent(String(subject)));
  if (body) query.push('body='+encodeURIComponent(String(body)));
  return 'mailto:'+mail+(query.length?'?'+query.join('&'):'');
}

export function smsPayload({number, message=''}={}) {
  const phone=text(number).replace(/[\s()-]/g,'');
  if (!/^\+?[0-9]{3,20}$/.test(phone)) {
    throw new Error('有効な電話番号を入力してください。');
  }
  return 'sms:'+phone+(message?'?body='+encodeURIComponent(String(message)):'');
}

function vcardEscape(value) {
  return String(value ?? '').replace(/\\/g,'\\\\').replace(/\r\n?|\n/g,'\\n')
    .replace(/;/g,'\\;').replace(/,/g,'\\,');
}
function singleLine(value, field) {
  const s=text(value);
  if (!noControl(s)) throw new Error(field+'に制御文字を含めないでください。');
  return s;
}

export function contactPayload({name, organization='', phone='', email='', website=''}={}) {
  const fullName=singleLine(name,'氏名');
  if (!fullName) throw new Error('連絡先の氏名を入力してください。');
  const org=singleLine(organization,'組織名');
  const tel=singleLine(phone,'電話番号');
  const mail=singleLine(email,'メールアドレス');
  const web=singleLine(website,'Webサイト');
  if (tel && !/^\+?[0-9][0-9 ()-]{2,29}$/.test(tel))
    throw new Error('電話番号の形式を確認してください。');
  if (mail && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/u.test(mail))
    throw new Error('メールアドレスの形式を確認してください。');
  if (web) {
    let url;
    try { url=new URL(web); } catch { throw new Error('WebサイトはHTTPSのURLを入力してください。'); }
    if (url.protocol!=='https:' || url.username || url.password)
      throw new Error('Webサイトは認証情報のないHTTPS URLを入力してください。');
  }
  const lines=['BEGIN:VCARD','VERSION:3.0','N:'+vcardEscape(fullName)+';;;;','FN:'+vcardEscape(fullName)];
  if (org) lines.push('ORG:'+vcardEscape(org));
  if (tel) lines.push('TEL;TYPE=CELL:'+vcardEscape(tel));
  if (mail) lines.push('EMAIL;TYPE=INTERNET:'+vcardEscape(mail));
  if (web) lines.push('URL:'+vcardEscape(web));
  lines.push('END:VCARD');
  return lines.join('\r\n');
}
