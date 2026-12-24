// 문장 → 수어 보조 화면
import { h, clear, toast, wordHref } from '../ui.js';
import { createViewerBlock } from '../viewer/widget.js';
import { segmentAt } from '../viewer/sequencer.js';
import { gloss, lookupWord } from './glosser.js';
import { decompose } from './fingerspell.js';
import { getGlossIndex, sentenceClip, tokenClip, tokenLabel, TYPE_LABELS, jamoClip, isFingerspellToken } from './clips.js';

// 하나씩 모드에서 지문자를 끊어 보여 줄 때 글자 사이 멈춤·이음 (30fps 프레임)
const SPELL_PAUSE = 16;
const SPELL_TRANSITION = 8;

const EXAMPLES = ['나는 학교에 갔어요', '만나서 반갑습니다', '엄마가 밥을 먹었어요?', '친구가 물을 마셔요', '철수는 어디에 가요?'];
const DISCLAIMER = '한국수어는 한국어와 문법이 다른 독립된 언어입니다. 이 기능은 단어를 수어로 바꿔 나열해 표현을 돕는 보조 도구이며, 정확한 수어 번역이 아닙니다.';

export async function render(root, ctx) {
  const index = await getGlossIndex();
  let tokens = [];
  let notes = [];
  let flags = {};
  let skipMissing = false; // 빠진 말이 있는 것을 알고도 보기로 했는지
  let mode = 'all';      // all: 이어서 재생 / one: 하나씩
  let current = 0;       // 하나씩 모드의 현재 카드
  let letter = -1;       // 하나씩 모드 지문자 카드: -1 = 글자를 끊어 차례로, k = k번째 글자만
  let spellSeq = null;   // 하나씩 모드 지문자 클립 (글자 구간 포함)
  let pause = 6;         // 단어 사이 쉬는 프레임
  let seq = null;
  let buildId = 0;
  let addCompletion = ctx.query.get('done') === '1';

  const input = h('input.input', {
    type: 'text', placeholder: '한국어 문장을 입력하세요', 'aria-label': '문장 입력',
    value: ctx.query.get('q') || '', enterkeyhint: 'go', autocomplete: 'off',
  });
  const goBtn = h('button.btn.primary', { type: 'submit' }, '수어로');
  const form = h('form.sentence-input', { onsubmit: (e) => { e.preventDefault(); analyze(); } }, input, goBtn);
  const examples = h('div.chips.scroll', { 'aria-label': '예문' },
    EXAMPLES.map((ex) => h('button.chip', { type: 'button', onclick: () => { input.value = ex; analyze(); } }, ex)));

  const doneToggle = h('input', { type: 'checkbox', checked: addCompletion, 'aria-label': '과거형이면 끝(완료) 수어 붙이기' });
  doneToggle.addEventListener('change', () => { addCompletion = doneToggle.checked; if (input.value.trim()) analyze(); });

  const result = h('section.stack', { hidden: true });
  const careBox = h('div');  // 부정문·수어통역 안내 (크게)
  const gateBox = h('div');  // 재생하기 전에 고르거나 알아야 할 것
  const notesBox = h('div');
  const cardsBox = h('div.gloss-cards', { role: 'list', 'aria-label': '수어 단어 카드' });
  const modeSeg = h('div.seg', { role: 'group', 'aria-label': '재생 방식' });
  const modeExtra = h('div.row');
  const jamoBox = h('div.jamo-strip', { hidden: true, role: 'group', 'aria-label': '지문자 글자' });
  const block = createViewerBlock(ctx, { keyboard: true });
  block.player.setLoop(false);

  const player = h('div.stack', h('div.mode-row', modeSeg, modeExtra), jamoBox, block.el);

  root.append(h('div.stack',
    h('div.page-head', h('h1', '문장 → 수어'), h('p', '한국어 문장에 나온 순서대로 수어 단어를 이어서 보여 줘요.')),
    h('section.card.compose', { 'aria-label': '문장 입력' },
      form,
      examples,
      h('label.check', doneToggle, '과거형이면 문장 끝에 "끝(완료)" 수어 붙이기'),
    ),
    h('p.notice.disclaimer', { role: 'note' }, '⚠️ ', DISCLAIMER),
    result,
  ));
  result.append(
    careBox,
    gateBox,
    notesBox,
    h('div',
      h('div.gloss-head', h('h2', '이어서 볼 단어 (한국어 순서)'), h('span.small.muted', '카드를 눌러 바꾸기 · 끌어서 순서 바꾸기')),
      cardsBox,
    ),
    player,
    h('div.row',
      h('button.btn.small', { type: 'button', onclick: share }, '🔗 공유 링크 복사'),
      h('a.btn.small.ghost', { href: '#/dict' }, '📖 사전에서 찾기'),
    ),
  );

  // 재생 중인 카드 강조
  const off = block.player.on((type, p) => {
    if (type !== 'time') return;
    if (mode === 'all' && seq) {
      const k = segmentAt(seq, p.time);
      highlight(k >= 0 ? seq.segments[k].index : -1);
    } else if (mode === 'one' && spellSeq && letter < 0) {
      const k = segmentAt(spellSeq, p.time);
      highlightLetter(k >= 0 ? spellSeq.segments[k].index : -1);
    }
  });
  ctx.onCleanup(off);

  function highlight(i) {
    [...cardsBox.children].forEach((c, k) => {
      const on = k === i;
      if (on && !c.classList.contains('active')) c.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      c.classList.toggle('active', on);
    });
  }

  function highlightLetter(i) {
    jamoBox.querySelectorAll('[data-k]').forEach((c) => {
      const on = Number(c.dataset.k) === i;
      c.classList.toggle('playing', on);
      if (letter < 0) c.setAttribute('aria-current', on ? 'true' : 'false');
    });
  }

  // 하나씩 모드에서 지문자 카드면 글자 줄을 보여 준다
  function drawJamo() {
    clear(jamoBox);
    const t = tokens[current];
    jamoBox.hidden = !(mode === 'one' && t && isFingerspellToken(t));
    if (jamoBox.hidden) return;
    const pick = (k) => { letter = k; drawJamo(); rebuild(); };
    jamoBox.append(
      h('span.small.muted', '지문자 — 글자를 눌러 하나씩 보기'),
      h('div.jamo-row',
        h('button.chip', { type: 'button', class: letter < 0 ? 'on' : '', 'aria-pressed': String(letter < 0), onclick: () => pick(-1) }, '차례로'),
        t.jamo.map((j, k) => h('button.jamo-chip', {
          type: 'button', 'data-k': k, class: letter === k ? 'on' : '', 'aria-pressed': String(letter === k),
          'aria-label': `${k + 1}번째 글자 ${j}`, onclick: () => pick(k),
        }, j)),
      ),
    );
    if (letter >= 0) jamoBox.append(h('div.row',
        h('button.btn.small', { type: 'button', disabled: letter <= 0, onclick: () => pick(letter - 1) }, '‹ 앞 글자'),
        h('span.small', `${letter + 1} / ${t.jamo.length}`),
        h('button.btn.small.primary', { type: 'button', disabled: letter >= t.jamo.length - 1, onclick: () => pick(letter + 1) }, '다음 글자 ›'),
    ));
  }

  function analyze() {
    const q = input.value.trim();
    if (!q) { result.hidden = true; return; }
    const g = gloss(q, index, { addCompletion });
    tokens = g.tokens.map((t) => ({ ...t }));
    notes = g.notes || [];
    flags = g;
    skipMissing = false;
    current = 0;
    letter = -1;
    result.hidden = false;
    const hash = `#/sentence?q=${encodeURIComponent(q)}${addCompletion ? '&done=1' : ''}`;
    if (location.hash !== hash) history.replaceState(null, '', hash);
    refresh();
  }

  function refresh() {
    letter = -1;
    drawCare();
    drawGate();
    drawNotes();
    drawCards();
    drawMode();
    drawJamo();
    rebuild();
  }

  function drawNotes() {
    clear(notesBox);
    const tags = [];
    if (flags.isQuestion) tags.push(h('span.badge.info', '의문문'));
    if (flags.isPast) tags.push(h('span.badge.info', '과거'));
    if (tags.length) notesBox.append(h('div.row', tags));
    for (const n of notes) notesBox.append(h('p.notice.info.small', { style: { marginTop: '8px' } }, n));
  }

  // 부정문, 병원·신고처럼 중요한 말
  function drawCare() {
    clear(careBox).append(...[
      flags.isNegative ? h('div.notice.big-notice', { role: 'alert' }, h('strong', '부정문은 아직 정확히 보여줄 수 없어요'),
        h('p', '‘안, 못, -지 않다, -지 마세요’ 같은 말은 동작에 들어가지 않아요. 그대로 보면 반대 뜻으로 보일 수 있어요.')) : null,
      flags.needsInterpreter ? h('div.notice.big-notice', { role: 'alert' }, h('strong', '이 결과에 의존하지 말고 수어통역을 이용하세요'),
        h('p', '병원, 신고, 약, 알레르기처럼 잘못 전해지면 위험한 말이 있어요. 이 화면은 단어를 이어 보여 줄 뿐이고 정확한 번역이 아니에요.'),
        h('p', h('b', '손말이음센터 107'), ' (24시간 영상통화·문자 통역) · ', h('b', '긴급할 때 119'), ' (영상통화·문자로도 신고)'),
        h('p', h('a', { href: 'https://www.gov.kr/portal/service/serviceInfo/SD0000001087', target: '_blank', rel: 'noopener' }, '지역 수어통역센터 안내 (정부24) ↗'))) : null,
    ].filter(Boolean));
  }

  // 재생할 수 있는지: 'ask' 뜻을 골라야 함 / 'missing' 빠진 말이 있음 / '' 바로 재생
  const absent = () => tokens.filter((t) => ['negation', 'number', 'none'].includes(t.type));
  function gate() {
    if (tokens.some((t) => t.type === 'ask')) return 'ask';
    return absent().length && !skipMissing ? 'missing' : '';
  }

  function drawGate() {
    clear(gateBox);
    const state = gate();
    if (state === 'ask') {
      tokens.forEach((t, i) => {
        if (t.type !== 'ask') return;
        gateBox.append(h('section.card.sense-card', { 'aria-label': `${t.text} 뜻 고르기` },
          h('h2', `어떤 ‘${t.text}’인가요?`),
          h('p.small.muted', `“${t.surface}” — 뜻이 여럿인 말이에요. 맞는 뜻을 골라 주세요.`),
          h('div.chips', t.senses.map((s) => h('button.chip', {
            type: 'button',
            onclick: () => {
              tokens[i] = s.entry
                ? { ...t, entry: s.entry, text: s.entry.word, type: 'exact' }
                : { ...t, type: 'none', missing: s.label };
              refresh();
            },
          }, s.label, s.entry ? '' : h('small.muted', ' · 사전에 없음'))))));
      });
    } else if (absent().length) {
      const why = { negation: () => '부정 표현', number: (t) => t.kind, none: () => '사전에 없는 말' };
      gateBox.append(h('section.card.missing-card',
        h('h2', '이 말은 동작에서 빠져요'),
        h('ul', absent().map((t) => h('li', h('b', t.missing || t.surface || t.text), ` — ${why[t.type](t)}`))),
        h('p.small.muted', '카드를 눌러 다른 단어로 바꿀 수도 있어요.'),
        state === 'missing' && tokens.some((t) => t.entry || isFingerspellToken(t))
          ? h('button.btn.primary', { type: 'button', onclick: () => { skipMissing = true; refresh(); } }, '빠진 채로 보기') : null));
    }
  }

  // ---------- 카드 ----------
  let dragFrom = -1;
  function drawCards() {
    clear(cardsBox);
    tokens.forEach((t, i) => {
      const label = tokenLabel(t);
      const card = h('button.gloss-card', {
        type: 'button', role: 'listitem', draggable: 'true', class: 't-' + t.type,
        'aria-label': `${i + 1}번째 ${label}, ${TYPE_LABELS[t.type] || t.type}. 눌러서 바꾸기`,
        onclick: () => openMenu(i),
      },
        h('b', label),
        t.surface && t.surface !== label ? h('small', t.surface) : h('small', ' '),
        h('span.badge.type', { class: 'type-' + t.type }, TYPE_LABELS[t.type] || t.type),
      );
      card.addEventListener('dragstart', (e) => { dragFrom = i; card.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
      card.addEventListener('dragend', () => { card.classList.remove('dragging'); dragFrom = -1; cardsBox.querySelectorAll('.drop-before').forEach((c) => c.classList.remove('drop-before')); });
      card.addEventListener('dragover', (e) => { e.preventDefault(); card.classList.add('drop-before'); });
      card.addEventListener('dragleave', () => card.classList.remove('drop-before'));
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        if (dragFrom < 0 || dragFrom === i) return;
        move(dragFrom, dragFrom < i ? i - 1 : i);
      });
      cardsBox.append(card);
    });
    // 맨 끝으로 놓기
    cardsBox.ondragover = (e) => e.preventDefault();
    cardsBox.ondrop = (e) => { if (e.target === cardsBox && dragFrom >= 0) move(dragFrom, tokens.length - 1); };
    if (mode === 'one') highlight(current);
  }

  function move(from, to) {
    if (to < 0 || to >= tokens.length || from === to) return;
    const [t] = tokens.splice(from, 1);
    tokens.splice(to, 0, t);
    if (mode === 'one') current = to;
    refresh();
  }

  function replace(i, entry, type) {
    tokens[i] = { ...tokens[i], entry, type, jamo: undefined, senses: undefined, missing: undefined, candidates: tokens[i].candidates || [] };
    if (entry) tokens[i].text = entry.word;
    refresh();
  }

  function openMenu(i) {
    const t = tokens[i];
    const backdrop = h('div.backdrop');
    const search = h('input.input', { type: 'text', placeholder: '다른 단어 찾기', 'aria-label': '바꿀 단어 검색', autocomplete: 'off' });
    const found = h('div.chips', { style: { marginTop: '8px' } });
    const close = () => { backdrop.remove(); pop.remove(); document.removeEventListener('keydown', onEsc); };
    const onEsc = (e) => { if (e.key === 'Escape') close(); };
    search.addEventListener('input', () => {
      clear(found);
      const q = search.value.trim();
      if (!q) return;
      const r = lookupWord(q, index);
      if (r?.entry) found.append(h('button.chip', { type: 'button', onclick: () => { replace(i, r.entry, r.type === 'exact' ? 'exact' : r.type); close(); } }, `${r.entry.word} (${TYPE_LABELS[r.type] || r.type})`));
      found.append(h('button.chip', { type: 'button', onclick: () => { tokens[i] = { ...t, missing: undefined, entry: null, type: 'fingerspell', text: q, jamo: decompose(q) }; close(); refresh(); } }, `“${q}” 지문자로`));
    });
    const candidates = (t.candidates || []).filter((c) => c && c.word !== t.entry?.word);
    const pop = h('div.popover', { role: 'dialog', 'aria-modal': 'true', 'aria-label': `${tokenLabel(t)} 카드 편집` },
      h('h3', `“${tokenLabel(t)}” 카드`),
      t.surface ? h('p.small.muted', `원래 어절: ${t.surface}`) : null,
      candidates.length ? [h('p.small', '다른 후보'), h('div.chips', candidates.map((c) => h('button.chip', { type: 'button', onclick: () => { replace(i, c, 'exact'); close(); } }, c.word)))] : null,
      h('div', { style: { marginTop: '12px' } }, search, found),
      h('div.row', { style: { marginTop: '14px' } },
        h('button.btn.small', { type: 'button', disabled: i === 0, onclick: () => { move(i, i - 1); close(); } }, '← 앞으로'),
        h('button.btn.small', { type: 'button', disabled: i === tokens.length - 1, onclick: () => { move(i, i + 1); close(); } }, '뒤로 →'),
        t.entry ? h('a.btn.small', { href: wordHref(t.entry.word) }, '사전') : null,
        h('span.spacer'),
        h('button.btn.small.bad', { type: 'button', onclick: () => { tokens.splice(i, 1); current = Math.min(current, tokens.length - 1); close(); refresh(); } }, '삭제'),
      ),
      h('button.btn.small.ghost', { type: 'button', style: { marginTop: '8px', width: '100%' }, onclick: close }, '닫기'),
    );
    backdrop.addEventListener('click', close);
    document.addEventListener('keydown', onEsc);
    document.body.append(backdrop, pop);
    search.focus();
  }

  // ---------- 재생 방식 ----------
  function drawMode() {
    clear(modeSeg).append(
      h('button.pc-btn', { type: 'button', class: mode === 'all' ? 'on' : '', 'aria-pressed': String(mode === 'all'), onclick: () => { mode = 'all'; letter = -1; drawMode(); drawJamo(); rebuild(); } }, '이어서 재생'),
      h('button.pc-btn', { type: 'button', class: mode === 'one' ? 'on' : '', 'aria-pressed': String(mode === 'one'), onclick: () => { mode = 'one'; current = 0; letter = -1; drawMode(); drawJamo(); rebuild(); } }, '하나씩'),
    );
    clear(modeExtra);
    if (mode === 'all') {
      const slider = h('input', { type: 'range', min: 0, max: 30, step: 1, value: pause, 'aria-label': '단어 사이 쉬는 시간' });
      const val = h('span.small.muted', `${(pause / 30).toFixed(1)}초`);
      slider.addEventListener('input', () => { pause = Number(slider.value); val.textContent = `${(pause / 30).toFixed(1)}초`; });
      slider.addEventListener('change', rebuild);
      modeExtra.append(h('span.small', '쉬는 시간'), slider, val);
    } else {
      modeExtra.append(
        h('button.btn.small', { type: 'button', disabled: current <= 0, onclick: () => { current--; letter = -1; drawMode(); drawJamo(); rebuild(); } }, '‹ 이전 단어'),
        h('span.small', `${Math.min(current + 1, tokens.length)} / ${tokens.length}`),
        h('button.btn.small.primary', { type: 'button', disabled: current >= tokens.length - 1, onclick: () => { current++; letter = -1; drawMode(); drawJamo(); rebuild(); } }, '다음 단어 ›'),
      );
    }
  }

  async function rebuild() {
    const id = ++buildId;
    const blocked = !tokens.length || !!gate();
    player.hidden = blocked;
    if (blocked) { seq = null; spellSeq = null; block.viewer.setClip(null); return; }
    if (mode === 'all') {
      const s = await sentenceClip(tokens, { pause });
      if (id !== buildId || !ctx.isCurrent()) return;
      seq = s;
      block.player.setLoop(false);
      block.viewer.setClip(s.frames.length ? { fps: s.fps, frames: s.frames } : null);
      if (!s.frames.length) toast('재생할 수 있는 동작이 없어요.');
    } else {
      seq = null;
      spellSeq = null;
      highlight(current);
      const t = tokens[current];
      const spell = t && isFingerspellToken(t);
      const clip = await (spell && letter >= 0
        ? jamoClip(t.jamo[letter])
        : tokenClip(t, { pause: SPELL_PAUSE, transition: SPELL_TRANSITION })).catch(() => null);
      if (id !== buildId || !ctx.isCurrent()) return;
      if (spell && letter < 0 && clip?.segments) spellSeq = clip;
      highlightLetter(letter);
      block.player.setLoop(true);
      block.viewer.setClip(clip);
      if (!clip) toast('이 카드는 동작이 없어요. 카드를 눌러 다른 단어로 바꿔 보세요.');
    }
  }

  async function share() {
    const url = location.href.split('#')[0] + `#/sentence?q=${encodeURIComponent(input.value.trim())}${addCompletion ? '&done=1' : ''}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('링크를 복사했어요!', { type: 'good' });
    } catch {
      prompt('이 링크를 복사하세요', url);
    }
  }

  if (input.value.trim()) analyze();
}
