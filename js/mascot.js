// 마스코트 "수달이": 소프트아이스크림 모양 앞머리를 한 아기 수달 (수어 + 수달). 이 앱만의 캐릭터.
//
//   mascot(mood, { size, label, stage })  → <span class="mascot mood-…"> (누르면 반응)
//   react(el, kind)                        → 움직이며 반응: love(쓰다듬기) · jump(정답) · shake(오답) · party(완료)
//   growTo(el, stage)                      → 다음 단계로 자라는 장면
//   petInfo(xp)                            → 지금 성장 단계와 다음 단계까지 남은 XP
//
// 기분(mood): wave(손 흔들기) · cheer(만세) · happy(웃음) · sad(시무룩) · think(갸웃) · sleep(졸림)
// 성장(stage): XP 가 쌓이면 아기 → 꼬마(목도리) → 학생(책가방) → 선생님(학사모) → 수어 달인(왕관)
//
// 그림: Tripo AI 로 만든 3D 모델을 Blender 로 움직여 뽑은 WebP (tools/mascot/README.md)
//   assets/mascot/<기분>-<단계>.webp (움직임) · <기분>-<단계>-still.webp (동작 줄이기) · mini-<단계>.webp (작은 자리)
import { h } from './ui.js';
import { getState } from './learn/progress.js';

export const MASCOT_NAME = '수달이';

export const STAGES = [
  { xp: 0, name: '아기 수달', desc: '이제 막 태어났어요. 같이 첫 수어를 배워요!' },
  { xp: 30, name: '꼬마 수달', desc: '청록 목도리를 받았어요! 쑥쑥 자라는 중이에요.' },
  { xp: 100, name: '학생 수달', desc: '책가방을 메고 수어 학교에 다녀요.' },
  { xp: 250, name: '선생님 수달', desc: '학사모를 썼어요. 친구들에게 수어를 알려 줄 수 있어요.' },
  { xp: 500, name: '수어 달인', desc: '왕관을 쓴 수어 달인! 정말 대단해요.' },
];

export function stageIndex(xp = 0) {
  let i = 0;
  while (i + 1 < STAGES.length && xp >= STAGES[i + 1].xp) i++;
  return i;
}

export function petInfo(xp = getState().xp) {
  const stage = stageIndex(xp);
  const next = STAGES[stage + 1] || null;
  const from = STAGES[stage].xp;
  return {
    stage, xp, ...STAGES[stage], next,
    toNext: next ? next.xp - xp : 0,
    pct: next ? Math.round(((xp - from) / (next.xp - from)) * 100) : 100,
  };
}

const currentStage = () => { try { return stageIndex(getState().xp); } catch { return 0; } };

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const MOODS = ['wave', 'cheer', 'happy', 'sad', 'think', 'sleep'];
const VERSION = 1; // 그림을 새로 뽑으면 올린다 (브라우저가 옛 그림을 쓰지 않게)
const file = (name) => new URL(`../assets/mascot/${name}.webp?v=${VERSION}`, import.meta.url).href;
function src(mood, stage) {
  const m = MOODS.includes(mood) ? mood : 'wave';
  const st = Math.max(0, Math.min(STAGES.length - 1, stage | 0));
  return file(`${m}-${st}${reduced() ? '-still' : ''}`);
}

// 곧 쓸 그림을 미리 받아 둔다 (기분이 바뀔 때 깜빡이지 않게)
const warmed = new Map();
function warm(url) {
  if (!warmed.has(url)) {
    const im = new Image();
    im.src = url;
    warmed.set(url, im.decode().catch(() => { warmed.delete(url); }));
  }
  return warmed.get(url);
}
export function preloadMascot(...moods) {
  for (const m of moods) warm(src(m, currentStage()));
}

// ---------- 화면에 놓기 ----------
const PET_LINES = ['헤헤, 간지러워요!', '같이 공부해요! 🤟', '오늘도 최고예요!', '수어 하나 더 배워 볼까요?', '쓰담쓰담 좋아요~', '조개 하나 줄까요? 🐚'];

