// 로그아웃할 때 학습 기록이 사라지지 않는지 확인하는 시험.  실행: node --test tests/
import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fake, resetFake } from './helpers/fake-appwrite.mjs';

const FAKE = new URL('./helpers/fake-appwrite.mjs', import.meta.url).href;
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('https://cdn.jsdelivr.net/npm/appwrite@')) return { url: FAKE, shortCircuit: true };
    const r = next(spec, ctx);
    // 시험마다 앱 모듈을 새로 불러온다 (페이지를 새로 연 것처럼)
    const run = /\?run=\d+$/.exec(ctx.parentURL || '');
    return run && spec.startsWith('.') ? { ...r, url: r.url + run[0] } : r;
  },
});

// 브라우저 흉내
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
console.error = console.warn = () => {}; // 일부러 낸 오류라 조용히

const KEY = 'signdict.progress.v1';
const onDevice = () => JSON.parse(store.get(KEY) || '{}');
const onServer = () => JSON.parse(fake.row?.progressJson || '{}');

let run = 0;
// 로그인한 상태로 페이지를 열고, 서버가 멀쩡할 때 단어 '물'까지 저장해 둔다
async function open() {
  resetFake();
  store.clear();
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  globalThis.window = new EventTarget();
  run++;
  const account = await import(`../js/account.js?run=${run}`);
  const progress = await import(`../js/learn/progress.js?run=${run}`);
  progress.addToStudy('물');
  await account.initAccount();
  assert.equal(account.accountInfo().status, 'saved');
  assert.ok(onServer().words['물']);
  return { account, progress };
}

for (const [name, setup, reason] of [
  ['서버가 멈췄을 때', () => { fake.mode = 'paused'; }, 'error'],
  ['인터넷이 끊겼을 때', () => { fake.mode = 'offline'; }, 'error'],
  ['저장이 4초 넘게 걸릴 때', () => { fake.delay = 6000; }, 'slow'],
  ['서버가 저장했다고 답했지만 실제로는 저장되지 않았을 때', () => { fake.mode = 'lost'; }, 'error'],
]) {
  test(`${name} 로그아웃해도 이 기기의 기록이 남는다`, async () => {
    const { account, progress } = await open();
    setup();
    progress.addToStudy('밥');
    const r = await account.signOut();
    assert.ok(onDevice().words['밥'], '저장 안 된 단어가 이 기기에서 지워졌다');
    assert.equal(r.ok, false);
    assert.equal(r.reason, reason);
    assert.ok(account.accountInfo().user, '로그인 상태가 그대로여야 다시 저장할 수 있다');
  });
}

test('저장이 확인되면 이 기기의 기록을 지우고 로그아웃한다', async () => {
  const { account, progress } = await open();
  progress.addToStudy('밥');
  progress.setSetting('theme', 'dark');
  const r = await account.signOut();
  assert.deepEqual(r, { ok: true, saved: true, sessionClosed: true });
  assert.ok(onServer().words['밥']);
  assert.deepEqual(onDevice().words, {});
  assert.equal(onDevice().settings.theme, 'dark', '화면 설정은 남긴다');
  assert.equal(onServer().settings.theme, 'dark');
  assert.equal(account.accountInfo().status, 'signed-out');
});

test('다른 기기가 계정 기록을 덮어썼어도 이 기기의 기록이 계정에 합쳐진 뒤 지워진다', async () => {
  const { account } = await open();
  const other = onServer();
  delete other.words['물'];
  other.words['학교'] = { box: 1, due: '2026-12-25', correct: 0, wrong: 0 };
  fake.row = { progressJson: JSON.stringify(other) };
  assert.equal((await account.signOut()).ok, true);
  assert.deepEqual(Object.keys(onServer().words).sort(), ['물', '학교']);
});

test('다른 탭에서 한 공부도 저장한 뒤 지운다', async () => {
  const { account } = await open();
  const other = onDevice();
  other.words['친구'] = { box: 1, due: '2026-12-25', correct: 0, wrong: 0 };
  store.set(KEY, JSON.stringify(other));
  assert.equal((await account.signOut()).ok, true);
  assert.ok(onServer().words['친구']);
});

test('기다리기: 서버가 살아난 뒤 다시 로그아웃하면 저장하고 지운다', async () => {
  const { account, progress } = await open();
  fake.mode = 'paused';
  progress.addToStudy('밥');
  assert.equal((await account.signOut()).ok, false);
  fake.mode = 'ok';
  assert.equal((await account.signOut()).ok, true);
  assert.ok(onServer().words['밥']);
  assert.deepEqual(onDevice().words, {});
});

test('그래도 지우기: 서버가 멈춰 있어도 기록을 지우고, 로그인이 남았다고 알려 준다', async () => {
  const { account, progress } = await open();
  fake.mode = 'paused';
  progress.addToStudy('밥');
  const r = await account.signOut({ discard: true });
  assert.deepEqual(r, { ok: true, saved: false, sessionClosed: false });
  assert.deepEqual(onDevice().words, {});
  assert.ok(onServer().words['물'], '전에 저장한 계정 기록은 그대로다');
});

test('그래도 지운 뒤 늦게 도착한 답이 기록이나 로그인 표시를 되살리지 않는다', async () => {
  const { account, progress } = await open();
  fake.delay = 300;
  progress.addToStudy('밥');
  document.dispatchEvent(new Event('visibilitychange')); // 계정 기록을 불러오는 중
  await account.signOut({ discard: true });
  await new Promise((r) => setTimeout(r, 1000));
  assert.deepEqual(onDevice().words, {});
  assert.equal(account.accountInfo().status, 'signed-out');
  assert.equal(account.accountInfo().user, null);
});
