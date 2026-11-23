export const THUMB_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif']);
export async function loadSharp() { try { return await import('sharp'); } catch { return null; } }
export function createImaging() { return { thumbnail: async () => ({ path: null, fallback: 'sharp_unavailable' }) }; }
