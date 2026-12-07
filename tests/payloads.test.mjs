import test from 'node:test';
import assert from 'node:assert/strict';
import {emailPayload, smsPayload, contactPayload} from '../src/payloads.js';

test('email: query fields encoded rather than injected', () => {
  assert.equal(emailPayload({address:'hello@example.com',subject:'A&B',body:'line 1\nline 2'}),
    'mailto:hello@example.com?subject=A%26B&body=line%201%0Aline%202');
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
  assert.match(card,/URL:https:\/\/example.com\/\r\nEND:VCARD$/);
  assert.throws(()=>contactPayload({name:'a\r\nURL:malicious'}));
  assert.throws(()=>contactPayload({name:'Alice',website:'javascript:alert(1)'}));
  assert.throws(()=>contactPayload({name:''}));
});
