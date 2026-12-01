/** A credential mismatch is a completed validation, not an expired caller session. */
export function adminPasswordMismatch(headers: Record<string, string>): Response {
  return new Response(JSON.stringify({ success: false, error: 'Senha de administrador incorreta' }), {
    status: 200,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });
}