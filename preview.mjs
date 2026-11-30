import './build.mjs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from './dist/server/index.js';
const sql = new DatabaseSync(':memory:');
sql.exec(readFileSync('drizzle/0000_studio.sql', 'utf8'));
const DB = { prepare(query) { const statement = sql.prepare(query); return { first: () => statement.get(), bind: (...args) => ({ run: () => ({ meta: statement.run(...args) }) }) }; } };
const portIndex = process.argv.indexOf('--port');
const port = Number(process.env.PORT || (portIndex >= 0 && process.argv[portIndex + 1]) || 3000);
createServer(async (request, response) => {
  const origin = (request.headers['x-forwarded-proto'] || 'http') + '://' + (request.headers['x-forwarded-host'] || request.headers.host);
  const body = request.method === 'POST' ? await Array.fromAsync(request) : undefined;
  const result = await worker.fetch(new Request(origin + request.url, {
    method: request.method,
    headers: { ...request.headers, 'oai-authenticated-user-id': 'local-owner' },
    body: body ? Buffer.concat(body) : undefined,
  }), { DB });
  response.writeHead(result.status, Object.fromEntries(result.headers));
  response.end(Buffer.from(await result.arrayBuffer()));
}).listen(port, '0.0.0.0');
