import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const read = (file: string) => JSON.parse(readFileSync(new URL('../examples/' + file, import.meta.url), 'utf8'));

export function operator() {
  const statements = new Map<string, string>();
  const fleet = read('fleet.json');
  const pools = read('site.json').capacity;
  return createServer(async (req, res) => {
    const path = req.url ?? '';
    if (req.method === 'GET' && ['/pools', '/tariffs'].includes(path)) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(path === '/pools' ? pools : read('tariffs.json')));
      return;
    }
    if (req.method === 'GET' && path === '/roaming-invoices/WH-01') {
      res.writeHead(200, { 'Content-Type': 'text/csv' });
      res.end(readFileSync(new URL('../examples/roaming-invoice.csv', import.meta.url), 'utf8'));
      return;
    }
    if (req.method === 'POST' && path === '/lab/pools') {
      try {
        let data = '';
        for await (const chunk of req) data += chunk;
        const value = JSON.parse(data);
        if (!value.id || !value.site || !value.branches || !Array.isArray(value.siteLimit) ||
            !(Date.parse(value.from) < Date.parse(value.to))) return res.writeHead(422).end();
        if (pools.some(row => row.id === value.id)) return res.writeHead(409).end();
        pools.push(value);
        return res.writeHead(201).end();
      } catch {
        res.writeHead(400).end();
        return;
      }
    }
    if (req.method === 'GET' && path.startsWith('/authorizations/')) {
      const token = path.split('/')[2];
      const value = Object.hasOwn(fleet.authorizations, token) ? fleet.authorizations[token] : null;
      res.writeHead(value ? 200 : 404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(value));
      return;
    }
    if (/^\/statements\/[A-Za-z0-9-]+\/[A-Za-z0-9-]+$/.test(path)) {
      if (req.method === 'POST') {
        try {
          let data = '';
          for await (const chunk of req) data += chunk;
          const value = JSON.parse(data);
          if (!Number.isSafeInteger(value.minor) || !value.vehicle || !value.currency || !value.kind ||
              (value.parent && !statements.has(path.slice(0, path.lastIndexOf('/') + 1) + value.parent))) {
            res.writeHead(422).end();
            return;
          }
          const record = JSON.stringify(value);
          if (statements.has(path) && statements.get(path) !== record) {
            res.writeHead(409).end();
            return;
          }
          statements.set(path, record);
          if (req.headers['x-lab-drop'] === '1') req.socket.destroy();
          else res.writeHead(201, { 'Content-Type': 'application/json' }).end(record);
        } catch {
          res.writeHead(400).end();
        }
        return;
      }
      if (req.method === 'GET' && statements.has(path)) {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(statements.get(path));
        return;
      }
    }
    res.writeHead(404).end();
  });
}
