// 모두가 함께 쓰는 할 일 목록 API. 로그인이 없으므로 주소를 아는 누구나 읽고 쓸 수 있다.
//   GET  → { todos }
//   POST { ops } → 변경을 적용한 뒤 { todos }
//
// Redis 해시 하나에 "<id>:<필드>"로 저장한다. 필드마다 따로 쓰기 때문에
// 한 사람이 완료 표시를 하고 다른 사람이 내용을 고쳐도 둘 다 남는다.
const TodoCore = require('../todo-core.js');

const KEY = 'todos';
const FIELDS = ['text', 'done', 'due', 'createdAt'];
const MAX_OPS = 100;

const encode = (value) => (typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
const decode = {
  text: String,
  done: (value) => String(value) === '1',
  due: String,
  createdAt: Number,
};

function toCommand(op) {
  if (op.type === 'delete') return ['HDEL', KEY, ...FIELDS.map((name) => `${op.id}:${name}`)];
  return ['HSET', KEY, ...Object.entries(op.fields)
    .flatMap(([name, value]) => [`${op.id}:${name}`, encode(value)])];
}

function fromHash(flat) {
  const items = new Map();
  for (let i = 0; i < flat.length; i += 2) {
    const [id, name] = flat[i].split(':');
    if (!items.has(id)) items.set(id, { id });
    items.get(id)[name] = decode[name](flat[i + 1]);
  }
  return TodoCore.toList(items.values());
}

async function redis(commands) {
  const response = await fetch(`${process.env.KV_REST_API_URL}/multi-exec`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}` },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(8000),
  });
  const results = await response.json();
  const error = results.error ?? (Array.isArray(results) && results.find((r) => r.error)?.error);
  if (!response.ok || error) throw new Error(`Redis ${response.status}: ${error}`);
  return results.map((r) => r.result);
}

module.exports = async (req, res) => {
  const send = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(body && JSON.stringify(body));
  };
  // GitHub Pages 등 다른 주소에서 연 앱도 같은 목록을 쓴다.
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return send(204);
  if (req.method !== 'GET' && req.method !== 'POST') return send(405, { error: 'method' });

  let ops = [];
  if (req.method === 'POST') {
    try {
      ops = req.body.ops; // JSON이 잘못되면 Vercel의 req.body 접근이 예외를 던진다.
    } catch {
      return send(400, { error: 'json' });
    }
    if (!Array.isArray(ops) || ops.length > MAX_OPS) return send(400, { error: 'ops' });
  }

  try {
    const commands = ops.map(TodoCore.cleanOp).filter(Boolean).map(toCommand);
    const results = await redis([...commands, ['HGETALL', KEY]]);
    return send(200, { todos: fromHash(results.at(-1)) });
  } catch (error) {
    console.error(error);
    return send(503, { error: 'storage' });
  }
};
