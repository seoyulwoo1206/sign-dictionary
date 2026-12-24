// 틀리기 쉬운 문장 시험: 확실하지 않으면 정하지 말고 묻는지, 못 보여 주는 말을 숨기지 않는지.
// 실행: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIndex, gloss } from '../js/sentence/glosser.js';
import { runTests } from './tokenizer.test.js';

const words = JSON.parse(readFileSync(new URL('../data/words.json', import.meta.url), 'utf8'));
const index = buildIndex(words);
const run = (s) => gloss(s, index);

// ?배 = 뜻을 묻는다 · -안 = 부정(보여 줄 수 없음) · =3시 = 숫자(보여 줄 수 없음) · x건너요 = 사전에 없음 · #철수 = 지문자
const MARK = { ask: '?', negation: '-', number: '=', none: 'x', fingerspell: '#' };
const label = (t) => (t.entry ? t.entry.word : (MARK[t.type] ?? '알 수 없음:') + (t.type === 'fingerspell' || t.type === 'ask' ? t.text : t.surface));

// 고치기 전에는 모두 틀리던 문장. careful = 수어통역 안내가 나와야 함
export const HARD = [
  ['배를 타요', ['?배', '타다']],
  ['배가 아파요', ['?배', '아프다'], 'careful'],
  ['배를 먹어요', ['?배', '먹다']],
  ['배가 고파요', ['배고프다']],
  ['눈이 와요', ['?눈', '오다']],
  ['눈을 감아요', ['?눈', 'x감아요']],
  ['차를 마셔요', ['?차', '마시다']],
  ['차가 와요', ['?차', '오다']],
  ['말을 타요', ['?말', '타다']],
  ['밤을 먹어요', ['?밤', '먹다']],
  ['다리를 건너요', ['?다리', 'x건너요']],
  ['사과했어요', ['x사과했어요']],
  ['사과를 먹어요', ['?사과', '먹다']],
  ['안 가요', ['-안', '가다']],
  ['학교에 안 갔어요', ['학교', '-안', '가다']],
  ['못 먹어요', ['-못', '먹다']],
  ['먹지 않았어', ['먹다', '-않았어']],
  ['좋지 않아요', ['좋다', '-않아요']],
  ['먹지 못했어요', ['먹다', '-못했어요']],
  ['가지 마세요', ['가다', '-마세요']],
  ['공부하지 말아요', ['공부하다', '-말아요']],
  ['안 돼요', ['-안 돼요']],
  ['먹으면 안 돼요', ['먹다', '-안 돼요']],
  ['3시에 만나요', ['=3시에', '만나다']],
  ['세 시에 만나요', ['=세 시에', '만나다']],
  ['12월 25일에 만나요', ['=12월', '=25일에', '만나다']],
  ['친구 2명이 왔어요', ['친구', '=2명이', '오다']],
  ['병원에 가요', ['병원', '가다'], 'careful'],
  ['약을 먹었어요', ['약', '먹다'], 'careful'],
  ['알레르기가 있어요', ['#알레르기', '있다'], 'careful'],
  ['경찰에 신고해 주세요', ['경찰', 'x신고해', '주다'], 'careful'],
  ['열이 나요', ['?열', 'x나요'], 'careful'],
];

for (const [s, want, careful] of HARD) {
  test(`“${s}”`, () => {
    const g = run(s);
    assert.deepEqual(g.tokens.map(label), want);
    assert.equal(g.isNegative, want.some((w) => w[0] === '-'));
    assert.equal(g.needsInterpreter, !!careful);
  });
}

test('뜻을 물을 때 사전에 있는 뜻과 없는 뜻을 모두 보여 준다', () => {
  const senses = (s) => run(s).tokens[0].senses.map((x) => [x.label, x.entry?.word ?? null]);
  assert.deepEqual(senses('배를 타요'), [['몸의 배', '배'], ['물에 뜨는 배', null], ['먹는 배 (과일)', null]]);
  assert.deepEqual(senses('차를 마셔요'), [['타는 차 (자동차)', '자동차'], ['마시는 차', null]]);
  assert.equal(run('사과했어요').tokens[0].missing, '잘못을 비는 사과');
});

test('뜻이 분명한 말은 묻지 않는다', () => {
  for (const s of ['자동차를 타요', '배고파요', '말해요', '말을 했어요', '안녕하세요', '안경을 샀어요', '약속했어요', '공부해요', '숙제를 해요']) {
    assert.ok(run(s).tokens.every((t) => t.type !== 'ask'), s);
  }
});

test('이름이 아닌 말을 엉뚱한 단어로 쪼개거나 조각내지 않는다', () => {
  assert.deepEqual(run('강아지가 와요').tokens.map(label), ['#강아지', '오다']);
  assert.deepEqual(run('119 불러 주세요').tokens.map(label), ['=119', 'x불러', '주다']);
  assert.deepEqual(run('일월 일일').tokens.map(label), ['=일월', '=일일']);
  assert.deepEqual(run('철수는 학교에 가요').tokens.map(label), ['#철수', '학교', '가다']);
});

test('부정이 아닌 말을 부정으로 보지 않는다', () => {
  for (const s of ['안녕하세요', '안경을 샀어요', '안내해 주세요', '못생겼어요', '아버지 말을 들어요', '가지고 와요', '어디까지 갔어요', '괜찮아요', '언제 왔는지 몰라요']) assert.equal(run(s).isNegative, false, s);
});

test('붙여 쓴 부정도 알아본다', () => {
  for (const s of ['안가요', '못가요', '안먹었어요', '안돼요', '안됩니다', '먹지않아요', '가지마세요', '못해요', '하지 마', '먹지 말고 가요', '가면 안 됩니까?']) assert.equal(run(s).isNegative, true, s);
});

test('숫자·시각·날짜 종류를 알려 준다', () => {
  const kinds = (s) => run(s).tokens.filter((t) => t.type === 'number').map((t) => t.kind);
  assert.deepEqual(kinds('오후 3시 30분에 가요'), ['시각', '시각']);
  assert.deepEqual(kinds('십이월 이십오일에 만나요'), ['날짜', '날짜']);
  assert.deepEqual(kinds('사과 다섯 개 주세요'), ['숫자']);
  assert.deepEqual(kinds('몇 시에 가요?'), ['시각']);
  assert.deepEqual(kinds('하나 둘 셋'), [], '수어가 있는 수는 그대로');
  assert.deepEqual(kinds('우리 가족은 셋입니다'), []);
});

test('질문의 종류를 나눈다', () => {
  const kind = (s) => run(s).questionType;
  assert.equal(kind('밥 먹었어요?'), 'yesno');
  assert.equal(kind('이름이 뭐예요?'), 'wh');
  assert.equal(kind('어디에 가요?'), 'wh');
  assert.equal(kind('밥을 먹어요'), null);
});

test('중요한 말이 없으면 수어통역 안내를 띄우지 않는다', () => {
  for (const s of ['약속했어요', '학교에 가요', '친구를 만나요', '물을 마셔요']) assert.equal(run(s).needsInterpreter, false, s);
});

test('레슨 문장에는 묻거나 빠지는 말이 없다', () => {
  const c = JSON.parse(readFileSync(new URL('../data/curriculum.json', import.meta.url), 'utf8'));
  for (const s of c.units.flatMap((u) => u.lessons).flatMap((l) => l.sentences || [])) assert.ok(run(s).tokens.every((t) => t.entry), s);
});

test('원래 있던 문장 분석 시험도 모두 통과한다', () => {
  assert.deepEqual(runTests(words).filter((r) => !r.pass).map((r) => `${r.name}: ${r.actual}`), []);
});
