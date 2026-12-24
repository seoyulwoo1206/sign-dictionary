// 확실하지 않거나 보여 줄 수 없는 말 알아보기 — 순수 로직 (DOM 사용 안 함)
// 원칙: 확실하지 않으면 정하지 않고 사용자에게 묻는다. 보여 줄 수 없는 말은 숨기지 않는다.
import { normalize } from './tokenizer.js';
import { splitSyllable } from './fingerspell.js';

// ---------- 뜻이 여럿인 단어 ----------
// 낱말 → [화면에 보일 뜻, 사전 표제어(없으면 null)]
const SENSES = {
  '배': [['몸의 배', '배'], ['물에 뜨는 배', null], ['먹는 배 (과일)', null]],
  '눈': [['얼굴의 눈', '눈'], ['하늘에서 내리는 눈', null]],
  '말': [['사람이 하는 말', '말'], ['동물 말', null]],
  '밤': [['어두운 밤', '밤'], ['먹는 밤', null]],
  '다리': [['몸의 다리', '다리'], ['건너는 다리', null]],
  '차': [['타는 차 (자동차)', '자동차'], ['마시는 차', null]],
  '사과': [['먹는 사과 (과일)', '사과'], ['잘못을 비는 사과', null]],
  '열': [['숫자 10', '열'], ['몸에서 나는 열', null]],
  '해': [['하늘의 해', '해'], ['‘하다’의 해', '하다']],
};
// 활용해도 뜻이 여럿인 동사 (표제어로 찾는다)
const VERB_SENSES = {
  '쓰다': [['글씨를 쓰다', '쓰다'], ['사용하다', '사용하다'], ['안경·모자를 쓰다', null], ['맛이 쓰다', null]],
};
// '하다'가 붙으면 한 가지 뜻으로 정해지는 말: 사과했어요 = 잘못을 빌었어요 (과일이 아님)
export const HADA_SENSE = { '사과': '잘못을 비는 사과' };

// 찾은 결과가 뜻이 여럿인 말이면 고를 뜻 목록, 아니면 null
export function sensesOf(hit, index) {
  const list = (hit.type !== 'rule' && SENSES[hit.text]) || VERB_SENSES[hit.entry.word];
  return list ? list.map(([label, word]) => ({ label, entry: (word && index.exact.get(word)) || null })) : null;
}

// ---------- 부정 ----------
const DOE = /^(돼|되|된|될|됩|됐)/;
// '-지' 뒤에 오는 부정: 않다 · 못하다 · 말다
const AFTER_JI = /^(않|못하|못했|못해|못한|못할|못합|마$|마요|마라|마세|마시|마십|말$|말아|말고|말자|말라|말았|말지|안$)/;
const GLUED_JI = /^(.+지)((?:않|못하|못했|못해|못합|마세|마시|마십|마요|마라|말아|말고|말자).*|마)$/;
// '안'·'못'으로 시작하지만 부정이 아닌 말
const NOT_NEG = /^(안(녕|내|경|전|심|정|개|과|주|방|팎|다|고|아|으|긴|겨|기|색|건|락|마|부|면|쪽)|못(생|된|나|난))/;

// 여기서 시작하는 부정 표현 → { size: 어절 수, text } 또는 { split: [앞, 뒤] }(붙여 쓴 것) 또는 null
//  verbBefore: 앞 어절이 '먹지'처럼 '-지'로 끝나는 용언인지 / resolves: 사전에 있는 용언인지 알아보는 함수
export function negationAt(words, i, { verbBefore, resolves, known }) {
  const w = words[i];
  const next = words[i + 1];
  if ((w === '안' || w === '못') && next) return w === '안' && DOE.test(next) ? { size: 2 } : { size: 1 };
  if (verbBefore && AFTER_JI.test(w)) return { size: 1 };
  const m = GLUED_JI.exec(w);
  if (m && !known(m[1])) return { split: [m[1], m[2]] };
  if (known(w) || NOT_NEG.test(w)) return null;
  if (w[0] === '안' && DOE.test(w.slice(1))) return { size: 1 };
  if ((w[0] === '안' || w[0] === '못') && w.length > 2 && resolves(w.slice(1))) return { split: [w[0], w.slice(1)] };
  return null;
}
export const endsWithJi = (w) => /지(는|도|를)?$/.test(w);

// ---------- 숫자 · 시각 · 날짜 ----------
const TIME = ['시간', '시', '분', '초'];
const DATE = ['개월', '주일', '월', '일', '년', '달'];
const COUNT = ['번째', '학년', '마리', '그릇', '켤레', '명', '개', '살', '번', '권', '잔', '병', '층', '원'];
const UNITS = [...TIME, ...DATE, ...COUNT];
const kindOf = (unit) => (TIME.includes(unit) ? '시각' : DATE.includes(unit) ? '날짜' : '숫자');
const NATIVE = /^(열|스물|스무|서른|마흔|쉰|예순|일흔|여든|아흔)?(하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱|여덟|아홉)?$/;
const SINO = /^[일이삼사오육칠팔구십백천만영]+$/;
const NOT_NATIVE_UNIT = new Set(['월', '일', '년', '원']); // '한 일'(한 것)처럼 다른 뜻

