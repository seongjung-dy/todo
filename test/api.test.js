const test = require('node:test');
const assert = require('node:assert/strict');
const startFakeRedis = require('./fake-redis.js');
const handler = require('../api/todos.js');

async function call(method, body) {
  const res = { setHeader() {}, end(text) { this.body = text && JSON.parse(text); } };
  await handler({ method, body }, res);
  return res;
}
const set = (id, fields) => ({ type: 'set', id, fields });
const milk = { text: '우유', done: false, due: '2026-12-31', createdAt: 5 };

test('할 일 API', async (t) => {
  const redis = await startFakeRedis();
  t.after(redis.close);

  await t.test('저장한 할 일을 다시 읽는다', async () => {
    await call('POST', { ops: [set('a', milk)] });
    assert.deepEqual((await call('GET')).body.todos, [{ id: 'a', ...milk }]);
  });
  await t.test('서로 다른 필드의 동시 수정이 모두 남는다', async () => {
    await Promise.all([
      call('POST', { ops: [set('a', { done: true })] }),
      call('POST', { ops: [set('a', { text: '두유' })] }),
    ]);
    assert.deepEqual((await call('GET')).body.todos, [{ id: 'a', ...milk, text: '두유', done: true }]);
  });
  await t.test('삭제하면 저장소에도 남지 않는다', async () => {
    assert.deepEqual((await call('POST', { ops: [{ type: 'delete', id: 'a' }] })).body.todos, []);
    assert.equal(redis.hash.size, 0);
  });
  await t.test('잘못된 요청을 거절한다', async () => {
    assert.equal((await call('POST', { ops: 'x' })).statusCode, 400);
    assert.equal((await call('POST', { ops: Array(101).fill({}) })).statusCode, 400);
    assert.equal((await call('POST', undefined)).statusCode, 400);
    assert.equal((await call('DELETE')).statusCode, 405);
    assert.equal((await call('OPTIONS')).statusCode, 204);
  });
  await t.test('저장소 오류는 503으로 알린다', async (st) => {
    st.mock.method(console, 'error', () => {});
    process.env.KV_REST_API_TOKEN = 'wrong';
    assert.equal((await call('GET')).statusCode, 503);
  });
});
