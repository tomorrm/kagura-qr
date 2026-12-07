import test from 'node:test';
import assert from 'node:assert/strict';
import {emailPayload, smsPayload, contactPayload} from '../src/payloads.js';

test('email: query fields encoded rather than injected', () => {
  assert.equal(emailPayload({address:'hello@example.com',subject:'A&B',body:'line 1\nline 2'}),
    'mailto:hello@example.com?subject=A%26B&body=line%201%0D%0Aline%202');
  assert.throws(()=>emailPayload({address:'a@example.com\r\nBcc:evil@example.com'}));
  assert.throws(()=>emailPayload({address:'not-email'}));
});

test('sms: validates number and safely percent-encodes body', () => {
  assert.equal(smsPayload({number:'+81 (90) 1234-5678',message:'こんにちは & hi'}),
    'sms:+819012345678?body='+encodeURIComponent('こんにちは & hi'));
  assert.throws(()=>smsPayload({number:'+1;body=malicious'}));
  assert.throws(()=>smsPayload({number:'abc'}));
});

test('vCard: escapes metacharacters and rejects control characters', () => {
  const card=contactPayload({name:'佐藤, A;B',organization:'Kagura\\Lab',
    phone:'+81 90-1234-5678',email:'a@example.com',website:'https://example.com/'});
  assert.match(card,/^BEGIN:VCARD\r\nVERSION:3.0\r\n/);
  assert.match(card,/FN:佐藤\\, A\\;B\r\n/);
  assert.match(card,/ORG:Kagura\\\\Lab\r\n/);
  assert.match(card,/URL:https:\/\/example.com\/\r\nEND:VCARD\r\n$/);
  assert.throws(()=>contactPayload({name:'a\r\nURL:malicious'}));
  assert.throws(()=>contactPayload({name:'Alice',website:'javascript:alert(1)'}));
  assert.throws(()=>contactPayload({name:''}));
});

test('mailto: encodes reserved local-part characters without injecting query or fragment',()=>{
  assert.equal(emailPayload({address:'a?b&c#d%25+tag@example.com',subject:'安全'}),
    'mailto:a%3Fb%26c%23d%2525%2Btag@example.com?subject='+encodeURIComponent('安全'));
  for(const address of ['a@example.com?bcc=evil.test','a@example.com#evil.test','a..b@example.com',
    '.a@example.com','a@example-.com','a@-example.com','a@example..com','a@example.com\n','\ta@example.com',
    'a@example.com,evil@example.com','a'.repeat(65)+'@example.com','日本@example.com']){
    assert.throws(()=>emailPayload({address}),/メールアドレス/);
  }
  for(const subject of ['line\r\nBcc: other@example.com','line\n','\u0000x','\u0085x'])
    assert.throws(()=>emailPayload({address:'a@example.com',subject}),/件名/);
  assert.throws(()=>emailPayload({address:'a@example.com',body:'x\u0000y'}),/本文/);
  assert.equal(emailPayload({address:'a@example.com',body:'a\rb\nc\r\nd'}),
    'mailto:a@example.com?body=a%0D%0Ab%0D%0Ac%0D%0Ad');
});

test('SMS rejects control characters in numbers and messages',()=>{
  for(const number of ['+8190\n12345678','+819012345678\r','+81\t9012345678'])
    assert.throws(()=>smsPayload({number}));
  assert.throws(()=>smsPayload({number:'1234',message:'bad\u0000'}));
  assert.equal(smsPayload({number:'1234',message:'a\nb'}),'sms:1234?body=a%0Ab');
});

test('vCard uses explicit structured names without guessing and preserves long UTF-8 fields',()=>{
  const name='山田🐧'.repeat(35);
  const card=contactPayload({name,familyName:'山田',givenName:'太郎',organization:'組織'.repeat(35),
    website:'https://example.com/a;b,c?x=a,b'});
  assert.ok(card.split('\r\n').every(line=>new TextEncoder().encode(line).length<=75));
  const unfolded=card.replace(/\r\n[ \t]/g,'');
  assert.ok(unfolded.includes('\r\nN:山田;太郎;;;\r\n'));
  assert.ok(unfolded.includes('\r\nFN:'+name+'\r\n'));
  assert.ok(unfolded.includes('\r\nURL:https://example.com/a;b,c?x=a,b\r\n'));
  assert.ok(contactPayload({familyName:'山田',givenName:'太郎'}).includes('FN:山田 太郎\r\n'));
  assert.ok(contactPayload({name:'Alice Example'}).includes('N:;;;;\r\nFN:Alice Example\r\n'));
  assert.throws(()=>contactPayload({name:'Alice',familyName:'bad\r\n'}));
  assert.throws(()=>contactPayload({name:'Alice',email:'a@example.com?bcc=x.test'}));
});
