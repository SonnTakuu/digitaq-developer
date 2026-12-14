// T-529 上线前检查（不调用模型）：固定样文——小标题后直接接的列表、编号、2 列 9 行表格（取自 12-14 顾问聊天截图）——
// 经聊天正文入口 immd() 渲染后，只要还有竖线或行首短横线原样露出，就不过。
// 正文渲染程序只有素材库 web/md-view.js 这一份（按 frontend/kit/KIT_PIN_MD 取到 frontend/.kit）；模板里不许再留副本。
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire as __cr } from 'node:module';

const root = new URL('../../frontend/', import.meta.url).pathname;
execFileSync('python3', [root + 'kit_fetch.py']);
const kitMd = readFileSync(root + '.kit/web/md-view.js', 'utf8');
const chatJs = readFileSync(root + 'pages/chat.js', 'utf8');
const tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs')();
const sample = readFileSync(new URL('./fixtures/md-chat-sample.md', import.meta.url), 'utf8');

const imm = chatJs.match(/var IMMD=\{\},IMMDN=0;\nfunction immd\(s\)\{[\s\S]*?return IMMD\[s\]=h\.replace\([^\n]*\}\n/);
assert.ok(imm, 'pages/chat.js 里找不到 immd()');
const ctx = vm.createContext({ imesc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), t: k => k, IC: { copy: '', img: '' } });
vm.runInContext(kitMd + '\n' + imm[0], ctx);
const immd = s => ctx.immd(s);

/* 渲染后还露在文字里的竖线、行首短横线（代码块里的不算） */
function rawSymbols(html) {
  const noCode = html.replace(/<pre[\s\S]*?<\/pre>/g, '');
  return noCode.replace(/<\/?(p|li|ul|ol|div|tr|td|th|h\d|blockquote)[^>]*>|<br>/g, '\n').replace(/<[^>]*>/g, '').split('\n')
    .filter(l => /\|/.test(l) || /^\s*[-*+]\s/.test(l));
}

test('fixed consultant sample renders as bullets, numbers and a 2-column 9-row table with no raw symbols', () => {
  const html = immd(sample);
  assert.ok(html, '样文被当成纯文字了');
  assert.deepEqual(rawSymbols(html), []);
  assert.equal((html.match(/<ul>/g) || []).length, 2);
  assert.equal((html.match(/<ol>/g) || []).length, 1);
  assert.equal((html.match(/<tr>/g) || []).length, 9);
  assert.equal((html.match(/<th>/g) || []).length, 2);
  assert.match(html, /<div class="mdtbl"><table>/);
});

test('the check itself fails on raw symbols (guards the guard)', () => {
  assert.ok(rawSymbols('<p>**x**<br>- a<br>- b</p>').length > 0);
  assert.ok(rawSymbols('<p>| a | b |<br>|---|---|</p>').length > 0);
  assert.equal(rawSymbols('<ul><li>a</li></ul>').length, 0);
});

test('chat body has one renderer: the Developer template keeps no copy of md()/mdb()/mdi()/mdlist()', () => {
  assert.match(readFileSync(root + 'nweb.tpl.html', 'utf8'), /\/\*\{\{KIT:md-view\.js\}\}\*\//);
  for (const name of ['md', 'mdb', 'mdi', 'mdlist', 'mdcells', 'mdtasks']) {
    assert.doesNotMatch(readFileSync(root + 'nweb.tpl.html', 'utf8'), new RegExp('function ' + name + '\\('), name);
    assert.doesNotMatch(chatJs, new RegExp('function ' + name + '\\('), name);
    assert.doesNotMatch(readFileSync(root + 'pages/board-home.js', 'utf8'), new RegExp('function ' + name + '\\('), name);
  }
  assert.ok(tplSource.includes('function mdlistAt('), '源码展开后应带素材库的 md-view');
});

test('plain chat text is still plain (immd returns null)', () => {
  assert.equal(immd('你好，今天怎么样'), null);
});

test('old resend path wrapped the table separator row in backticks: the stored message still renders as a table', () => {
  const html = immd(sample.replace('|---|---|', '`|---|---|`'));
  assert.deepEqual(rawSymbols(html), []);
  assert.equal((html.match(/<tr>/g) || []).length, 9);
  assert.doesNotMatch(html, /<code[^>]*>\|/);
});
