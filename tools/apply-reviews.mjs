// 농인 검수 파일을 모아 사이트에 반영한다.
//   1) 검수자가 보내 준 파일을 _reviews/ 폴더에 넣는다 (이름이 들어 있을 수 있어 저장소에 올리지 않는다)
//   2) node tools/apply-reviews.mjs          ← 결과만 미리 본다
//      node tools/apply-reviews.mjs --write  ← data/review-results.json 과 words.json 의 verified 를 고친다
// 규칙(js/signcheck/rules.js): 두 명 이상이 '맞아요'이고 다른 의견이 없어야 '검수됨'. 의견이 다르면 모두 남긴다.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { buildIndex, gloss } from '../js/sentence/glosser.js';
import { collect, signPrint, orderPrint, summary, safeLink, SENTENCE_PARTS } from '../js/signcheck/rules.js';

const at = (p) => new URL('../' + p, import.meta.url);
const json = (p) => JSON.parse(readFileSync(at(p), 'utf8'));
const write = process.argv.includes('--write');

const files = [];
for (const name of existsSync(at('_reviews/')) ? readdirSync(at('_reviews/')).filter((n) => n.endsWith('.json')) : []) {
  try {
    const f = JSON.parse(readFileSync(new URL(encodeURIComponent(name), at('_reviews/')), 'utf8'));
    if (f.app !== 'signdict-signcheck' || !f.by) throw new Error('검수 파일이 아님');
    files.push(f);
  } catch (e) { console.warn(`[건너뜀] ${name}: ${e.message}`); }
}

const words = json('data/words.json');
const lessons = json('data/curriculum.json').units.flatMap((u) => u.lessons);
const index = buildIndex(words);
const current = { words: {}, sentences: {} };
for (const w of new Set(lessons.flatMap((l) => l.words || []))) current.words[w] = await signPrint(json('data/' + words.find((x) => x.word === w).sign));
for (const s of lessons.flatMap((l) => l.sentences || [])) {
  const tokens = gloss(s, index).tokens.filter((t) => t.entry || t.type === 'fingerspell');
  current.sentences[s] = await orderPrint(tokens.map((t) => t.entry?.word || t.text));
}

const { outdated, ...results } = collect(files, current);
const LABEL = { checked: '검수됨', split: '의견이 다름', waiting: '의견이 더 필요함' };
console.log(`검수 파일 ${files.length}개, 검수자 ${new Set(files.map((f) => f.by)).size}명`);
for (const [kind, parts] of [['words'], ['sentences', SENTENCE_PARTS]]) {
  for (const [key, r] of Object.entries(results[kind])) console.log(`  ${LABEL[r.status]}  ${key}: ${summary(r.opinions, parts)}`);
}
if (outdated.length) console.log(`동작이 바뀌어 세지 않은 답: ${[...new Set(outdated)].join(', ')}`);
// 공개하지 않는 영상 링크는 여기서만 보여 준다
for (const f of files) {
  for (const a of [...(f.words || []), ...(f.sentences || [])]) {
    if (safeLink(a.link)) console.log(`  영상 의견  ${a.key}: ${safeLink(a.link)}${f.linkPublic ? '' : ' (공개하지 말 것)'}`);
  }
}

if (!write) { console.log('미리 보기만 했어요. 반영하려면 --write 를 붙이세요.'); process.exit(); }
const before = json('data/review-results.json');
writeFileSync(at('data/review-results.json'), JSON.stringify(results, null, 2) + '\n');
// words.json 은 한 줄에 단어 하나: 검수 결과가 있는(있던) 단어의 verified 만 바꾼다
const touched = new Set([...Object.keys(before.words), ...Object.keys(results.words)]);
const text = readFileSync(at('data/words.json'), 'utf8').split('\n').map((line) => {
  const word = /"word": "([^"]+)"/.exec(line)?.[1];
  return touched.has(word) ? line.replace(/"verified": (true|false)/, `"verified": ${results.words[word]?.status === 'checked'}`) : line;
}).join('\n');
JSON.parse(text);
writeFileSync(at('data/words.json'), text);
console.log('data/review-results.json 과 data/words.json 을 고쳤어요.');
