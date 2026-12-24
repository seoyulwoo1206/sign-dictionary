// 레슨·복습 문제가 정직한지 확인하는 시험.  실행: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickOptions, checkTyped, sameSign, sentenceQuiz } from '../js/learn/quiz-rules.js';

const read = (p) => JSON.parse(readFileSync(new URL('../data/' + p, import.meta.url), 'utf8'));
const list = read('words.json');
const by = (w) => list.find((x) => x.word === w);
const lessons = read('curriculum.json').units.flatMap((u) => u.lessons);
const groups = Object.values(Object.groupBy(list.filter((w) => w.ref?.no), (w) => w.ref.no)).filter((g) => g.length > 1);

function assertHonest(options, entry) {
  assert.equal(options.length, 4);
  assert.equal(options.filter((o) => o === entry).length, 1);
  options.forEach((a, i) => options.slice(i + 1).forEach((b) => assert.ok(!sameSign(a, b), `${entry.word}: ${a.word} = ${b.word}`)));
}

test('같은 번호를 쓰는 묶음이 실제로 있다 (시험이 비어 있지 않은지)', () => {
  assert.ok(groups.length >= 30);
  for (const [a, b] of [['먹다', '밥'], ['무엇', '어느'], ['무엇', '어떤'], ['반갑다', '재미있다']]) assert.ok(sameSign(by(a), by(b)));
  assert.ok(!sameSign(by('먹다'), by('마시다')));
});

test('사전 번호가 없는 단어끼리는 같은 수어로 보지 않는다', () => {
  const none = list.filter((w) => !w.ref);
  assert.ok(none.length > 1);
  assert.ok(!sameSign(none[0], none[1]));
});

test('레슨: 보기에 같은 수어가 함께 나오지 않는다', () => {
  lessons.forEach((l, k) => {
    const pool = lessons.slice(0, k + 1).flatMap((x) => x.words || []).map(by);
    for (const w of l.words || []) for (let i = 0; i < 100; i++) assertHonest(pickOptions(by(w), list, 4, pool), by(w));
  });
});

test('복습: 같은 수어 묶음만 배웠어도 보기에 함께 나오지 않는다', () => {
  const pool = groups.flat();
  for (const entry of pool) for (let i = 0; i < 20; i++) assertHonest(pickOptions(entry, list, 4, pool), entry);
});

test('직접 쓰기: 같은 수어를 쓰는 단어는 모두 정답이다', () => {
  for (const g of groups) for (const a of g) for (const b of g) assert.ok(checkTyped(b.word, a, list).correct, `${a.word} ← ${b.word}`);
  assert.match(checkTyped('밥', by('먹다'), list).detail, /같은 수어/);
  assert.ok(checkTyped(' 먹 다 ', by('먹다'), list).correct);
});

test('직접 쓰기: 다른 수어는 여전히 오답이다', () => {
  assert.equal(checkTyped('마시다', by('먹다'), list).correct, false);
  assert.equal(checkTyped('', by('먹다'), list).correct, false);
});

test('문장: 확인받기 전에는 채점하는 문제가 없고, 확인받으면 다시 생긴다', () => {
  assert.deepEqual(sentenceQuiz('나는 학교에 가요', [], ['물', '밥'], false), []);
  assert.deepEqual(sentenceQuiz('나는 학교에 가요', [], ['물', '밥'], true).map((q) => q.type), ['orderSign', 'orderKo']);
});
