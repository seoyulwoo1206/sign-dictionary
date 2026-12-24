// 농인 검수 화면 (#/signcheck): 우리 동작을 보고 맞는지 눌러서 답한다.
// 답은 이 기기에만 저장되고, 파일로 저장해서 직접 보내 준다. 서버로 보내는 것은 없다.
import { h, clear, toast } from '../ui.js';
import { loadWords, loadCurriculum, loadSign } from '../data.js';
import { createViewerBlock } from '../viewer/widget.js';
import { makeScope } from '../learn/exercises.js';
import { getGlossIndex, sentenceClip, tokenLabel } from '../sentence/clips.js';
import { gloss } from '../sentence/glosser.js';
import { VERDICTS, WORD_PARTS, SENTENCE_PARTS, signPrint, orderPrint, safeLink } from './rules.js';

const KEY = 'signdict.signcheck.v1';
const ICONS = { ok: '⭕', partly: '🔺', wrong: '❌', region: '🗺️' };

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s?.by) return s;
  } catch { /* 처음 */ }
  return { by: crypto.randomUUID(), name: '', namePublic: false, linkPublic: false, words: {}, sentences: {} };
}

export async function render(root, ctx) {
  const [c, { byWord }, index] = await Promise.all([loadCurriculum(), loadWords(), getGlossIndex()]);
  const state = load();
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch { toast('이 브라우저에 답을 저장하지 못했어요. 마치기 전에 창을 닫지 마세요.', { type: 'bad' }); }
  };

  const items = [
    ...c.lessons.flatMap((l) => l.words || []).map((key) => ({ kind: 'words', key, entry: byWord.get(key) })),
    ...c.lessons.flatMap((l) => l.sentences || []).map((key) => ({ kind: 'sentences', key, tokens: gloss(key, index).tokens.filter((t) => t.entry || t.type === 'fingerspell') })),
  ];
  const answerOf = (it) => state[it.kind][it.key];
  let at = Math.max(0, items.findIndex((it) => !answerOf(it)?.verdict));
  let scope = null;

  const list = h('div.check-list');
  const body = h('div');
  root.append(h('div.stack.signcheck',
    h('div.page-head', h('h1', '수어 동작 검수'),
      h('p', '동작을 보고 맞는지 눌러 주세요. 다 하지 않아도 돼요.')),
    list, body, finishCard()));
  show(at);

  function drawList() {
    const group = (kind, title) => {
      const mine = items.map((it, i) => [it, i]).filter(([it]) => it.kind === kind);
      const done = mine.filter(([it]) => answerOf(it)?.verdict).length;
      return h('details', { open: items[at].kind === kind },
        h('summary', `${title} ${done} / ${mine.length}`),
        h('div.chips', mine.map(([it, i]) => h('button.chip', {
          type: 'button', class: i === at ? 'on' : '', 'aria-current': i === at ? 'true' : undefined, onclick: () => show(i),
          'aria-label': `${it.key}${answerOf(it)?.verdict ? ', ' + VERDICTS[answerOf(it).verdict] : ', 아직 답 안 함'}`,
        }, answerOf(it)?.verdict ? ICONS[answerOf(it).verdict] + ' ' : '', it.key))));
    };
    clear(list).append(h('section.card', group('words', '단어'), group('sentences', '문장 순서')));
  }

  async function show(i) {
    at = i;
    scope?.dispose();
    scope = makeScope(ctx);
    const mine = scope;
    const it = items[i];
    drawList();
    const vb = createViewerBlock(scope, { keyboard: true });
    const isWord = it.kind === 'words';
    const labels = isWord ? null : it.tokens.map(tokenLabel);
    const answers = h('div');
    clear(body).append(h('section.card.check-item',
      h('div.titled-layout',
        h('div.tl-title',
          h('span.step-tag', isWord ? '단어' : '문장 순서'),
          h('h2.big-word', isWord ? it.key : `“${it.key}”`),
          isWord ? h('p.tl-meaning', it.entry.meaning) : h('div.gloss-cards', labels.map((l, k) => h('div.gloss-card', h('small', String(k + 1)), h('b', l))))),
        h('div.tl-viewer', vb.el),
        h('div.tl-body.stack',
          isWord ? h('div',
            h('p.small', h('b', '사전 설명 '), it.entry.ref?.description || '사전에 항목이 없어요.'),
            it.entry.ref?.url ? h('p', h('a.btn.small', { href: it.entry.ref.url, target: '_blank', rel: 'noopener' }, '▶ 사전 영상 보기 (새 창)')) : null,
            h('p.muted.tiny', '출처: 국립국어원 한국수어사전 (CC BY-NC-ND 2.0 KR)'))
            : h('p.small', '이 순서로 수어를 해도 자연스러운가요?'),
          answers)),
      h('div.row',
        h('button.btn', { type: 'button', disabled: i === 0, onclick: () => show(i - 1) }, '‹ 이전'),
        h('span.spacer'),
        i < items.length - 1 ? h('button.btn.primary', { type: 'button', onclick: () => show(i + 1) }, '다음 ›') : h('b', '마지막이에요. 아래에서 파일로 저장해 주세요.'))));

    try {
      // 답은 지금 보고 있는 동작에 대한 것이라, 동작의 값(print)을 함께 적어 둔다
      const clip = isWord ? await loadSign(it.entry.sign) : await sentenceClip(it.tokens);
      if (scope !== mine || !ctx.isCurrent()) return;
      vb.viewer.setClip({ fps: clip.fps, frames: clip.frames });
      const print = isWord ? await signPrint(clip) : await orderPrint(labels);
      if (scope === mine) drawAnswers(answers, it, print);
    } catch (e) {
      console.error(e);
      if (scope === mine) answers.replaceChildren(h('p.notice', '동작을 불러오지 못했어요. 다음으로 넘어가 주세요.'));
    }
  }

  function drawAnswers(box, it, print) {
    const parts = it.kind === 'words' ? WORD_PARTS : SENTENCE_PARTS;
    const old = answerOf(it);
    const changed = !!old?.verdict && old.print !== print;
    const a = changed ? {} : (old || {});
    const set = (patch) => {
      state[it.kind][it.key] = { parts: [], link: '', ...a, ...patch, print };
      save();
      drawAnswers(box, it, print);
      drawList();
    };
    const link = h('input.input', { type: 'url', placeholder: 'https://', value: a.link || '', 'aria-label': '내 수어 영상 링크' });
    link.addEventListener('change', () => {
      const v = link.value.trim();
      if (v && !safeLink(v)) { toast('https:// 로 시작하는 주소를 붙여 넣어 주세요.', { type: 'bad' }); return; }
      set({ link: v });
    });
    box.replaceChildren(...[
      changed ? h('p.notice.small', '전에 답한 뒤로 동작이 바뀌었어요. 다시 봐 주세요.') : null,
      h('div.check-verdicts', { role: 'group', 'aria-label': '이 동작이 맞나요?' },
        Object.entries(VERDICTS).map(([k, label]) => h('button.choice', {
          type: 'button', class: a.verdict === k ? 'selected' : '', 'aria-pressed': String(a.verdict === k),
          onclick: () => set({ verdict: k, parts: k === 'ok' ? [] : a.parts || [] }),
        }, h('span', { 'aria-hidden': 'true' }, ICONS[k]), label))),
      a.verdict && a.verdict !== 'ok' ? h('div', h('p', h('b', a.verdict === 'region' ? '어디가 다른가요?' : '어디가 틀렸나요?'), ' 여러 개 눌러도 돼요.'),
        h('div.chips', { role: 'group' }, Object.entries(parts).map(([k, label]) => {
          const on = (a.parts || []).includes(k);
          return h('button.chip', {
            type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on),
            onclick: () => set({ parts: on ? a.parts.filter((p) => p !== k) : [...(a.parts || []), k] }),
          }, label);
        }))) : null,
      a.verdict ? h('label.field', h('span', '내 수어 영상 링크 (안 넣어도 돼요)'), link) : null,
    ].filter(Boolean));
  }

  function finishCard() {
    const name = h('input.input', { type: 'text', maxlength: '40', value: state.name, placeholder: '안 적어도 돼요', autocomplete: 'off' });
    name.addEventListener('input', () => { state.name = name.value.trim(); save(); });
    const check = (key, label) => {
      const box = h('input', { type: 'checkbox', checked: state[key] });
      box.addEventListener('change', () => { state[key] = box.checked; save(); });
      return h('label.check', box, label);
    };
    return h('section.card',
      h('h2', '마치기'),
      h('p.small', '답은 이 기기에만 저장돼 있어요. 파일로 저장해서, 부탁한 사람에게 보내 주세요.'),
      h('label.field', h('span', '이름 (안 적어도 돼요)'), name),
      check('namePublic', '내 이름을 사이트에 공개해도 돼요'),
      check('linkPublic', '내 영상 링크를 사이트에 공개해도 돼요'),
      h('p.small.muted', '누르지 않으면 이름과 영상 링크는 사이트에 나오지 않아요. 고른 답(예: 맞아요 2명)은 이름 없이 사이트에 나올 수 있어요.'),
      h('button.btn.primary', { type: 'button', onclick: download }, '답을 파일로 저장'));
  }

  function download() {
    const pick = (kind) => Object.entries(state[kind]).filter(([, a]) => a.verdict).map(([key, a]) => ({ key, ...a }));
    const file = {
      app: 'signdict-signcheck', version: 1, by: state.by, savedAt: new Date().toISOString(),
      name: state.name, namePublic: state.namePublic, linkPublic: state.linkPublic,
      words: pick('words'), sentences: pick('sentences'),
    };
    const n = file.words.length + file.sentences.length;
    if (!n) { toast('아직 고른 답이 없어요.'); return; }
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' })), download: `수어검수-${file.savedAt.slice(0, 10)}-${state.by.slice(0, 4)}.json` });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast(`답 ${n}개를 파일로 저장했어요. 이 파일을 보내 주세요.`, { type: 'good', duration: 5000 });
  }
}
