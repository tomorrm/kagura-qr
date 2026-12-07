/**
 * Common, portable QR payload formats.
 * These serializers are pure and contain no network or storage operations.
 * The QR generator enforces the final 2,200-byte payload limit.
 */
const text = value => String(value ?? '').trim();
const noControl = value => !/[\u0000-\u001F\u007F-\u009F]/u.test(value);
const encoder = new TextEncoder();

// Conservative ASCII dot-atom mailbox; quoted local parts and SMTPUTF8 are
// intentionally unsupported. Percent-encode the local part for RFC 6068.
function mailbox(value) {
  const raw=String(value ?? '');
  const mail=text(raw);
  const parts=mail.split('@');
  const [local,domain]=parts;
  if (!noControl(raw) || parts.length!==2 || local.length>64 || !domain ||
      domain.length>253 || mail.length>254 || !domain.includes('.') ||
      !/^[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+)*$/.test(local) ||
      !domain.split('.').every(label=>/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label))) {
    throw new Error('有効なメールアドレス（ASCII形式）を入力してください。');
  }
  return {local,domain};
}
const encodeUriValue = value => encodeURIComponent(value).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
function singleLine(value, field) {
  const raw=String(value ?? '');
  if (!noControl(raw)) throw new Error(field+'に制御文字を含めないでください。');
  return text(raw);
}
function messageText(value, field) {
  const raw=String(value ?? '');
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u.test(raw))
    throw new Error(field+'に制御文字を含めないでください。');
  return raw;
}

export function emailPayload({address, subject='', body=''}={}) {
  const {local,domain}=mailbox(address);
  const header=String(subject ?? '');
  if (!noControl(header)) throw new Error('件名に改行や制御文字を含めないでください。');
  const message=messageText(body,'本文').replace(/\r\n|\r|\n/g,'\r\n');
  const query=[];
  if (header) query.push('subject='+encodeUriValue(header));
  if (message) query.push('body='+encodeUriValue(message));
  return 'mailto:'+encodeUriValue(local)+'@'+domain+(query.length?'?'+query.join('&'):'');
}

export function smsPayload({number, message=''}={}) {
  const phone=singleLine(number,'電話番号').replace(/[ ()-]/g,'');
  if (!/^\+?[0-9]{3,20}$/.test(phone)) {
    throw new Error('有効な電話番号を入力してください。');
  }
  const body=messageText(message,'メッセージ');
  return 'sms:'+phone+(body?'?body='+encodeUriValue(body):'');
}

function vcardEscape(value) {
  return String(value ?? '').replace(/\\/g,'\\\\').replace(/\r\n?|\n/g,'\\n')
    .replace(/;/g,'\\;').replace(/,/g,'\\,');
}
// Fold to at most 75 UTF-8 octets, including the leading continuation space.
// Iteration by code point prevents splitting a multibyte character.
function foldLine(line) {
  let result='', bytes=0;
  for (const char of line) {
    const length=encoder.encode(char).length;
    if (bytes+length>75) { result+='\r\n '; bytes=1; }
    result+=char; bytes+=length;
  }
  return result;
}

export function contactPayload({name='', familyName='', givenName='', organization='', phone='', email='', website=''}={}) {
  const family=singleLine(familyName,'姓');
  const given=singleLine(givenName,'名');
  const fullName=singleLine(name,'表示名') || [family,given].filter(Boolean).join(' ');
  if (!fullName) throw new Error('連絡先の表示名または姓・名を入力してください。');
  const org=singleLine(organization,'組織名');
  const tel=singleLine(phone,'電話番号');
  const mail=singleLine(email,'メールアドレス');
  const web=singleLine(website,'Webサイト');
  if (tel && !/^\+?[0-9][0-9 ()-]{2,29}$/.test(tel))
    throw new Error('電話番号の形式を確認してください。');
  if (mail) mailbox(mail);
  let websiteUrl='';
  if (web) {
    let url;
    try { url=new URL(web); } catch { throw new Error('WebサイトはHTTPSのURLを入力してください。'); }
    if (url.protocol!=='https:' || url.username || url.password)
      throw new Error('Webサイトは認証情報のないHTTPS URLを入力してください。');
    websiteUrl=url.href;
  }
  // Preserve an unstructured display name in FN; do not guess its surname.
  const lines=['BEGIN:VCARD','VERSION:3.0','N:'+vcardEscape(family)+';'+vcardEscape(given)+';;;','FN:'+vcardEscape(fullName)];
  if (org) lines.push('ORG:'+vcardEscape(org));
  if (tel) lines.push('TEL;TYPE=CELL:'+vcardEscape(tel));
  if (mail) lines.push('EMAIL;TYPE=INTERNET:'+vcardEscape(mail));
  if (websiteUrl) lines.push('URL:'+websiteUrl);
  lines.push('END:VCARD');
  return lines.map(foldLine).join('\r\n')+'\r\n';
}
