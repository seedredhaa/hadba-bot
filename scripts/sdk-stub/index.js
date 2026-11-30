// Minimal stand-in for the platform `sdk` so modules can be loaded locally.
export const db = {};
export const api = new Proxy({}, { get: () => async () => ({}) });
export class InputFile { constructor() {} }
export class BotApiError extends Error {}
export class EndpointError extends Error {}
export const fetch = globalThis.fetch;
