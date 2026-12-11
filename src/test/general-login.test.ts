import { describe, expect, it, vi } from 'vitest';
import { resolveGeneralLogin, INVALID_CREDENTIALS, LOGIN_UNAVAILABLE, type VerifiedLogin } from '../../supabase/functions/general-login/resolve';

const access = (id: string, name = id): VerifiedLogin => ({
  userId: `user-${id}`, store: { id, name, slug: id },
  session: { access_token: `test-access-${id}`, refresh_token: `test-refresh-${id}` },
  dispose: vi.fn().mockResolvedValue(undefined),
});

describe('general login password-based store resolution', () => {
  it('enters directly when the email has one valid store', async () => {
    const a = access('a');
    expect(await resolveGeneralLogin(['a'], async () => a)).toEqual({ success: true, session: a.session, store: a.store });
    expect(a.dispose).not.toHaveBeenCalled();
  });
  it('chooses the only password-valid account among several stores', async () => {
    const b = access('b');
    const result = await resolveGeneralLogin(['a', 'b', 'legacy'], async c => c === 'b' ? b : null);
    expect(result).toEqual({ success: true, session: b.session, store: b.store });
  });
  it('offers only verified stores and revokes every probe without returning a session', async () => {
    const a = access('a'); const b = access('b');
    const result = await resolveGeneralLogin(['a', 'invalid', 'b'], async c => c === 'a' ? a : c === 'b' ? b : null);
    expect(result).toEqual({ success: false, stores: [a.store, b.store] });
    expect(result).not.toHaveProperty('session');
    expect(a.dispose).toHaveBeenCalledOnce(); expect(b.dispose).toHaveBeenCalledOnce();
  });
  it('revalidates the selected store and revokes the other probe', async () => {
    const a = access('a'); const b = access('b'); const verify = vi.fn(async c => c === 'a' ? a : b);
    expect(await resolveGeneralLogin(['a', 'b'], verify, 'b')).toEqual({ success: true, session: b.session, store: b.store });
    expect(verify).toHaveBeenCalledWith('b'); expect(a.dispose).toHaveBeenCalledOnce(); expect(b.dispose).not.toHaveBeenCalled();
  });
  it('refuses an altered or unauthorized store selection', async () => {
    const a = access('a');
    expect(await resolveGeneralLogin(['a'], async () => a, 'forged')).toEqual({ success: false, error: INVALID_CREDENTIALS });
    expect(a.dispose).toHaveBeenCalledOnce();
  });
  it('refuses a selected account when its password no longer validates', async () => {
    expect(await resolveGeneralLogin(['a'], async () => null, 'a')).toEqual({ success: false, error: INVALID_CREDENTIALS });
  });
  it('reveals neither stores nor sessions for an incorrect password or unknown email', async () => {
    expect(await resolveGeneralLogin(['unknown'], async () => null)).toEqual({ success: false, error: INVALID_CREDENTIALS });
  });
  it('cannot select a store rejected by the authorization verifier, including inactive stores', async () => {
    expect(await resolveGeneralLogin(['inactive'], async () => null, 'inactive')).toEqual({ success: false, error: INVALID_CREDENTIALS });
  });
  it('keeps Super Admin direct login', async () => {
    const a = access('superadmin'); a.store.slug = '';
    expect(await resolveGeneralLogin(['legacy'], async () => a)).toEqual({ success: true, session: a.session, store: a.store });
  });
  it('does not choose from incomplete verification when one service request fails', async () => {
    const a = access('a');
    expect(await resolveGeneralLogin(['a', 'broken'], async c => { if (c === 'broken') throw Error('service'); return a; }))
      .toEqual({ success: false, error: LOGIN_UNAVAILABLE });
    expect(a.dispose).toHaveBeenCalledOnce();
  });
  it('never delivers a winner if another probe cannot be revoked', async () => {
    const a = access('a'); const b = access('b'); a.dispose = vi.fn().mockRejectedValue(Error('cleanup'));
    expect(await resolveGeneralLogin(['a', 'b'], async c => c === 'a' ? a : b, 'b')).toEqual({ success: false, error: LOGIN_UNAVAILABLE });
    expect(b.dispose).toHaveBeenCalledOnce();
  });
  it('bounds candidate checks without performing partial authentication', async () => {
    const verify = vi.fn();
    expect(await resolveGeneralLogin(Array.from({ length: 21 }, (_, i) => String(i)), verify)).toEqual({ success: false, error: LOGIN_UNAVAILABLE });
    expect(verify).not.toHaveBeenCalled();
  });
  it('checks a duplicate candidate only once', async () => {
    const verify = vi.fn(async () => access('a'));
    expect((await resolveGeneralLogin(['a', 'a'], verify)).success).toBe(true);
    expect(verify).toHaveBeenCalledOnce();
  });
});
