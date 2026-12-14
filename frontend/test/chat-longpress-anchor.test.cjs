// T-516①：聊天气泡长按开菜单后，松手那一下点击不能被通用「再点锚点＝关」关掉；独立的下一次点击不能被吞。
// 源码级断言（真实浏览器时序见交回证据）。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const chat = fs.readFileSync(path.join(__dirname, '../pages/chat.js'), 'utf8');

test('long press marks the gesture with its pointer and message, and no longer arms the 700ms eat', () => {
  const m = /t:setTimeout\(function\(\)\{(.*?)\},480\)/.exec(chat);
  assert.ok(m, 'long press timer exists');
  assert.match(m[1], /CH\.lpd=\{id:pid,mid:mid,up:0\}/);
  assert.doesNotMatch(m[1], /CH\.eat=/);
});

test('message menu opened by this press does not use the bubble as a toggle anchor', () => {
  assert.match(chat, /M\._anchor=d&&d\.k==="msg"&&CH\.lpd&&CH\.lpd\.mid===d\.mid&&!CH\.lpd\.up\?null:anchor/);
});

test('release click is swallowed once; any new pointerdown clears it', () => {
  assert.match(chat, /addEventListener\("pointerup",function\(e\)\{if\(CH\.lpd&&CH\.lpd\.id===e\.pointerId\)CH\.lpd\.up=Date\.now\(\)\},true\)/);
  assert.match(chat, /addEventListener\("pointerdown",function\(\)\{CH\.lpd=null\},true\)/);
  assert.match(chat, /if\(CH\.lpd&&CH\.lpd\.up\)\{var lu=Date\.now\(\)-CH\.lpd\.up;CH\.lpd=null;if\(lu<1000&&tg\.closest\("#chat"\)\)return 1\}/);
});

test('global popup toggle and its time window are untouched', () => {
  const tpl = fs.readFileSync(path.join(__dirname, '../nweb.tpl.html'), 'utf8');
  assert.match(tpl, /var same=open\(\)\.filter\(function\(p\)\{return p\.anchor&&p\.anchor\.contains\(e\.target\)\}\)\[0\]/);
  assert.match(chat, /Date\.now\(\)-CH\.eat<700/);
});
