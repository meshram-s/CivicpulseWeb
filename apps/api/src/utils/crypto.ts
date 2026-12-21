import crypto from 'crypto';

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function generateRandomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateOtpCode(): string {
  return crypto.randomInt(100000, 999999).toString();
}

export function formatTicketNo(year: number, seq: number): string {
  return `CP-${year}-${String(seq).padStart(6, '0')}`;
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}
