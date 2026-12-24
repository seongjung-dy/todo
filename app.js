(() => {
  const STORAGE_KEY = 'todo-app';
  const BACKUP_KEY = 'todo-app:backup';
  const UNDO_MS = 6000;

  const $ = (id) => document.getElementById(id);
  const list = $('list');
  const newInput = $('new-todo');
  const toast = $('toast');
  const filterButtons = [...document.querySelectorAll('[data-filter]')];

  const EMPTY_MESSAGES = {
    all: '아직 적어 둔 일이 없어요. 위 칸에 첫 할 일을 적어 보세요.',
    active: '남은 일이 없어요.',
    done: '아직 완료한 일이 없어요.',
  };

  let todos = [];
  let currentFilter = 'all';
  let lastRemoved = null;
  let toastTimer;
  const rows = new Map(); // id → <li>. 다시 그려도 포커스가 유지되도록 요소를 재사용한다.

  // ---- 저장 ----

  function showNotice(message) {
    $('notice').textContent = message;
    $('notice').hidden = !message;
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const result = TodoCore.parse(raw);
      if (result.damaged) {
        localStorage.setItem(BACKUP_KEY, raw);
        showNotice('저장된 목록 일부를 읽지 못했어요. 원본은 브라우저 저장소의 "todo-app:backup"에 남겨 두었어요.');
      }
      todos = result.todos;
    } catch {
      showNotice('이 브라우저에서는 목록을 저장할 수 없어요. 창을 닫으면 내용이 사라져요.');
    }
  }

  function update(nextTodos) {
    todos = nextTodos;
    try {
      localStorage.setItem(STORAGE_KEY, TodoCore.serialize(todos));
    } catch {
      showNotice('목록을 저장하지 못했어요. 창을 닫으면 방금 바꾼 내용이 사라져요.');
    }
    render();
  }

  // ---- 화면 ----

  function render() {
    const counts = TodoCore.count(todos);
    const visible = TodoCore.filter(todos, currentFilter);

    $('today').textContent = new Intl.DateTimeFormat('ko-KR', {
      month: 'long', day: 'numeric', weekday: 'long',
    }).format(new Date());

    const headline =
      counts.all === 0 ? '무엇부터 할까요?'
      : counts.active === 0 ? '모두 끝냈어요'
      : `${counts.active}개 남았어요`;
    // 같은 내용을 다시 쓰면 스크린 리더가 반복해서 읽을 수 있다.
    if ($('headline').textContent !== headline) $('headline').textContent = headline;

    for (const button of filterButtons) {
      const name = button.dataset.filter;
      button.setAttribute('aria-pressed', String(name === currentFilter));
      button.querySelector('span').textContent = counts[name];
    }
    $('clear-done').hidden = counts.done === 0;
    $('empty').hidden = visible.length > 0;
    $('empty').textContent = EMPTY_MESSAGES[currentFilter];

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
      row.querySelector('.item-text').textContent = todo.text;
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
        update(TodoCore.setDone(todos, id, checkbox.checked)));
    });
    row.querySelector('.edit').addEventListener('click', () => startEdit(id, row));
    row.querySelector('.delete').addEventListener('click', () =>
      changeKeepingFocus(id, '.delete', () => removeWithUndo(TodoCore.remove(todos, id))));
    rows.set(id, row);
    return row;
  }

  // 조작한 항목이 화면에서 사라지면, 그 자리에 온 항목의 같은 버튼으로 포커스를 옮긴다.
  function changeKeepingFocus(id, selector, change) {
    const index = [...list.children].indexOf(rows.get(id));
    change();
    if (rows.has(id)) return;
    const neighbor = list.children[Math.min(index, list.children.length - 1)];
    (neighbor?.querySelector(selector) ?? newInput).focus();
  }

  function startEdit(id, row) {
    const form = $('edit-template').content.firstElementChild.cloneNode(true);
    const input = form.querySelector('input');
    input.maxLength = TodoCore.MAX_LENGTH;
    input.value = todos.find((todo) => todo.id === id).text;

    let finished = false; // form을 제거할 때 focusout이 또 발생하므로 한 번만 처리한다.
    const finish = ({ save, refocus }) => {
      if (finished) return;
      finished = true;
      const text = input.value;
      form.remove();
      row.classList.remove('is-editing');
      if (save) update(TodoCore.edit(todos, id, text));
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

  function removeWithUndo({ todos: remaining, removed }) {
    if (removed.length === 0) return;
    lastRemoved = removed;
    update(remaining);
    $('toast-text').textContent =
      removed.length === 1 ? '할 일을 지웠어요' : `할 일 ${removed.length}개를 지웠어요`;
    toast.hidden = false;
    scheduleToastHide();
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toast.hidden = true;
    $('toast-text').textContent = '';
    lastRemoved = null;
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
    if (!lastRemoved) return;
    const removed = lastRemoved;
    hideToast();
    update(TodoCore.restore(todos, removed));
    const row = rows.get(removed[0].todo.id);
    (row?.querySelector('[type=checkbox]') ?? newInput).focus();
  });

  // ---- 나머지 이벤트 ----

  $('add-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const next = TodoCore.add(todos, newInput.value);
    newInput.value = '';
    newInput.focus();
    if (next === todos) return;
    if (currentFilter === 'done') currentFilter = 'all'; // 방금 추가한 항목이 보이도록
    update(next);
  });

  for (const button of filterButtons) {
    button.addEventListener('click', () => {
      currentFilter = button.dataset.filter;
      render();
    });
  }

  $('clear-done').addEventListener('click', () => {
    removeWithUndo(TodoCore.clearDone(todos));
    newInput.focus();
  });

  // 다른 탭에서 바꾼 내용을 반영한다. key가 null이면 저장소 전체가 비워진 것이다.
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    load();
    render();
  });

  // 자정을 넘겨 다시 열어 본 경우 날짜를 갱신한다.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) render();
  });

  newInput.maxLength = TodoCore.MAX_LENGTH;
  load();
  render();
})();