// 움직이지 않는 작은 수달이 (단계 목록, 성장 막대)
export function miniMascot(stage, size) {
  return h('img.mascot-mini', { src: file(`mini-${stage}`), alt: '', width: size, height: size, draggable: 'false' });
}

export function mascot(mood = 'wave', { size = 96, label = '', stage } = {}) {
  const st = stage ?? currentStage();
  const inner = h('span.m-inner', h('img', { src: src(mood, st), alt: '', width: size, height: size, draggable: 'false' }));
  const el = h('span.mascot', {
    class: `mood-${mood}`,
    style: { width: size + 'px', height: size + 'px' },
    ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }),
  }, inner);
  el.dataset.mood = mood;
  el.dataset.stage = st;
  el.addEventListener('click', () => react(el, 'love'));
  return el;
}

export function setMood(el, mood) {
  if (!el || el.dataset.mood === mood) return;
  el.classList.remove(`mood-${el.dataset.mood}`);
  el.classList.add(`mood-${mood}`);
  el.dataset.mood = mood;
  repaint(el);
}

// 새 그림을 다 받은 다음에 바꿔 끼운다. 그사이 기분이 또 바뀌었으면 마지막 것만.
async function repaint(el) {
  const url = src(el.dataset.mood, +el.dataset.stage);
  el._want = url;
  await warm(url);
  if (el._want === url) el.querySelector('img').src = url;
}

const FX = {
  heart: '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.7 4.5c2.2 0 3.6 1.3 5.3 3.3 1.7-2 3.1-3.3 5.3-3.3 3.7 0 5.8 3.9 4.3 7.3C19.5 16.4 12 21 12 21z" fill="#ff7b8e"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 2l2.9 6.6 7.1.7-5.4 4.8 1.6 7-6.2-3.7-6.2 3.7 1.6-7L2 9.3l7.1-.7z" fill="#f5c451"/></svg>',
  dot: (c) => `<svg viewBox="0 0 10 10"><rect width="10" height="6" rx="2" fill="${c}"/></svg>`,
  sweat: '<svg viewBox="0 0 24 24"><path d="M12 3q6 8.5 6 12a6 6 0 0 1-12 0q0-3.5 6-12z" fill="#7cc4ec"/></svg>',
};

function burst(el, kind) {
  if (reduced()) return;
  const size = el.offsetWidth || 96;
  const make = (html, { x = 0, y = 0, dx, dy, rot = 0, s = 0.22, delay = 0, dur = 900 }) => {
    const p = h('span.m-fx', { html });
    Object.assign(p.style, {
      width: size * s + 'px', height: size * s + 'px', left: 50 + x + '%', top: 40 + y + '%',
      animationDuration: dur + 'ms', animationDelay: delay + 'ms',
    });
    p.style.setProperty('--dx', dx * size + 'px');
    p.style.setProperty('--dy', dy * size + 'px');
    p.style.setProperty('--rot', rot + 'deg');
    el.append(p);
    setTimeout(() => p.remove(), dur + delay + 80);
  };
  const rnd = (a, b) => a + Math.random() * (b - a);
  if (kind === 'love') {
    for (let i = 0; i < 3; i++) make(FX.heart, { x: rnd(-18, 18), y: -10, dx: rnd(-0.15, 0.15), dy: rnd(-0.55, -0.4), rot: rnd(-20, 20), s: rnd(0.18, 0.26), delay: i * 140 });
  } else if (kind === 'jump') {
    for (let i = 0; i < 4; i++) make(FX.star, { dx: Math.cos(i * 1.57 + 0.6) * 0.55, dy: Math.sin(i * 1.57 + 0.6) * 0.5 - 0.15, rot: rnd(-90, 90), s: 0.18, delay: 120 });
  } else if (kind === 'shake') {
    make(FX.sweat, { x: 22, y: -18, dx: 0.08, dy: 0.12, s: 0.16, dur: 800 });
  } else if (kind === 'party' || kind === 'grow') {
    const colors = ['#17a596', '#f5c451', '#ff7b8e', '#7cc4ec', '#c98a52'];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const r = rnd(0.55, 0.8);
      make(i % 3 === 0 ? FX.star : FX.dot(colors[i % colors.length]), {
        dx: Math.cos(a) * r, dy: Math.sin(a) * r - 0.2, rot: rnd(-200, 200), s: i % 3 === 0 ? 0.18 : 0.1, delay: (kind === 'grow' ? 500 : 200) + rnd(0, 120), dur: 1100,
      });
    }
  }
}

