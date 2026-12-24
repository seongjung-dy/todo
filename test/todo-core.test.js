const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../todo-core.js');

const sample = () => [
  { id: 'a', text: '우유 사기', done: false },
  { id: 'b', text: '운동하기', done: true },
  { id: 'c', text: '책 읽기', done: false },
  { id: 'd', text: '청소하기', done: true },
];
const ids = (todos) => todos.map((todo) => todo.id);

test('추가: 공백을 정리해 맨 위에 넣는다', () => {
  const next = core.add(sample(), '  새   할 일 ', 'n');
  assert.deepEqual(next[0], { id: 'n', text: '새 할 일', done: false });
  assert.equal(next.length, 5);
});

test('추가: 빈 내용이면 같은 목록을 돌려준다', () => {
  const todos = sample();
  assert.equal(core.add(todos, '   '), todos);
});

test('추가: 최대 길이를 넘으면 자른다', () => {
  const [todo] = core.add([], '가'.repeat(core.MAX_LENGTH + 50));
  assert.equal(todo.text.length, core.MAX_LENGTH);
});

test('추가: id가 겹치지 않는다', () => {
  let todos = [];
  for (let i = 0; i < 500; i++) todos = core.add(todos, `일 ${i}`);
  assert.equal(new Set(ids(todos)).size, 500);
});

test('완료 표시는 해당 항목만 바꾸고 원본은 그대로 둔다', () => {
  const todos = sample();
  const next = core.setDone(todos, 'a', true);
  assert.equal(next[0].done, true);
  assert.deepEqual(next.slice(1), todos.slice(1));
  assert.deepEqual(todos, sample());
});

test('수정: 내용을 바꾸고, 빈 내용이면 기존 내용을 유지한다', () => {
  assert.equal(core.edit(sample(), 'a', ' 두유 사기 ')[0].text, '두유 사기');
  assert.equal(core.edit(sample(), 'a', '  ')[0].text, '우유 사기');
});

test('삭제한 항목을 원래 자리로 되돌린다', () => {
  const { todos, removed } = core.remove(sample(), 'c');
  assert.deepEqual(ids(todos), ['a', 'b', 'd']);
  assert.deepEqual(core.restore(todos, removed), sample());
});

test('완료 비우기를 되돌리면 순서까지 복원된다', () => {
  const { todos, removed } = core.clearDone(sample());
  assert.deepEqual(ids(todos), ['a', 'c']);
  assert.deepEqual(core.restore(todos, removed), sample());
});

test('되돌리기: 이미 있는 항목은 중복해서 넣지 않는다', () => {
  const { removed } = core.remove(sample(), 'b');
  assert.deepEqual(core.restore(sample(), removed), sample());
});

test('보기 필터와 개수', () => {
  assert.deepEqual(ids(core.filter(sample(), 'all')), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids(core.filter(sample(), 'active')), ['a', 'c']);
  assert.deepEqual(ids(core.filter(sample(), 'done')), ['b', 'd']);
  assert.deepEqual(core.count(sample()), { all: 4, active: 2, done: 2 });
});

test('저장한 내용을 그대로 읽는다', () => {
  assert.deepEqual(core.parse(core.serialize(sample())), { todos: sample(), damaged: false });
  assert.deepEqual(core.parse(null), { todos: [], damaged: false });
});

test('손상된 저장 내용은 표시하고, 읽을 수 있는 항목은 살린다', () => {
  for (const raw of ['', '{', 'null', '[]', '{"todos":3}']) {
    assert.deepEqual(core.parse(raw), { todos: [], damaged: true }, raw);
  }
  const good = sample()[0];
  const mixed = JSON.stringify({ todos: [good, null, { id: 1 }, good] });
  assert.deepEqual(core.parse(mixed), { todos: [good], damaged: true });
});
