import assert from 'node:assert/strict';
import { createConnection, type Server } from 'node:net';
import { once } from 'node:events';
import { test } from 'node:test';
import { devices } from '../lab/devices.ts';
import { operator } from '../lab/operator.ts';

async function port(server: Server, after: (fn: () => void) => void) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  after(() => server.close());
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('port');
  return address.port;
}

async function send(target: number, action: string, id: string, input: object) {
  const client = createConnection({ host: '127.0.0.1', port: target });
  await once(client, 'connect');
  client.end(JSON.stringify([2, id, action, input]) + '\n');
  let data = '';
  for await (const chunk of client) data += chunk;
  return data ? JSON.parse(data)[2] : null;
}

test('桩侧受理后可断开并重新查询', async t => {
  const target = await port(devices(), fn => t.after(fn));
  const state = await send(target, 'QueryGun', 'Q1', { gun: 'NEW2' });
  assert.equal(state.plug, 'P-B');
  assert.equal(await send(target, 'Open', 'A1', { gun: 'NEW2', plug: state.plug, session: 'SE-1', dropAfter: true }), null);
  const fresh = await send(target, 'QueryGun', 'Q2', { gun: 'NEW2' });
  assert.equal(fresh.session, 'SE-1');
  assert.equal(fresh.lastRecorded, 'A1');
  const wrong = await send(target, 'Stop', 'A2', { gun: 'NEW2', plug: 'P-A', session: 'SE-1' });
  assert.equal(wrong.accepted, false);
});

test('运营商区分凭据地点并保留实收账项', async t => {
  const target = await port(operator(), fn => t.after(fn));
  const url = 'http://127.0.0.1:' + target;
  const auth = await fetch(url + '/authorizations/ROAM-B').then(r => r.json());
  assert.deepEqual(auth.sites, ['North']);
  const body = JSON.stringify({ vehicle: 'MV-9', currency: 'EUR', minor: 101, kind: 'charge' });
  const result = await fetch(url + '/statements/sidecar/L-30', { method: 'POST', body });
  assert.equal(result.status, 201);
  assert.equal((await fetch(url + '/statements/sidecar/L-30').then(r => r.json())).minor, 101);
});