const REACT_MS = { love: 650, jump: 700, shake: 600, party: 1100, grow: 1300 };
const REACT_MOOD = { love: 'happy', jump: 'happy', party: 'cheer', grow: 'cheer' };

// 움직이며 반응하기
export function react(el, kind = 'love') {
  if (!el || !el.isConnected) return;
  const inner = el.querySelector('.m-inner');
  clearTimeout(el._reactTimer);
  const base = el._baseMood || el.dataset.mood;
  el._baseMood = base;
  if (REACT_MOOD[kind] && kind !== 'shake') setMood(el, REACT_MOOD[kind]);
  for (const k of Object.keys(REACT_MS)) inner.classList.remove('r-' + k);
  void inner.offsetWidth; // 애니메이션을 처음부터 다시
  inner.classList.add('r-' + kind);
  burst(el, kind);
  if (kind === 'love') {
    // "수달이 키우기" 카드에서는 쓰다듬을 때마다 한마디가 바뀐다
    const bubble = el.closest('.pet-card')?.querySelector('.bubble');
    if (bubble) bubble.textContent = PET_LINES[Math.floor(Math.random() * PET_LINES.length)];
  }
  const ms = REACT_MS[kind] || 700;
  el._reactTimer = setTimeout(() => {
    inner.classList.remove('r-' + kind);
    // 쓰다듬기·정답 반응이 끝나면 원래 기분으로 (완료 축하는 그대로 신난 채로)
    if (kind === 'love' || kind === 'jump') setMood(el, base);
    el._baseMood = null;
  }, kind === 'love' ? ms + 700 : ms);
}

// 다음 단계로 자라기: 반짝 → 새 모습 → 축하
export function growTo(el, stage) {
  if (!el) return;
  const inner = el.querySelector('.m-inner');
  inner.classList.remove('r-grow');
  void inner.offsetWidth;
  inner.classList.add('r-grow');
  warm(src('cheer', stage));
  setTimeout(() => {
    el.dataset.stage = stage;
    if (el.dataset.mood === 'cheer') repaint(el); else setMood(el, 'cheer');
  }, reduced() ? 0 : 520);
  burst(el, 'grow');
  setTimeout(() => inner.classList.remove('r-grow'), REACT_MS.grow);
}

// 결과 화면용: 이번에 XP 를 받아 다음 단계가 됐으면 자라는 장면, 아니면 신나게 축하
export function resultMascot(mood, xpBefore, { size = 140 } = {}) {
  const from = stageIndex(xpBefore);
  const to = currentStage();
  const el = mascot(mood, { size, stage: from });
  const grew = to > from ? STAGES[to] : null;
  setTimeout(() => (grew ? growTo(el, to) : react(el, 'party')), 350);
  const info = petInfo();
  const note = grew
    ? h('div.grow-note', h('strong', `🎉 수달이가 자랐어요! 이제 ${grew.name}이에요.`), h('span', grew.desc))
    : h('p.muted.small.pet-line', info.next ? `수달이: ${info.name} · ${info.next.name}까지 ${info.toNext} XP` : `수달이: ${info.name} · 최고 단계예요!`);
  return { el, grew, note };
}

// 마스코트가 말풍선으로 말하기
export function mascotSay(mood, text, { size = 84, cls = '', stage } = {}) {
  return h('div.mascot-say', { class: cls },
    mascot(mood, { size, stage }),
    h('p.bubble', text),
  );
}
