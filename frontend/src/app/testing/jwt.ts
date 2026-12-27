/** Test helper: a well-formed (unsigned) access token like the API issues it. */
export function makeJwt(
  overrides: { expiresInSeconds?: number; firstName?: string } = {}
): string {
  const encode = (o: object) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))))
      .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  const payload = {
    sub: '11111111-1111-1111-1111-111111111111',
    email: 'a@b.c',
    firstName: overrides.firstName ?? 'A',
    lastName: 'B',
    role: 'Member',
    exp: Math.floor(Date.now() / 1000) + (overrides.expiresInSeconds ?? 900)
  };
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.sig`;
}

/** Lets pending promise callbacks run. */
export const settle = (): Promise<void> => new Promise(r => setTimeout(r, 0));
