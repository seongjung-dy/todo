(() => {
  // Vercel이나 로컬 서버가 아닌 곳(GitHub Pages, 파일로 직접 열기)에서도 같은 목록을 쓴다.
  const SAME_ORIGIN = /(^localhost$|^127\.0\.0\.1$|\.vercel\.app$)/.test(location.hostname);
  const API_URL = `${SAME_ORIGIN ? '' : 'https://todo-six-chi-16.vercel.app'}/api/todos`;

  const STORAGE_KEY = 'todo-shared';
  const LEGACY_KEY = 'todo-app';
  const LEGACY_BACKUP_KEY = 'todo-app:imported';
  const UNDO_MS = 6000;
  const POLL_MS = 20000;
  const OPS_PER_REQUEST = 100;

  const $ = (id) => document.getElementById(id);
  const list = $('list');
  const newInput = $('new-todo');
  const newDue = $('new-due');
  const toast = $('toast');
  const filterButtons = [...document.querySelectorAll('[data-filter]')];

  const EMPTY_MESSAGES = {
    all: '아직 적어 둔 일이 없어요. 위 칸에 첫 할 일을 적어 보세요.',
    active: '남은 일이 없어요.',
    done: '아직 완료한 일이 없어요.',
  };

  let currentFilter = 'all';
  let lastRemoved = [];
  let toastTimer;
  const rows = new Map(); // id → <li>. 다시 그려도 포커스가 유지되도록 요소를 재사용한다.

  // ---- 상태: 서버에서 받은 목록 + 아직 서버에 올리지 못한 변경 ----
  // 브라우저에도 저장해 두어 연결이 끊긴 채 창을 닫아도 변경이 남는다.
  // 여러 탭이 같은 저장소를 쓰므로 바꿀 때마다 새로 읽는다.

  let memory = { server: null, queue: [] };

  function readState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved && Array.isArray(saved.queue)) memory = saved;
    } catch { /* 저장소를 쓸 수 없으면 메모리에 있는 값을 쓴다. */ }
    return memory;
  }

  function writeState(state) {
    memory = state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* 메모리만 사용 */ }
    }
  }

  const currentTodos = () => {
    const { server, queue } = memory;
    return TodoCore.applyOps(server ?? [], queue);
  };

  function change(ops) {
    if (ops.length === 0) return;
    const state = readState();
    writeState({ ...state, queue: [...state.queue, ...ops] });
    render();
    sync();
  }

  // ---- 서버와 맞추기 ----

  let syncing = false;
  let syncAgain = false;
  let failed = false;

  async function sync() {
    // 응답 순서가 뒤바뀌지 않도록 한 번에 하나씩만 요청한다.
    if (syncing) {
      syncAgain = true;
      return;
    }
    syncing = true;
    syncAgain = false;
    const sent = readState().queue.slice(0, OPS_PER_REQUEST);
    try {
      const response = await fetch(API_URL, {
        signal: AbortSignal.timeout(12000),
        ...(sent.length && {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ops: sent }),
        }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { todos } = await response.json();
      const sentIds = new Set(sent.map((op) => op.opId));
      const queue = readState().queue.filter((op) => !sentIds.has(op.opId));
      writeState({ server: todos, queue });
      failed = false;
      if (queue.length) syncAgain = true;
    } catch {
      failed = true;
      syncAgain = false; // 다음 주기에 다시 시도한다.
    }
    syncing = false;
    render();
    if (syncAgain) sync();
  }

  // ---- 화면 ----

  function setText(element, text) {
    // 같은 내용을 다시 쓰면 스크린 리더가 반복해서 읽을 수 있다.
    if (element.textContent !== text) element.textContent = text;
  }

  function render() {
    const { server, queue } = memory;
    const todos = currentTodos();
    const counts = TodoCore.count(todos);
    const visible = TodoCore.filter(todos, currentFilter);
    const today = TodoCore.localDate();
    const loading = server === null && todos.length === 0;

    setText($('today'), new Intl.DateTimeFormat('ko-KR', {
      month: 'long', day: 'numeric', weekday: 'long',
    }).format(new Date()));

    setText($('headline'),
      loading ? (failed ? '연결하지 못했어요' : '불러오는 중이에요')
      : counts.all === 0 ? '무엇부터 할까요?'
      : counts.active === 0 ? '모두 끝냈어요'
      : `${counts.active}개 남았어요`);

    $('notice').hidden = !failed;
    setText($('notice'), !failed ? ''
      : queue.length ? '아직 서버에 저장하지 못한 변경이 있어요. 연결되면 자동으로 저장해요.'
      : '서버에 연결하지 못했어요. 잠시 후 자동으로 다시 시도해요.');

    for (const button of filterButtons) {
      const name = button.dataset.filter;
      button.setAttribute('aria-pressed', String(name === currentFilter));
      setText(button.querySelector('span'), String(counts[name]));
    }
    $('clear-done').hidden = counts.done === 0;
    $('empty').hidden = loading || visible.length > 0;
    setText($('empty'), EMPTY_MESSAGES[currentFilter]);

    const visibleIds = new Set(visible.map((todo) => todo.id));
    for (const [id, row] of rows) {
      if (!visibleIds.has(id)) {
        rows.delete(id);
        row.remove();
      }
    }
    visible.forEach((todo, index) => {
      const row = rows.get(todo.id) ?? createRow(todo.id);
      row.classList.toggle('is-done', todo.done);
      row.querySelector('[type=checkbox]').checked = todo.done;
      setText(row.querySelector('.item-text'), todo.text);
      const due = row.querySelector('.item-due');
      due.hidden = !todo.due;
      if (todo.due) {
        const { state, text } = TodoCore.describeDue(todo.due, today);
        setText(due, text);
        due.dataset.state = todo.done ? 'done' : state;
      }
      row.querySelector('.edit').setAttribute('aria-label', `수정: ${todo.text}`);
      row.querySelector('.delete').setAttribute('aria-label', `삭제: ${todo.text}`);
      if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
    });
  }

  function createRow(id) {
    const row = $('item-template').content.firstElementChild.cloneNode(true);
    const checkbox = row.querySelector('[type=checkbox]');
    checkbox.addEventListener('change', () => {
      row.classList.toggle('just-done', checkbox.checked);
      changeKeepingFocus(id, '[type=checkbox]', () =>
        change([TodoCore.setOp(id, { done: checkbox.checked })]));
    });
    row.querySelector('.edit').addEventListener('click', () => startEdit(id, row));
    row.querySelector('.delete').addEventListener('click', () =>
      changeKeepingFocus(id, '.delete', () => removeWithUndo((todo) => todo.id === id)));
    rows.set(id, row);
    return row;
  }

  // 조작한 항목이 화면에서 사라지면, 그 자리에 온 항목의 같은 버튼으로 포커스를 옮긴다.
  function changeKeepingFocus(id, selector, run) {
    const index = [...list.children].indexOf(rows.get(id));
    run();
    if (rows.has(id)) return;
    const neighbor = list.children[Math.min(index, list.children.length - 1)];
    (neighbor?.querySelector(selector) ?? newInput).focus();
  }

  function startEdit(id, row) {
    const original = currentTodos().find((todo) => todo.id === id);
    if (!original) return;
    const form = $('edit-template').content.firstElementChild.cloneNode(true);
    const input = form.querySelector('[type=text]');
    const dueInput = form.querySelector('[type=date]');
    input.maxLength = TodoCore.MAX_LENGTH;
    input.value = original.text;
    dueInput.value = original.due;

    let finished = false; // form을 제거할 때 focusout이 또 발생하므로 한 번만 처리한다.
    const finish = ({ save, refocus }) => {
      if (finished) return;
      finished = true;
      // 빈 내용으로 고치면 실수로 보고 기존 내용을 유지한다.
      const text = TodoCore.normalizeText(input.value) || original.text;
      const due = dueInput.value;
      form.remove();
      row.classList.remove('is-editing');
      const fields = {
        ...(text !== original.text && { text }),
        ...(due !== original.due && { due }),
      };
      // 고치는 사이 다른 사람이 지웠다면 저장하지 않는다.
      const exists = currentTodos().some((todo) => todo.id === id);
      if (save && exists && Object.keys(fields).length) change([TodoCore.setOp(id, fields)]);
      if (refocus) row.querySelector('.edit').focus();
    };

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      finish({ save: true, refocus: true });
    });
    form.addEventListener('keydown', (event) => {
      // 한글 조합 중의 Esc는 입력기가 쓰는 키이므로 취소로 보지 않는다.
      if (event.key === 'Escape' && !event.isComposing) {
        finish({ save: false, refocus: true });
      }
    });
    form.addEventListener('focusout', (event) => {
      // 창 전환으로 포커스를 잃은 경우에는 계속 수정할 수 있게 둔다.
      if (form.contains(event.relatedTarget) || !document.hasFocus()) return;
      finish({ save: true, refocus: false });
    });

    row.classList.add('is-editing');
    row.append(form);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  // ---- 삭제와 되돌리기 ----

  function removeWithUndo(shouldRemove) {
    const removed = currentTodos().filter(shouldRemove);
    if (removed.length === 0) return;
    lastRemoved = removed;
    change(removed.map((todo) => TodoCore.deleteOp(todo.id)));
    $('toast-text').textContent =
      removed.length === 1 ? '할 일을 지웠어요' : `할 일 ${removed.length}개를 지웠어요`;
    toast.hidden = false;
    scheduleToastHide();
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toast.hidden = true;
    $('toast-text').textContent = '';
    lastRemoved = [];
  }

  function scheduleToastHide() {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, UNDO_MS);
  }

  // 버튼을 누르려는 동안에는 사라지지 않게 한다.
  for (const type of ['pointerenter', 'focusin']) {
    toast.addEventListener(type, () => clearTimeout(toastTimer));
  }
  for (const type of ['pointerleave', 'focusout']) {
    toast.addEventListener(type, () => {
      if (!toast.hidden) scheduleToastHide();
    });
  }

  $('undo').addEventListener('click', () => {
    const removed = lastRemoved;
    if (removed.length === 0) return;
    hideToast();
    change(removed.map(TodoCore.restoreOp));
    const row = rows.get(removed[0].id);
    (row?.querySelector('[type=checkbox]') ?? newInput).focus();
  });

  // ---- 이전 버전에서 이 브라우저에만 저장했던 할 일 ----
  // 공유 목록에 올리면 모두에게 보이므로 자동으로 옮기지 않고 누를 때만 옮긴다.

  function offerImport() {
    let raw = null;
    try { raw = localStorage.getItem(LEGACY_KEY); } catch { /* 저장소를 쓸 수 없음 */ }
    const legacy = TodoCore.parseLegacy(raw);
    $('import').hidden = legacy.length === 0;
    $('import-text').textContent = `이 브라우저에만 저장된 할 일이 ${legacy.length}개 있어요.`;
    $('import-button').onclick = () => {
      const now = Date.now();
      change(legacy.map((todo, index) => TodoCore.setOp(TodoCore.createId(), {
        text: todo.text, done: todo.done === true, due: '', createdAt: now - index,
      })));
      localStorage.setItem(LEGACY_BACKUP_KEY, raw);
      localStorage.removeItem(LEGACY_KEY);
      $('import').hidden = true;
      newInput.focus();
    };
  }

  // ---- 나머지 이벤트 ----

  $('add-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const text = TodoCore.normalizeText(newInput.value);
    newInput.focus();
    if (!text) return;
    if (currentFilter === 'done') currentFilter = 'all'; // 방금 추가한 항목이 보이도록
    change([TodoCore.setOp(TodoCore.createId(), {
      text, done: false, due: newDue.value, createdAt: Date.now(),
    })]);
    newInput.value = '';
    newDue.value = '';
  });

  for (const button of filterButtons) {
    button.addEventListener('click', () => {
      currentFilter = button.dataset.filter;
      render();
    });
  }

  $('clear-done').addEventListener('click', () => {
    removeWithUndo((todo) => todo.done);
    newInput.focus();
  });

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    readState();
    render();
  });
  window.addEventListener('online', sync);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sync();
  });
  setInterval(() => {
    if (!document.hidden) sync();
  }, POLL_MS);

  newInput.maxLength = TodoCore.MAX_LENGTH;
  readState();
  offerImport();
  render();
  sync();
})();
