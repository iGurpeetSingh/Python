const OWNER_ID_ENV = 'NIXORA_OWNER_USER_ID';

export function getNixoraOwnerId(): string {
  return String(process.env[OWNER_ID_ENV] || '').trim();
}

export function isNixoraOwner(userId: string | null | undefined): boolean {
  const ownerId = getNixoraOwnerId();
  return Boolean(ownerId && userId && userId === ownerId);
}
