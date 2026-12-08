import { createServer } from 'node:http';
import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { api } from './worker.js';
import { catalogItemParameters, insertCatalogItem, parseWorkspace } from './workspace.js';

export function openLocalDatabase(databasePath = resolve('.data/studio.sqlite'), catalog = []) {
  if (databasePath !== ':memory:') mkdirSync(dirname(databasePath), { recursive: true });
  const sqlite = new DatabaseSync(databasePath);
  sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  if (!sqlite.prepare("SELECT name FROM sqlite_master WHERE name = 'services'").get()) {
    sqlite.exec(readFileSync(new URL('../migrations/0001_studio.sql', import.meta.url), 'utf8'));
  }
  if (catalog.length) {
    const insert = sqlite.prepare(insertCatalogItem);
    sqlite.exec('BEGIN');
    try {
      for (const item of catalog) insert.run(...catalogItemParameters(item));
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      sqlite.close();
      throw error;
    }
  }
  const db = {
    prepare(sql) {
      return { bind(...parameters) {
        const statement = sqlite.prepare(sql);
        return {
          all: async () => ({ results: statement.all(...parameters) }),
          first: async () => statement.get(...parameters),
          run: async () => ({ meta: { changes: statement.run(...parameters).changes } }),
        };
      } };
    },
  };
  return { db, close: () => sqlite.close() };
}

export function createStudioServer(databasePath, workspace = parseWorkspace()) {
  const database = openLocalDatabase(databasePath, workspace.catalog);
  const assets = {
    '/': ['index.html', 'text/html'],
    '/app.js': ['app.js', 'text/javascript'],
    '/style.css': ['style.css', 'text/css'],
    '/app-logo.png': ['app-logo.png', 'image/png'],
    '/favicon.png': ['favicon.png', 'image/png'],
  };
  const server = createServer(async (incoming, outgoing) => {
    try {
      const url = new URL(incoming.url, 'http://' + incoming.headers.host);
      let response;
      if (url.pathname.startsWith('/api/')) {
        const body = ['GET', 'HEAD'].includes(incoming.method) ? undefined : Readable.toWeb(incoming);
        const request = new Request(url, { method: incoming.method, headers: incoming.headers, body, duplex: 'half' });
        response = await api(request, database.db, workspace.profile);
      } else if (Object.hasOwn(assets, url.pathname)) {
        const [file, type] = assets[url.pathname];
        const asset = new URL('../public/' + file, import.meta.url);
        response = existsSync(asset)
          ? new Response(readFileSync(asset), { headers: {
            'content-type': type.startsWith('text/') ? type + '; charset=utf-8' : type,
            'cache-control': 'no-store',
          } })
          : new Response('Not found', { status: 404 });
      } else response = new Response('Not found', { status: 404 });
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error(error);
      outgoing.writeHead(500).end('Unexpected error');
    }
  });
  server.on('close', database.close);
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env.STUDIO_PORT ?? 4173);
  const settingsFile = resolve('.data/workspace.json');
  const workspace = parseWorkspace(existsSync(settingsFile) ? readFileSync(settingsFile, 'utf8') : undefined);
  createStudioServer(process.env.STUDIO_DB_PATH, workspace).listen(port, '127.0.0.1', () => {
    console.log('Order Manager is running at http://127.0.0.1:' + port);
  });
}