const isNative = (n) => n !== '' && NATIVE.test(n);

// 여기서 시작하는 숫자 표현 → { size, kind } 또는 null. strip: 조사 떼는 함수
export function numberAt(words, i, strip, known) {
  const w = words[i];
  const stem = strip(w);
  let hit = null;
  if (/\d/.test(w)) {
    if (known(stem)) return null; // '1', '2', '3' 은 수어가 있다
    const unit = UNITS.find((u) => new RegExp(`\\d${u}`).test(w));
    hit = { size: 1, kind: unit ? kindOf(unit) : '숫자' };
    if (!unit && words[i + 1] && UNITS.includes(strip(words[i + 1]))) hit = { size: 2, kind: kindOf(strip(words[i + 1])) };
  } else {
    // 띄어 쓴 것: 세 시, 몇 명, 이십오 일
    const unit = words[i + 1] && strip(words[i + 1]);
    if (UNITS.includes(unit) && (w === '몇' || (isNative(w) && !NOT_NATIVE_UNIT.has(unit)) || (w.length > 1 && SINO.test(w)))) {
      hit = { size: 2, kind: kindOf(unit) };
    } else if (!known(w) && !known(stem) && w !== '한번') {
      // 붙여 쓴 것: 세시, 십이월, 천원
      const u = UNITS.find((x) => stem.endsWith(x) && stem.length > x.length);
      const n = u && stem.slice(0, -u.length);
      if (u && (n === '몇' || (isNative(n) && !NOT_NATIVE_UNIT.has(u)) || (n.length > 1 && SINO.test(n))
        || (u === '일' && /월$/.test(words[i - 1] || '') && SINO.test(n)) || (u === '월' && /^[일이삼사오유칠팔구시]$/.test(n)) || (u === '원' && /^[백천만]$/.test(n)))) hit = { size: 1, kind: kindOf(u) };
    }
  }
  if (hit?.kind === '시각' && words[i + hit.size] && strip(words[i + hit.size]) === '반') hit.size++; // 세 시 반
  return hit;
}

// ---------- 사전에 없는 말 ----------
const OPEN_VOWELS = new Set([0, 1, 4, 5, 6, 9, 10, 14]); // ㅏㅐㅓㅔㅕㅘㅙㅝ ('-아/-어' 꼴)
// 활용한 말의 조각인지 (건너요, 신고해, 불었다). 이름이 아니므로 지문자로 풀지 않는다.
export function looksInflected(surface, particle, next = '') {
  if (/^(입니|이에요|예요|인가요|이었|였|이네요|이죠|이지요|이다)/.test(particle)) return false; // 철수입니다
  if (/(니다|니까|세요|시오|네요|지요|죠|나요)$/.test(surface)) return true;
  if (!particle && surface.length > 1 && /^(주|보)/.test(next)) { // 불러 주세요, 앉아 보세요
    const s = splitSyllable(surface[surface.length - 1]);
    if (s && s.jong === 0 && OPEN_VOWELS.has(s.jung)) return true;
  }
  if (particle === '요' || (!particle && surface.endsWith('요'))) {
    const s = splitSyllable(surface[surface.length - 2] || '');
    return !!s && ((s.jong === 0 && OPEN_VOWELS.has(s.jung)) || s.jong === 8);
  }
  const m = /(.)(어|다|고|지만|는데|니|던)$/.exec(surface);
  if (m && splitSyllable(m[1])?.jong === 20) return true;
  return !particle && surface.length > 2 && /(해|해서|하고|하는|하면|하게|하지)$/.test(surface);
}

// ---------- 병원·신고처럼 중요한 말 ----------
const CARE = /^(병원|신고|알레르기|알러지|응급|구급|수술|치료|주사|처방|진료|입원|퇴원|증상|통증|약국|약사|의사|간호사|임신|복용|부작용|백신|혈압|당뇨|발작|골절|출혈|화재|대피|지진|경찰|소방|119|112|아프|아픈|아플|아파|아팠|다쳤|다쳐|다치|쓰러졌|쓰러져)/;
const CARE_NOUNS = new Set(['약', '사고', '감기약', '두통약', '알약', '진통제', '소화제', '항생제']);
const CARE_PHRASE = /(^|\s)(열|피)(이|가|은|는|도)?\s?(나|난|날|납|났)/;
export function needsInterpreter(sentence, strip) {
  const n = normalize(sentence);
  return CARE_PHRASE.test(n) || n.split(' ').some((w) => CARE.test(w) || CARE_NOUNS.has(strip(w)));
}
