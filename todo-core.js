// 할 일 목록의 순수 로직. DOM이나 저장소를 건드리지 않으며, 모든 함수는 새 배열을 돌려준다.
// index.html을 파일로 직접 열어도 동작하도록 ES 모듈 대신 일반 스크립트로 둔다.
const TodoCore = (() => {
  const MAX_LENGTH = 200;

  const normalizeText = (text) =>
    String(text).replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);

  const createId = () =>
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  // 새 항목은 맨 위에 넣는다. 내용이 비어 있으면 원래 목록을 그대로 돌려준다.
  function add(todos, text, id = createId()) {
    const clean = normalizeText(text);
    return clean ? [{ id, text: clean, done: false }, ...todos] : todos;
  }

  const setDone = (todos, id, done) =>
    todos.map((todo) => (todo.id === id ? { ...todo, done } : todo));

  // 빈 내용으로 고치면 실수로 보고 기존 내용을 유지한다.
  function edit(todos, id, text) {
    const clean = normalizeText(text);
    return clean
      ? todos.map((todo) => (todo.id === id ? { ...todo, text: clean } : todo))
      : todos;
  }

  // 되돌리기에 쓸 수 있도록 지운 항목을 원래 위치와 함께 돌려준다.
  function removeWhere(todos, shouldRemove) {
    const kept = [];
    const removed = [];
    todos.forEach((todo, index) => {
      if (shouldRemove(todo)) removed.push({ index, todo });
      else kept.push(todo);
    });
    return { todos: kept, removed };
  }

  const remove = (todos, id) => removeWhere(todos, (todo) => todo.id === id);
  const clearDone = (todos) => removeWhere(todos, (todo) => todo.done);

  // removed는 index 오름차순이어야 원래 순서가 복원된다(removeWhere가 보장).
  function restore(todos, removed) {
    const result = [...todos];
    for (const { index, todo } of removed) {
      if (!result.some((existing) => existing.id === todo.id)) {
        result.splice(index, 0, todo);
      }
    }
    return result;
  }

  function filter(todos, name) {
    if (name === 'active') return todos.filter((todo) => !todo.done);
    if (name === 'done') return todos.filter((todo) => todo.done);
    return todos;
  }

  function count(todos) {
    const done = todos.filter((todo) => todo.done).length;
    return { all: todos.length, active: todos.length - done, done };
  }

  const serialize = (todos) => JSON.stringify({ version: 1, todos });

  // 저장된 문자열을 읽는다. 읽을 수 없는 부분이 있으면 damaged가 true다.
  function parse(raw) {
    if (raw === null) return { todos: [], damaged: false };
    let items;
    try {
      items = JSON.parse(raw)?.todos;
    } catch {
      return { todos: [], damaged: true };
    }
    if (!Array.isArray(items)) return { todos: [], damaged: true };

    const seen = new Set();
    const todos = [];
    for (const item of items) {
      const valid =
        typeof item?.id === 'string' &&
        typeof item.text === 'string' &&
        typeof item.done === 'boolean' &&
        !seen.has(item.id);
      if (!valid) continue;
      seen.add(item.id);
      todos.push({ id: item.id, text: item.text, done: item.done });
    }
    return { todos, damaged: todos.length !== items.length };
  }

  return {
    MAX_LENGTH, add, setDone, edit, remove, clearDone, restore,
    filter, count, serialize, parse,
  };
})();

if (typeof module !== 'undefined') module.exports = TodoCore;
