const col = () => { const c = new Proxy(function () {}, { get: (t, k) => (k === 'then' ? undefined : () => c), apply: () => c }); return c; };
export const table = (name, cols, cb) => { const t = { ...cols }; if (cb) cb(t); return t; };
export const integer = col, text = col, real = col, blob = col, boolean = col, json = col;
export const index = () => ({ on: () => ({}) }), uniqueIndex = index, sql = () => ({}), eq = () => {};
export default {};
