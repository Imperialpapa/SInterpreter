// 이 기기 안의 작은 저장소(IndexedDB). 녹화한 동작과 고쳐 둔 문장을 보관한다. 서버는 없다.
type Table = 'clips' | 'lines';
let opened: Promise<IDBDatabase> | null = null;
const open = () => (opened ??= new Promise<IDBDatabase>((ok, no) => {
  const r = indexedDB.open('sueoro', 1);
  r.onupgradeneeded = () => { for (const t of ['clips', 'lines'] satisfies Table[]) if (!r.result.objectStoreNames.contains(t)) r.result.createObjectStore(t, { keyPath: 'key' }); };
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opened = null; }; ok(r.result); }; r.onerror = () => { opened = null; no(r.error); };
}));
const run = async <T,>(table: Table, mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await open(); return new Promise((ok, no) => { const tx = db.transaction(table, mode), r = ask(tx.objectStore(table)); tx.oncomplete = () => ok(r.result); tx.onerror = tx.onabort = () => no(tx.error ?? r.error); });
};
export const readAll = <T,>(table: Table) => run<T[]>(table, 'readonly', (s) => s.getAll());
export const write = (table: Table, value: { key: string }) => run(table, 'readwrite', (s) => s.put(value));
export const remove = (table: Table, key: string) => run(table, 'readwrite', (s) => s.delete(key));
export const clear = (table: Table) => run(table, 'readwrite', (s) => s.clear());
