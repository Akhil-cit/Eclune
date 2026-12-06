import http from 'node:http';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import os from 'node:os';
import type { Duplex } from 'node:stream';
import type { BrowserWindow } from 'electron';

export interface DiscoveredRoom {
  code: string;
  name: string;
  hostName: string;
  platform: 'windows' | 'android';
  hostIp: string;
  port: number;
  participantCount: number;
  lastSeen: number;
}

const SYNC_PORT = 47821;
const DISCOVERY_PORT = 47822;

let httpServer: http.Server | null = null;
let udpBeaconSocket: dgram.Socket | null = null;
let udpListenSocket: dgram.Socket | null = null;
let beaconTimer: ReturnType<typeof setInterval> | null = null;
let cleanupTimer: ReturnType<typeof setInterval> | null = null;

const clients = new Set<Duplex>();
const discoveredRooms = new Map<string, DiscoveredRoom>();

let hostedRoom: {
  code: string;
  name: string;
  hostName: string;
  isPrivate: boolean;
  permissionMode: string;
} | null = null;

function getLocalLanIp(): string {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

function encodeWsFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  if (len < 126) {
    const frame = Buffer.allocUnsafe(2 + len);
    frame[0] = 0x81;
    frame[1] = len;
    payload.copy(frame, 2);
    return frame;
  }
  const frame = Buffer.allocUnsafe(4 + len);
  frame[0] = 0x81;
  frame[1] = 126;
  frame.writeUInt16BE(len, 2);
  payload.copy(frame, 4);
  return frame;
}

function decodeWsFrame(buf: Buffer): string | null {
  if (buf.length < 2) return null;
  const opcode = buf[0] & 0x0f;
  if (opcode === 0x8) return null;
  const masked = (buf[1] & 0x80) !== 0;
  let len = buf[1] & 0x7f;
  let offset = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2);
    offset = 4;
  }
  if (masked) {
    if (buf.length < offset + 4 + len) return null;
    const mask = buf.subarray(offset, offset + 4);
    offset += 4;
    const data = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i++) {
      data[i] = buf[offset + i] ^ mask[i % 4];
    }
    return data.toString('utf8');
  }
  return buf.subarray(offset, offset + len).toString('utf8');
}

function broadcastToClients(msg: object, exclude?: Duplex) {
  const frame = encodeWsFrame(JSON.stringify(msg));
  for (const sock of clients) {
    if (sock !== exclude && !sock.destroyed) {
      sock.write(frame);
    }
  }
}

export function startSyncHost(
  opts: {
    code: string;
    name: string;
    isPrivate: boolean;
    permissionMode: string;
  },
  getWin?: () => BrowserWindow | null
): { ip: string; port: number } {
  stopSyncHost();
  hostedRoom = {
    code: opts.code,
    name: opts.name,
    hostName: os.hostname() || 'Windows PC',
    isPrivate: opts.isPrivate,
    permissionMode: opts.permissionMode,
  };

  httpServer = http.createServer((_req, res) => {
    res.writeHead(200);
    res.end('Eclune Sync');
  });

  httpServer.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto
      .createHash('sha1')
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');

    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '',
        '',
      ].join('\r\n')
    );

    clients.add(socket);

    socket.on('data', (chunk) => {
      const text = decodeWsFrame(chunk);
      if (!text) return;
      try {
        const msg = JSON.parse(text);
        if (msg.type === 'PING') {
          const t1 = performance.now();
          socket.write(
            encodeWsFrame(
              JSON.stringify({
                type: 'PONG',
                t0: msg.t0,
                t1,
                t2: performance.now(),
                seq: msg.seq,
              })
            )
          );
        } else if (msg.type === 'HELLO' && hostedRoom) {
          const participants = [
            {
              id: 'local-host',
              name: hostedRoom.hostName,
              platform: 'windows',
              role: 'host',
              rttMs: 0,
              offsetMs: 0,
              ready: true,
              joinedAt: Date.now(),
            },
            {
              ...msg.participant,
              rttMs: 0,
              offsetMs: 0,
              ready: true,
              joinedAt: Date.now(),
            },
          ];
          socket.write(
            encodeWsFrame(
              JSON.stringify({
                type: 'WELCOME',
                sessionId: hostedRoom.code,
                sessionName: hostedRoom.name,
                hostId: 'local-host',
                permissionMode: hostedRoom.permissionMode,
                participants,
                revision: 1,
              })
            )
          );
          getWin?.()?.webContents.send('sync:participants-updated', participants);
        } else {
          const mode = hostedRoom?.permissionMode ?? 'host-only';
          const isControl =
            msg.type === 'SYNC_PLAY' ||
            msg.type === 'SYNC_PAUSE' ||
            msg.type === 'SYNC_SEEK' ||
            msg.type === 'QUEUE_SYNC';
          if (isControl && mode === 'host-only') {
            socket.write(
              encodeWsFrame(
                JSON.stringify({
                  type: 'ERROR',
                  message: 'Host Only mode: only the host can control playback or queue.',
                })
              )
            );
            return;
          }
          if (isControl && mode === 'queue-requests' && msg.type !== 'QUEUE_SYNC') {
            socket.write(
              encodeWsFrame(
                JSON.stringify({
                  type: 'ERROR',
                  message: 'Queue Requests mode: participants can only request tracks.',
                })
              )
            );
            return;
          }
          getWin?.()?.webContents.send('sync:remote-event', text);
          broadcastToClients(msg, socket);
        }
      } catch {
        // ignore
      }
    });

    socket.on('close', () => clients.delete(socket));
    socket.on('error', () => clients.delete(socket));
  });

  httpServer.on('error', () => {
    // ignore EADDRINUSE
  });
  httpServer.listen(SYNC_PORT, '0.0.0.0');

  udpBeaconSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  udpBeaconSocket.bind(() => {
    udpBeaconSocket?.setBroadcast(true);
  });

  beaconTimer = setInterval(() => {
    if (!hostedRoom || !udpBeaconSocket) return;
    const payload = Buffer.from(
      JSON.stringify({
        type: 'ECLUNE_ROOM_BEACON',
        code: hostedRoom.code,
        name: hostedRoom.name,
        hostName: hostedRoom.hostName,
        platform: 'windows',
        port: SYNC_PORT,
        isPrivate: hostedRoom.isPrivate,
        participantCount: 1 + clients.size,
      })
    );
    udpBeaconSocket.send(payload, 0, payload.length, DISCOVERY_PORT, '255.255.255.255');
  }, 1500);

  return { ip: getLocalLanIp(), port: SYNC_PORT };
}

