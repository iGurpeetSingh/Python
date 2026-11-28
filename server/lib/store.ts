type RedisValue = string | number | null;
export async function redis(command: Array<string | number>): Promise<any> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Account storage is not configured.');
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(5000),
  });
  const result = await response.json() as any;
  if (!response.ok || result.error) throw new Error(result.error || 'Storage request failed.');
  return result.result as RedisValue;
}
export async function getJson<T>(key: string): Promise<T | null> {
  const value = await redis(['GET', key]);
  if (typeof value !== 'string') return null;
  try { return JSON.parse(value) as T; } catch { return null; }
}
export async function setJson(key: string, value: unknown): Promise<void> {
  await redis(['SET', key, JSON.stringify(value)]);
}
export async function addToSet(key: string, value: string): Promise<void> {
  await redis(['SADD', key, value]);
}
export async function getSet(key: string): Promise<string[]> {
  const value = await redis(['SMEMBERS', key]);
  return Array.isArray(value) ? value.map(String) : [];
}

/**
 * Replace a JSON record only when it still matches the version just read.
 * This prevents a concurrent password reset from being overwritten by a
 * stale login or password-change request.
 */
export async function compareAndSetJson<T>(key: string, expected: T, next: unknown): Promise<boolean> {
  const expectedJson = JSON.stringify(expected);
  const nextJson = JSON.stringify(next);
  if (expectedJson === undefined || nextJson === undefined) {
    throw new Error('Account update could not be serialized.');
  }
  const script = [
    "if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end",
    "redis.call('SET', KEYS[1], ARGV[2])",
    "return 1",
  ].join('\\n');
  const result = await redis(['EVAL', script, 1, key, expectedJson, nextJson]);
  return Number(result) === 1;
}
