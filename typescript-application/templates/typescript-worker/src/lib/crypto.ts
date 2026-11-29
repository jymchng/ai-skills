const encoder = new TextEncoder();

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

/**
 * Compares two secrets without leaking, through timing, how many leading bytes matched.
 * Hashing first gives both sides the same length, so the comparison loop never
 * short-circuits on a length difference. `crypto.subtle` exists in Workers, Node and
 * WinterCG runtimes alike, unlike the Node-only `timingSafeEqual`.
 */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([sha256(a), sha256(b)]);
  let difference = left.length ^ right.length;
  for (let index = 0; index < left.length; index += 1) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return difference === 0;
}
