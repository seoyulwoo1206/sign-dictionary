// 문제 만들기 규칙 (화면 없이 시험할 수 있는 순수 로직)
import { shuffle } from '../ui.js';

// 사전에서 같은 항목(같은 번호)을 쓰는 단어인지. 예: 먹다 = 밥
export function sameSign(a, b) {
  return a === b || (!!a.ref?.no && a.ref.no === b.ref?.no);
}

// 보기 고르기: 같은 카테고리 단어를 우선해서 오답 섞기.
// 같은 수어를 쓰는 단어는 한 문제의 보기에 함께 넣지 않는다 (정답이 둘이 되지 않게)
export function pickOptions(entry, list, n = 4, pool = null) {
  const ok = (w) => w.word !== entry.word && !!w.sign === !!entry.sign;
  const others = list.filter(ok);
  const preferred = shuffle((pool || others).filter(ok));
  const sameCat = shuffle(others.filter((w) => w.category === entry.category));
  const picked = [entry];
  for (const w of [...preferred, ...sameCat, ...shuffle(others)]) {
    if (picked.length >= n) break;
    if (!picked.some((p) => sameSign(p, w))) picked.push(w);
  }
  return shuffle(picked);
}

const squash = (s) => s.replace(/\s/g, '');

// 직접 쓴 답 채점 → { correct, detail }. 같은 수어를 쓰는 단어는 모두 정답이다.
export function checkTyped(text, entry, list) {
  const v = squash(text);
  const hit = [entry, ...list.filter((w) => w !== entry && sameSign(w, entry))]
    .find((w) => [w.word, ...(w.forms || []), ...(w.synonyms || [])].some((s) => squash(s) === v));
  if (!hit) return { correct: false, detail: '' };
  if (hit !== entry) return { correct: true, detail: `사전에서 같은 수어를 쓰는 단어예요: ${entry.word}, ${hit.word}` };
  return { correct: true, detail: v !== squash(entry.word) ? `기본형: ${entry.word}` : '' };
}

// 문장 문제: 농인에게 순서를 확인받은 문장만 채점한다. 아니면 '단어 이어 보기'로 보기만 한다.
export function sentenceQuiz(sentence, tokens, distractors, orderChecked) {
  if (!orderChecked) return [];
  return [
    { type: 'orderSign', sentence, tokens, distractors: distractors.slice(0, 1) },
    { type: 'orderKo', sentence, tokens, distractors },
  ];
}
