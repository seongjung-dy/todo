const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../todo-core.js');

const sample = () => [
  { id: 'a', text: '우유 사기', done: false, due: '', createdAt: 3 },
  { id: 'b', text: '운동하기', done: true, due: '2026-12-31', createdAt: 2 },
  { id: 'c', text: '책 읽기', done: false, due: '', createdAt: 1 },
];
const ids = (todos) => todos.map((todo) => todo.id);

test('추가한 항목은 공백을 정리해 최신순으로 맨 위에 온다', () => {
  const next = core.applyOps(sample(), [
    core.setOp('n', { text: '  새   할 일 ', done: false, due: '2026-12-25', createdAt: 9 }),
  ]);
  assert.deepEqual(next[0], { id: 'n', text: '새 할 일', done: false, due: '2026-12-25', createdAt: 9 });
  assert.deepEqual(ids(next), ['n', 'a', 'b', 'c']);
});

test('바뀐 필드만 적용되어 동시에 한 수정이 모두 남고, 원본은 그대로다', () => {
  const todos = sample();
  const [a] = core.applyOps(todos, [
    core.setOp('a', { done: true }),
    core.setOp('a', { text: '두유 사기' }),
    core.setOp('a', { due: '2027-01-01' }),
  ]);
  assert.deepEqual(a, { id: 'a', text: '두유 사기', done: true, due: '2027-01-01', createdAt: 3 });
  assert.deepEqual(todos, sample());
});

test('같은 변경을 다시 적용해도 결과가 같다', () => {
  const ops = [core.setOp('a', { done: true }), core.deleteOp('b')];
  const once = core.applyOps(sample(), ops);
  assert.deepEqual(core.applyOps(once, ops), once);
});

test('삭제를 되돌리면 순서와 마감일까지 복원된다', () => {
  const removed = sample()[1];
  const after = core.applyOps(sample(), [core.deleteOp('b')]);
  assert.deepEqual(ids(after), ['a', 'c']);
  assert.deepEqual(core.applyOps(after, [core.restoreOp(removed)]), sample());
});

test('이미 지워진 항목을 수정해도 되살아나지 않는다', () => {
  assert.deepEqual(ids(core.applyOps(sample(), [core.deleteOp('a'), core.setOp('a', { text: 'x' })])), ['b', 'c']);
});

test('잘못된 변경은 버린다', () => {
  for (const op of [
    null, {}, { type: 'set', id: 'a' }, { type: 'drop', id: 'a' }, { type: 'delete', id: 'a:b' },
    { type: 'set', id: 'a', fields: { text: '  ', done: 1, due: '2026-02-30', createdAt: 'x', other: 1 } },
  ]) assert.equal(core.cleanOp(op), null, JSON.stringify(op));
  assert.equal(core.cleanOp(core.setOp('a', { text: '가'.repeat(999) })).fields.text.length, core.MAX_LENGTH);
  assert.deepEqual(core.cleanOp(core.setOp('a', { due: '' })).fields, { due: '' });
});

test('보기 필터와 개수', () => {
  assert.deepEqual(ids(core.filter(sample(), 'active')), ['a', 'c']);
  assert.deepEqual(ids(core.filter(sample(), 'done')), ['b']);
  assert.deepEqual(core.count(sample()), { all: 3, active: 2, done: 1 });
});

test('마감일 표시', () => {
  const describe = (due) => core.describeDue(due, '2026-12-30');
  assert.deepEqual(describe('2026-12-30'), { state: 'today', text: '오늘 마감' });
  assert.deepEqual(describe('2026-12-31'), { state: 'later', text: '내일 마감' });
  assert.equal(describe('2026-12-28').state, 'overdue');
  assert.equal(describe('2026-12-28').text, '12월 28일 (월) 마감, 2일 지남');
  assert.equal(describe('2027-01-05').text, '2027년 1월 5일 (화) 마감');
  assert.equal(core.localDate(new Date(2026, 0, 5, 0, 1)), '2026-01-05');
});

test('이전 버전의 할 일을 읽고, 손상된 내용은 건너뛴다', () => {
  assert.deepEqual(core.parseLegacy('{"todos":[{"text":"하나"},null,{"text":" "}]}'), [{ text: '하나' }]);
  for (const raw of [null, '', '{', '{}']) assert.deepEqual(core.parseLegacy(raw), []);
});
