// 농인 검수: 고를 수 있는 답과 '검수됨' 규칙 (화면·도구·시험이 함께 쓰는 순수 로직)

export const VERDICTS = { ok: '맞아요', partly: '조금 달라요', wrong: '틀려요', region: '지역마다 달라요' };
export const WORD_PARTS = { handshape: '손 모양', location: '위치', direction: '방향', movement: '움직임', face: '표정' };
export const SENTENCE_PARTS = { order: '단어 순서', missing: '빠진 단어', extra: '필요 없는 단어', word: '단어 선택', face: '표정' };
export const NEED = 2; // '검수됨'이 되려면 '맞아요'가 몇 명 필요한지

// 어떤 동작을 보고 답했는지 나타내는 값. 동작이나 순서를 고치면 값이 달라져서 예전 답은 세지 않는다.
export async function fingerprint(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// 수어하는 부분만 비교한다 (파일 줄바꿈이나 설명이 바뀌는 것은 상관없음)
export const signPrint = (clip) => fingerprint({ fps: clip.fps, frames: clip.frames });
export const orderPrint = (labels) => fingerprint(labels);

export function safeLink(url) {
  try {
    const u = new URL(String(url).trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch { return ''; }
}

// 의견 목록 → 'none' | 'waiting'(아직 두 명이 안 됨) | 'checked'(검수됨) | 'split'(의견이 다름)
// 한 사람의 의견은 한 번만 센다. 다른 의견이 하나라도 있으면 '검수됨'으로 바꾸지 않고 모두 남긴다.
export function tally(opinions) {
  const byPerson = new Map(opinions.map((o) => [o.by, o]));
  const all = [...byPerson.values()];
  if (!all.length) return 'none';
  const ok = all.filter((o) => o.verdict === 'ok').length;
  if (new Set(all.map((o) => o.verdict)).size > 1) return 'split';
  return ok >= NEED ? 'checked' : 'waiting';
}

// "맞아요 2명 · 틀려요 1명(손 모양)"
export function summary(opinions, parts = WORD_PARTS) {
  return Object.entries(VERDICTS).map(([k, label]) => {
    const mine = opinions.filter((o) => o.verdict === k);
    if (!mine.length) return '';
    const where = [...new Set(mine.flatMap((o) => o.parts || []))].map((p) => parts[p]).filter(Boolean);
    return `${label} ${mine.length}명${where.length ? ` (${where.join(', ')})` : ''}`;
  }).filter(Boolean).join(' · ');
}

// 검수 파일들 → 사이트에 실을 결과.
//  files: 검수 화면에서 저장한 파일들 / current: { words: { 단어: print }, sentences: { 문장: print } } (지금 동작의 값)
//  이름과 영상 링크는 본인이 공개해도 된다고 한 것만 담는다. 예전 동작을 보고 한 답은 빼고 outdated 로 알려 준다.
export function collect(files, current) {
  const latest = new Map(); // 한 사람이 여러 번 보냈으면 마지막 파일만
  for (const f of [...files].sort((a, b) => (a.savedAt || '').localeCompare(b.savedAt || ''))) latest.set(f.by, f);
  const out = { words: {}, sentences: {}, outdated: [] };
  for (const kind of ['words', 'sentences']) {
    const allowed = kind === 'words' ? WORD_PARTS : SENTENCE_PARTS;
    const found = {};
    for (const f of latest.values()) {
      for (const a of f[kind] || []) {
        if (!Object.hasOwn(current[kind], a.key) || !Object.hasOwn(VERDICTS, a.verdict)) continue;
        if (a.print !== current[kind][a.key]) { out.outdated.push(a.key); continue; }
        const link = f.linkPublic ? safeLink(a.link) : '';
        (found[a.key] ||= []).push({
          by: f.by,
          verdict: a.verdict,
          parts: a.verdict === 'ok' ? [] : (a.parts || []).filter((p) => Object.hasOwn(allowed, p)),
          ...(f.namePublic && f.name ? { name: String(f.name).slice(0, 40) } : {}),
          ...(link ? { link } : {}),
        });
      }
    }
    for (const [key, opinions] of Object.entries(found)) {
      out[kind][key] = {
        status: tally(opinions),
        print: current[kind][key],
        opinions: opinions.map(({ by, ...o }) => o), // 누구인지 알 수 있는 값은 싣지 않는다
      };
    }
  }
  return out;
}
