// 테스트용 Upstash REST 서버. API가 쓰는 명령만 메모리에서 흉내 낸다.
const http = require('node:http');

module.exports = async function startFakeRedis() {
  const hash = new Map();
  const run = ([name, , ...args]) => {
    if (name === 'HSET') for (let i = 0; i < args.length; i += 2) hash.set(args[i], args[i + 1]);
    else if (name === 'HDEL') args.forEach((field) => hash.delete(field));
    else if (name === 'HGETALL') return { result: [...hash].flat() };
    else return { error: `unknown ${name}` };
    return { result: 1 };
  };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const ok = req.url === '/multi-exec' && req.headers.authorization === 'Bearer test';
    res.statusCode = ok ? 200 : 401;
    res.end(JSON.stringify(ok ? JSON.parse(body).map(run) : { error: 'unauthorized' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.KV_REST_API_URL = `http://127.0.0.1:${server.address().port}`;
  process.env.KV_REST_API_TOKEN = 'test';
  return { hash, close: () => { server.closeAllConnections(); server.close(); } };
};
