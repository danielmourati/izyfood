export type LoginStore = { id: string; name: string; slug: string };
export type LoginSession = { access_token: string; refresh_token: string };
export type VerifiedLogin = { userId: string; store: LoginStore; session: LoginSession; dispose: () => Promise<void> };
export const INVALID_CREDENTIALS = 'E-mail ou senha incorretos. Verifique suas credenciais e tente novamente.';
export const LOGIN_UNAVAILABLE = 'Não foi possível verificar todos os acessos. Tente novamente em alguns instantes.';

/** Never choose from a partial verification, expose unverified stores, or keep probe sessions. */
export async function resolveGeneralLogin(
  candidates: string[],
  verify: (candidate: string) => Promise<VerifiedLogin | null>,
  selectedStore?: string,
) {
  const unique = [...new Set(candidates)];
  if (unique.length > 20) return { success: false as const, error: LOGIN_UNAVAILABLE };
  const verified: VerifiedLogin[] = [];
  let failure = false;
  let index = 0;
  await Promise.all(Array.from({ length: Math.min(2, unique.length) }, async () => {
    while (index < unique.length) {
      const candidate = unique[index++];
      try {
        const result = await verify(candidate);
        if (result) verified.push(result);
      } catch { failure = true; }
    }
  }));
  const byUser = [...new Map(verified.map(v => [v.userId, v])).values()];
  const selected = selectedStore
    ? byUser.filter(v => v.store.id === selectedStore)
    : byUser;
  const winner = !failure && selected.length === 1 ? selected[0] : null;
  const cleanup = await Promise.allSettled(verified.filter(v => v !== winner).map(v => v.dispose()));
  if (failure || cleanup.some(r => r.status === 'rejected')) {
    if (winner) await winner.dispose().catch(() => {});
    return { success: false as const, error: LOGIN_UNAVAILABLE };
  }
  if (winner) return { success: true as const, session: winner.session, store: winner.store };
  if (!selectedStore && byUser.length > 1) {
    return { success: false as const, stores: byUser.map(v => v.store).sort((a, b) => a.name.localeCompare(b.name)) };
  }
  return { success: false as const, error: INVALID_CREDENTIALS };
}
