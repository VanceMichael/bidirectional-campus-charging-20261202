import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const read = (file: string) => JSON.parse(readFileSync(new URL('../examples/' + file, import.meta.url), 'utf8'));

export function operator() {
  const statements = new Map<string, string>();
  const fleet = read('fleet.json');
  const pools = read('site.json').capacity;
  const grid = read('grid-support.json');
  const gridOffers = new Map<string, { offer: unknown; receipts: unknown[] }>();
  return createServer(async (req, res) => {
    const path = req.url ?? '';
    if (req.method === 'GET' && ['/pools', '/tariffs'].includes(path)) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(path === '/pools' ? pools : read('tariffs.json')));
      return;
    }
    if (req.method === 'GET' && path === '/grid/requests') {
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(grid.signals));
    }
    const gridPath = /^\/grid\/offers\/([A-Za-z0-9-]+)(\/receipt)?$/.exec(path);
    if (gridPath) {
      const ref = gridPath[1];
      const existing = gridOffers.get(ref);
      if (req.method === 'GET' && !gridPath[2]) {
        return res.writeHead(existing ? 200 : 404, { 'Content-Type': 'application/json' }).end(JSON.stringify(existing ?? null));
      }
      if (req.method === 'POST') {
        try {
          let data = '';
          for await (const chunk of req) data += chunk;
          const value = JSON.parse(data);
          if (gridPath[2]) {
            if (!existing) return res.writeHead(404).end();
            if (!value.ack || !Number.isSafeInteger(value.acceptedWh) || value.acceptedWh < 0 ||
                !(Date.parse(value.acceptedFrom) < Date.parse(value.acceptedTo))) {
              return res.writeHead(422).end();
            }
            existing.receipts.push(value);
          } else {
            if (!grid.signals.some(signal => signal.notice === value.signal) || !Array.isArray(value.frames)) {
              return res.writeHead(422).end();
            }
            if (existing && JSON.stringify(existing.offer) !== JSON.stringify(value)) return res.writeHead(409).end();
            if (!existing) gridOffers.set(ref, { offer: value, receipts: [] });
          }
          if (req.headers['x-lab-drop'] === '1') return req.socket.destroy();
          return res.writeHead(existing ? 200 : 201).end();
        } catch {
          return res.writeHead(400).end();
        }
      }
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
