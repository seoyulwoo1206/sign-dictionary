// 동작을 얼마나 믿을 수 있는지 보여 주는 조각 (레슨·복습·단어 화면)
import { h } from './ui.js';
import { loadReview, loadResults, signKind } from './data.js';
import { summary } from './signcheck/rules.js';

export async function loadEvidence() {
  const [review, results] = await Promise.all([loadReview(), loadResults()]);
  return { review, results };
}

// '확인 필요' 이유: 추정 동작이거나 data/review.json 에 이유가 있는 단어
export function checkReasons(entry, review) {
  return [
    signKind(entry) === 'guess' ? '국립국어원 한국수어사전에 이 단어 항목이 없어서 추정해 만든 동작이에요.' : '',
    review.get(entry.word) || '',
  ].filter(Boolean);
}

export function splitNote(entry, results) {
  const r = results.words[entry.word];
  return r?.status === 'split' ? h('p.notice.small', h('b', '의견이 달라요'), ' — ', summary(r.opinions)) : null;
}

// 배지만 (문제를 푸는 동안: 이유나 링크는 답을 알려 줄 수 있어서 뺀다)
export function evidenceBadges(entry, { review }) {
  return h('span.evidence-badges',
    entry.verified ? h('span.badge.ok', '✓ 검수됨') : h('span.badge.warn', '검수 전'),
    checkReasons(entry, review).length ? h('span.badge.warn', '확인 필요') : null);
}

// 배지 + 이유 + 사전 영상 링크
export function evidenceBox(entry, ev) {
  const reasons = checkReasons(entry, ev.review);
  return h('div.evidence',
    evidenceBadges(entry, ev),
    entry.verified ? null : h('p.small.muted', '아직 농인에게 확인받지 않은 동작이라 실제 수어와 다를 수 있어요.'),
    reasons.map((r) => h('p.notice.small', h('b', '확인 필요'), ' — ', r)),
    splitNote(entry, ev.results),
    entry.ref?.url
      ? h('p.small', h('a', { href: entry.ref.url, target: '_blank', rel: 'noopener' }, '▶ 사전에서 실제 영상 보기 ↗'))
      : h('p.small.muted', '사전에 항목이 없어서 비교할 영상 링크가 없어요.'));
}