export function broadcastSyncFromHost(json: string): void {
  let out = json;
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    const monoNow = performance.now();
    if (parsed.type === 'PERMISSION_MODE' && hostedRoom && typeof parsed.mode === 'string') {
      hostedRoom.permissionMode = parsed.mode;
    } else if (parsed.type === 'SYNC_HEARTBEAT') {
      parsed.sessionTimeMs = monoNow;
      out = JSON.stringify(parsed);
    } else if (parsed.type === 'SYNC_PLAY' || parsed.type === 'SYNC_PAUSE' || parsed.type === 'SYNC_SEEK') {
      parsed.effectiveSessionTimeMs = monoNow;
      out = JSON.stringify(parsed);
    }
  } catch {
    // send raw json if unparseable
  }
  const frame = encodeWsFrame(out);
  for (const sock of clients) {
    if (!sock.destroyed) {
      sock.write(frame);
    }
  }
}

export function stopSyncHost(): void {
  if (beaconTimer) {
    clearInterval(beaconTimer);
    beaconTimer = null;
  }
  if (udpBeaconSocket) {
    try {
      udpBeaconSocket.close();
    } catch {
      // ignore
    }
    udpBeaconSocket = null;
  }
  for (const sock of clients) {
    try {
      sock.destroy();
    } catch {
      // ignore
    }
  }
  clients.clear();
  if (httpServer) {
    try {
      httpServer.close();
    } catch {
      // ignore
    }
    httpServer = null;
  }
  hostedRoom = null;
}

export function startSyncDiscovery(getWin: () => BrowserWindow | null): void {
  if (udpListenSocket) return;
  udpListenSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  udpListenSocket.on('message', (msg, rinfo) => {
    try {
      const data = JSON.parse(msg.toString('utf8'));
      if ((data?.type !== 'ECLUNE_ROOM_BEACON' && data?.type !== 'NOCTURNE_ROOM_BEACON') || !data.code) return;
      discoveredRooms.set(String(data.code).toUpperCase(), {
        code: String(data.code).toUpperCase(),
        name: String(data.name || 'Nocturne Session'),
        hostName: String(data.hostName || 'Host'),
        platform: data.platform === 'android' ? 'android' : 'windows',
        hostIp: rinfo.address,
        port: Number(data.port) || SYNC_PORT,
        participantCount: Number(data.participantCount) || 1,
        lastSeen: Date.now(),
      });
      getWin()?.webContents.send('sync:rooms-updated', Array.from(discoveredRooms.values()));
    } catch {
      // ignore
    }
  });
  udpListenSocket.on('error', () => {
    // ignore EADDRINUSE
  });
  udpListenSocket.bind(DISCOVERY_PORT);

  cleanupTimer = setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const [code, room] of discoveredRooms.entries()) {
      if (now - room.lastSeen > 5500) {
        discoveredRooms.delete(code);
        changed = true;
      }
    }
    if (changed) {
      getWin()?.webContents.send('sync:rooms-updated', Array.from(discoveredRooms.values()));
    }
  }, 2000);
}

export function getDiscoveredRooms(): DiscoveredRoom[] {
  return Array.from(discoveredRooms.values());
}
