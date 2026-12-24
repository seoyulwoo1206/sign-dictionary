// 시험용 가짜 Appwrite. 진짜 서버에는 한 번도 연결하지 않는다.
//  fake.mode: 'ok' | 'paused'(서버 일시정지) | 'offline'(인터넷 끊김) | 'lost'(받았다고 답하지만 저장하지 않음)
//  fake.delay: 답이 오기까지 걸리는 시간(ms)
export const fake = globalThis.__fakeAppwrite ||= { mode: 'ok', delay: 0, row: null, session: true, writes: 0 };

export function resetFake() {
  Object.assign(fake, { mode: 'ok', delay: 0, row: null, session: true, writes: 0 });
}

const err = (message, code, type) => Object.assign(new Error(message), { code, type });

async function call(fn) {
  const { mode, delay } = fake; // 요청을 보낸 순간의 상태
  if (mode === 'offline') throw new TypeError('Failed to fetch');
  if (delay) await new Promise((r) => setTimeout(r, delay));
  if (mode === 'paused') throw err('Project is paused', 403, 'project_paused');
  return fn(mode);
}
const needSession = () => { if (!fake.session) throw err('missing scopes', 401, 'general_unauthorized_scope'); };

export class Client {
  setEndpoint() { return this; }
  setProject() { return this; }
  setLocale() { return this; }
}
export class Account {
  get() { return call(() => { needSession(); return { $id: 'u1', name: '시험', email: 'test@example.com' }; }); }
  createEmailPasswordSession() { return call(() => { fake.session = true; }); }
  deleteSession() { return call(() => { needSession(); fake.session = false; }); }
}
export class TablesDB {
  getRow() { return call(() => { needSession(); if (!fake.row) throw err('not found', 404, 'row_not_found'); return { ...fake.row }; }); }
  #write(data, mode) {
    needSession();
    fake.writes++;
    if (mode !== 'lost') fake.row = { ...data };
    return { ...(fake.row || {}) };
  }
  createRow({ data }) { return call((m) => { if (fake.row) throw err('exists', 409, 'row_already_exists'); return this.#write(data, m); }); }
  updateRow({ data }) { return call((m) => { if (!fake.row) throw err('not found', 404, 'row_not_found'); return this.#write(data, m); }); }
}
export class Functions {}
export const Permission = { read: (r) => r, update: (r) => r, delete: (r) => r };
export const Role = { user: (id) => id };
export const ID = { unique: () => 'new' };
