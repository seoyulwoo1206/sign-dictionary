// 농인 검수 규칙 시험.  실행: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { collect, tally, summary, safeLink, signPrint, orderPrint } from '../js/signcheck/rules.js';

const now = { words: { '물': 'p1', '밥': 'p2' }, sentences: { '나는 학교에 가요': 's1' } };
const file = (by, answers, extra = {}) => ({ by, savedAt: '2026-12-24T00:00:00Z', words: Object.entries(answers).map(([key, a]) => ({ key, print: now.words[key], ...a })), ...extra });
const ok = { verdict: 'ok' };

test('한 명만 맞다고 하면 검수됨이 아니다', () => {
  assert.equal(collect([file('a', { '물': ok })], now).words['물'].status, 'waiting');
});

test('두 명이 맞다고 하면 검수됨', () => {
  assert.equal(collect([file('a', { '물': ok }), file('b', { '물': ok })], now).words['물'].status, 'checked');
});

test('같은 사람이 두 번 보내도 한 명이고, 마지막 답만 센다', () => {
  const again = file('a', { '물': { verdict: 'wrong', parts: ['handshape'] } }, { savedAt: '2026-12-25T00:00:00Z' });
  const r = collect([again, file('a', { '물': ok })], now).words['물'];
  assert.equal(r.status, 'waiting');
  assert.deepEqual(r.opinions, [{ verdict: 'wrong', parts: ['handshape'] }]);
});

test('의견이 다르면 검수됨으로 바꾸지 않고 모두 남긴다', () => {
  const r = collect([file('a', { '물': ok }), file('b', { '물': ok }), file('c', { '물': { verdict: 'region', parts: ['movement'] } })], now).words['물'];
  assert.equal(r.status, 'split');
  assert.equal(r.opinions.length, 3);
  assert.equal(summary(r.opinions), '맞아요 2명 · 지역마다 달라요 1명 (움직임)');
});

test('두 명이 틀리다고 해도 검수됨이 아니다', () => {
  assert.equal(tally([{ by: 'a', verdict: 'wrong' }, { by: 'b', verdict: 'wrong' }]), 'waiting');
});

test('동작이 바뀌면 예전 동작을 보고 한 답은 세지 않는다', () => {
  const r = collect([file('a', { '물': ok }), file('b', { '물': ok })], { ...now, words: { ...now.words, '물': '새 동작' } });
  assert.equal(r.words['물'], undefined);
  assert.deepEqual(r.outdated, ['물', '물']);
});

test('이름과 영상 링크는 공개해도 된다고 한 것만 담고, 구별용 값은 담지 않는다', () => {
  const a = { '물': { verdict: 'ok', link: 'https://example.com/v' } };
  const hidden = JSON.stringify(collect([file('비밀id', a, { name: '홍길동' })], now));
  assert.ok(!/홍길동|example\.com|비밀id/.test(hidden));
  const shown = collect([file('비밀id', a, { name: '홍길동', namePublic: true, linkPublic: true })], now).words['물'].opinions[0];
  assert.deepEqual(shown, { verdict: 'ok', parts: [], name: '홍길동', link: 'https://example.com/v' });
});

test('이상한 값은 버린다', () => {
  const r = collect([file('a', { '물': { verdict: 'hack' }, '밥': { verdict: 'wrong', parts: ['x', 'face'], link: 'javascript:alert(1)' } }, { linkPublic: true })], now);
  assert.equal(r.words['물'], undefined);
  assert.deepEqual(r.words['밥'].opinions, [{ verdict: 'wrong', parts: ['face'] }]);
  assert.equal(safeLink('javascript:alert(1)'), '');
});

test('문장 순서도 같은 규칙으로 확인한다', () => {
  const f = (by) => ({ by, sentences: [{ key: '나는 학교에 가요', verdict: 'ok', print: 's1' }] });
  assert.equal(collect([f('a')], now).sentences['나는 학교에 가요'].status, 'waiting');
  assert.equal(collect([f('a'), f('b')], now).sentences['나는 학교에 가요'].status, 'checked');
});

test('동작이나 순서가 달라지면 값도 달라진다', async () => {
  assert.notEqual(await signPrint({ fps: 30, frames: [1] }), await signPrint({ fps: 30, frames: [2] }));
  assert.notEqual(await orderPrint(['나', '학교']), await orderPrint(['학교', '나']));
});
