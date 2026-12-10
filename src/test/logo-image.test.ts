import { afterEach, describe, expect, it, vi } from 'vitest';
import { compressLogo, logoDimensions, LOGO_MAX_BYTES } from '@/lib/logo-image';
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe('logo compression', () => {
 it('bounds dimensions without stretching or enlarging', () => {
  expect(logoDimensions(1920, 1440)).toEqual({ width: 1024, height: 768 });
  expect(logoDimensions(100, 200)).toEqual({ width: 100, height: 200 });
 });
 it('rejects invalid files before decoding', async () => {
  await expect(compressLogo(new File(['x'], 'x.txt', { type: 'text/plain' }))).rejects.toThrow('imagem válido');
 });
 it('compresses files larger than the previous 5 MB limit and releases the source URL', async () => {
  const revoke = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:logo-test', revokeObjectURL: revoke });
  vi.stubGlobal('Image', class { naturalWidth = 1920; naturalHeight = 1440; onload: () => void; set src(_value: string) { queueMicrotask(() => this.onload()); } });
  const draw = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw } as any);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['compressed'], { type: 'image/webp' })));
  const result = await compressLogo(new File([new Uint8Array(6 * 1024 * 1024)], 'large.png', { type: 'image/png' }));
  expect(result.type).toBe('image/webp');
  expect(result.size).toBeLessThanOrEqual(LOGO_MAX_BYTES);
  expect(draw).toHaveBeenCalledWith(expect.anything(), 0, 0, 1024, 768);
  expect(revoke).toHaveBeenCalledWith('blob:logo-test');
 });
});
