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

test('实测双向桩可登记反送功率，配电台可独立部分接纳', async t => {
  const devicePort = await port(devices(), fn => t.after(fn));
  const httpPort = await port(operator(), fn => t.after(fn));
  const url = 'http://127.0.0.1:' + httpPort;
  const gun = { gun: 'NEW2', plug: 'P-B', session: 'EXPORT-3' };
  assert.equal((await send(devicePort, 'Open', 'XP-0', gun)).accepted, true);
  assert.equal((await send(devicePort, 'OfferLimit', 'XP-1', {
    ...gun, watts: -1800, until: '2026-11-26T07:10:00Z',
  })).accepted, true);
  const [request] = await fetch(url + '/grid/requests').then(r => r.json());
  const path = url + '/grid/offers/XP-1';
  const offered = { signal: request.notice, frames: [{ frame: 'F3', from: request.start, to: request.end, wattHours: 900 }] };
  assert.equal((await fetch(path, { method: 'POST', body: JSON.stringify(offered) })).status, 201);
  assert.deepEqual((await fetch(path).then(r => r.json())).receipts, []);
  const partial = { ack: 'GA-11', acceptedFrom: request.start, acceptedTo: '2026-11-26T07:10:00Z', acceptedWh: 250 };
  assert.equal((await fetch(path + '/receipt', { method: 'POST', body: JSON.stringify(partial) })).status, 200);
  assert.deepEqual((await fetch(path).then(r => r.json())).receipts, [partial]);
});
