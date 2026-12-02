import { createServer } from 'node:net';
import { createInterface } from 'node:readline';

export function devices() {
  const received = new Map();
  const guns = new Map([
    ['OLD1', { plug: 'P-A', session: 'S-A', meter: 'ROLL-90', watts: 2400, profile: null }],
    ['NEW2', { plug: 'P-B', session: null, meter: 'N-8', watts: 0, profile: null }],
    ['NEW3', { plug: 'P-C', session: null, meter: 'N-10', watts: 0, profile: null }],
    ['SOUTH1', { plug: null, session: null, meter: 'S-4', watts: 0, profile: null }],
  ]);
  const bidirectional = new Set(['NEW2', 'NEW3']);
  const validWatts = (watts: number, gun: string) => Number.isSafeInteger(watts) && (watts >= 0 || bidirectional.has(gun));
  const journal: Record<string, unknown>[] = [];
  const log = (action: string, value: object) => journal.push({ offset: journal.length + 1, action, ...value });

  return createServer(socket => {
    socket.on('error', () => {});
    createInterface({ input: socket }).on('line', line => {
      let id = '';
      let drop = false;
      let reply: unknown;
      try {
        const [type, requestId, action, value] = JSON.parse(line);
        id = requestId;
        if (type !== 2 || typeof id !== 'string' || !value) throw Error('invalid request');
        const gun = guns.get(value.gun);
        const signature = JSON.stringify([action, value]);
        if (action === 'QueryGun') {
          reply = gun ? { ...gun } : { accepted: false, reason: 'unknown-gun' };
        } else if (action === 'Since') {
          reply = { entries: journal.filter(row => Number(row.offset) > value.offset) };
        } else if (action === 'PingDrop') {
          drop = true;
        } else if (action === 'Feed' && gun) {
          if ('plug' in value && value.plug !== gun.plug) {
            gun.plug = value.plug;
            gun.session = null;
            gun.watts = 0;
            gun.profile = null;
          }
          if ('meter' in value) gun.meter = value.meter;
          log(action, value);
          reply = { accepted: true };
        } else if (received.has(id)) {
          const prior = received.get(id);
          reply = prior.signature === signature ? prior.reply : { accepted: false, reason: 'key-reused' };
        } else {
          if (!gun || !gun.plug || gun.plug !== value.plug) {
            reply = { accepted: false, reason: 'plug-changed' };
          } else if (action === 'Open' && !gun.session && value.session) {
            gun.session = value.session;
            reply = { accepted: true, session: gun.session };
          } else if (action === 'Stop' && gun.session && gun.session === value.session) {
            gun.session = null;
            gun.watts = 0;
            gun.profile = null;
            reply = { accepted: true };
          } else if (action === 'InstallProfile' && value.gun !== 'OLD1' && gun.session && gun.session === value.session &&
              Array.isArray(value.segments) && value.segments.length > 0 && value.segments.every((segment, index) =>
                Date.parse(segment.from) < Date.parse(segment.to) && validWatts(segment.watts, value.gun) &&
                (index === 0 || Date.parse(segment.from) >= Date.parse(value.segments[index - 1].to)))) {
            gun.profile = value.segments;
            reply = { accepted: true, segments: value.segments };
          } else if (action === 'OfferLimit' && gun.session && gun.session === value.session &&
              validWatts(value.watts, value.gun) && typeof value.until === 'string') {
            gun.watts = value.watts;
            gun.profile = null;
            reply = { accepted: true, watts: gun.watts };
          } else {
            reply = { accepted: false, reason: 'session-or-command' };
          }
          received.set(id, { signature, reply });
          if (gun && (reply as { accepted: boolean }).accepted) Object.assign(gun, { lastRecorded: id });
          log(action, { ...value, requestId: id, result: reply });
          drop = value.dropAfter === true;
        }
      } catch {
        reply = { accepted: false, reason: 'frame' };
      }
      if (drop) socket.destroy();
      else socket.write(JSON.stringify([3, id, reply]) + '\n');
    });
  });
}
