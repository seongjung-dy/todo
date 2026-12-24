// 할 일 목록의 순수 로직. 브라우저(app.js)와 서버(api/todos.js)가 함께 쓴다.
// index.html을 파일로 직접 열어도 동작하도록 ES 모듈 대신 일반 스크립트로 둔다.
//
// 할 일: { id, text, done, due, createdAt }   due는 'YYYY-MM-DD' 또는 ''(없음)
// 변경:  { opId, type: 'set', id, fields } 또는 { opId, type: 'delete', id }
// 바뀐 필드만 보내므로 여러 사람이 동시에 써도 서로의 변경을 덮어쓰지 않고,
// 같은 변경을 두 번 적용해도 결과가 같아 안전하게 재전송할 수 있다.
const TodoCore = (() => {
  const MAX_LENGTH = 200;
  const DAY_MS = 24 * 60 * 60 * 1000;

  const normalizeText = (text) =>
    String(text).replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH);

  const createId = () =>
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  function isDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }

  const setOp = (id, fields) => ({ opId: createId(), type: 'set', id, fields });
  const deleteOp = (id) => ({ opId: createId(), type: 'delete', id });

  function restoreOp({ id, ...fields }) {
    return setOp(id, fields);
  }

  // 올바른 필드만 남긴다. 쓸 수 없는 변경이면 null.
  function cleanOp(op) {
    if (typeof op?.id !== 'string' || !/^[\w-]{1,64}$/.test(op.id)) return null;
    if (op.type === 'delete') return { type: 'delete', id: op.id };
    if (op.type !== 'set' || !op.fields) return null;

    const { text, done, due, createdAt } = op.fields;
    const fields = {};
    if (typeof text === 'string' && normalizeText(text)) fields.text = normalizeText(text);
    if (typeof done === 'boolean') fields.done = done;
    if (due === '' || isDate(due)) fields.due = due;
    if (Number.isSafeInteger(createdAt) && createdAt > 0) fields.createdAt = createdAt;
    return Object.keys(fields).length ? { type: 'set', id: op.id, fields } : null;
  }

  // 다른 사람이 이미 지운 항목에 대한 수정은 text나 createdAt이 없으므로 걸러진다.
  function toList(items) {
    return [...items]
      .filter((todo) => todo.text && todo.createdAt)
      .map((todo) => ({ done: false, due: '', ...todo }))
      .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1));
  }

  function applyOps(todos, ops) {
    const items = new Map(todos.map((todo) => [todo.id, todo]));
    for (const op of ops.map(cleanOp)) {
      if (op?.type === 'delete') items.delete(op.id);
      if (op?.type === 'set') items.set(op.id, { id: op.id, ...items.get(op.id), ...op.fields });
    }
    return toList(items.values());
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

  // 사용자의 시간대 기준 오늘 날짜
  function localDate(now = new Date()) {
    const pad = (number) => String(number).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  function describeDue(due, today) {
    const days = Math.round((Date.parse(due) - Date.parse(today)) / DAY_MS);
    const [year, month, day] = due.split('-').map(Number);
    const weekday = '일월화수목금토'[new Date(due).getUTCDay()];
    const yearText = due.slice(0, 4) === today.slice(0, 4) ? '' : `${year}년 `;
    const date = `${yearText}${month}월 ${day}일 (${weekday})`;

    if (days < 0) return { state: 'overdue', text: `${date} 마감, ${-days}일 지남` };
    if (days === 0) return { state: 'today', text: '오늘 마감' };
    if (days === 1) return { state: 'later', text: '내일 마감' };
    return { state: 'later', text: `${date} 마감` };
  }

  // 공유 목록 이전 버전이 브라우저에 저장한 할 일을 읽는다.
  function parseLegacy(raw) {
    try {
      const { todos } = JSON.parse(raw);
      return todos.filter((todo) => typeof todo?.text === 'string' && normalizeText(todo.text));
    } catch {
      return [];
    }
  }

  return {
    MAX_LENGTH, normalizeText, createId, setOp, deleteOp, restoreOp, cleanOp,
    toList, applyOps, filter, count, localDate, describeDue, parseLegacy,
  };
})();

if (typeof module !== 'undefined') module.exports = TodoCore;
