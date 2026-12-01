'use strict';

const fs = require('fs');
const path = require('path');
const Module = require('module');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const ts = require(path.join(REPO_ROOT, 'node_modules', 'typescript'));

function cloneDoc(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(cloneDoc);
  if (typeof obj.toMillis === 'function') return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) out[k] = cloneDoc(v);
  return out;
}

/**
 * Serializable, transactional in-memory Firestore double for fast,
 * deterministic security & concurrency tests without touching live databases.
 */
class InMemoryFirestore {
  constructor() {
    this.collections = new Map();
    this._txQueue = Promise.resolve();
  }

  _getCol(name) {
    if (!this.collections.has(name)) this.collections.set(name, new Map());
    return this.collections.get(name);
  }

  collection(name) {
    const self = this;
    return {
      doc(id) {
        return {
          _col: name,
          _id: id,
          async get() {
            const data = self._getCol(name).get(id);
            return {
              exists: data !== undefined,
              data: () => (data ? cloneDoc(data) : undefined),
            };
          },
          async set(value, opts) {
            const col = self._getCol(name);
            if (opts && opts.merge && col.has(id)) {
              col.set(id, { ...col.get(id), ...cloneDoc(value) });
            } else {
              col.set(id, cloneDoc(value));
            }
          },
          async delete() {
            self._getCol(name).delete(id);
          },
        };
      },
    };
  }

  runTransaction(fn) {
    const run = async () => {
      const staged = [];
      const tx = {
        get: async (docRef) => docRef.get(),
        set: (docRef, value, opts) =>
          staged.push({ op: 'set', docRef, value: cloneDoc(value), opts }),
        update: (docRef, value) =>
          staged.push({ op: 'update', docRef, value: cloneDoc(value) }),
        delete: (docRef) => staged.push({ op: 'delete', docRef }),
      };

      const result = await fn(tx);
      for (const s of staged) {
        if (s.op === 'set') await s.docRef.set(s.value, s.opts);
        else if (s.op === 'update') await s.docRef.set(s.value, { merge: true });
        else if (s.op === 'delete') await s.docRef.delete();
      }
      return result;
    };

    const next = this._txQueue.then(run, run);
    this._txQueue = next.then(() => undefined, () => undefined);
    return next;
  }
}

function loadTsModule(relPath, injectedModules = {}) {
  const fullPath = path.join(REPO_ROOT, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });

  const mod = new Module(fullPath, module);
  mod.filename = fullPath;
  mod.paths = Module._nodeModulePaths(path.dirname(fullPath));

  const origRequire = mod.require.bind(mod);
  mod.require = (id) => {
    if (Object.prototype.hasOwnProperty.call(injectedModules, id)) {
      return injectedModules[id];
    }
    return origRequire(id);
  };

  mod._compile(transpiled.outputText, fullPath);
  return mod.exports;
}

module.exports = {
  REPO_ROOT,
  InMemoryFirestore,
  loadTsModule,
};
