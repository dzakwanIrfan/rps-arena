// MurmurHash3 x64_128 (Austin Appleby's reference algorithm), with BigInt for exact unsigned 64-bit arithmetic.
// Used by the IAM revocation-list bloom filter; returns the two 64-bit halves [h1, h2].

const MASK64 = (1n << 64n) - 1n;
const C1 = 0x87c37b91114253d5n;
const C2 = 0x4cf5ad432745937fn;

const rotl = (x: bigint, r: bigint): bigint => ((x << r) | (x >> (64n - r))) & MASK64;
const mul = (a: bigint, b: bigint): bigint => (a * b) & MASK64;
const add = (a: bigint, b: bigint): bigint => (a + b) & MASK64;

function fmix(k: bigint): bigint {
  k ^= k >> 33n;
  k = mul(k, 0xff51afd7ed558ccdn);
  k ^= k >> 33n;
  k = mul(k, 0xc4ceb9fe1a85ec53n);
  return k ^ (k >> 33n);
}

// Little-endian read of `length` bytes (≤ 8) starting at `offset`.
function readLE(bytes: Uint8Array, offset: number, length: number): bigint {
  let value = 0n;
  for (let i = length - 1; i >= 0; i--) value = (value << 8n) | BigInt(bytes[offset + i] ?? 0);
  return value;
}

const mixK1 = (k1: bigint): bigint => mul(rotl(mul(k1, C1), 31n), C2);
const mixK2 = (k2: bigint): bigint => mul(rotl(mul(k2, C2), 33n), C1);

export function murmur3x64_128(bytes: Uint8Array, seed = 0n): [bigint, bigint] {
  let h1 = seed & MASK64;
  let h2 = seed & MASK64;
  const blocks = Math.floor(bytes.length / 16);

  for (let i = 0; i < blocks; i++) {
    h1 ^= mixK1(readLE(bytes, i * 16, 8));
    h1 = add(mul(add(rotl(h1, 27n), h2), 5n), 0x52dce729n);
    h2 ^= mixK2(readLE(bytes, i * 16 + 8, 8));
    h2 = add(mul(add(rotl(h2, 31n), h1), 5n), 0x38495ab5n);
  }

  const tail = blocks * 16;
  const rest = bytes.length & 15;
  if (rest > 8) h2 ^= mixK2(readLE(bytes, tail + 8, rest - 8));
  if (rest > 0) h1 ^= mixK1(readLE(bytes, tail, Math.min(rest, 8)));

  const length = BigInt(bytes.length);
  h1 ^= length;
  h2 ^= length;
  h1 = add(h1, h2);
  h2 = add(h2, h1);
  h1 = fmix(h1);
  h2 = fmix(h2);
  h1 = add(h1, h2);
  h2 = add(h2, h1);
  return [h1, h2];
}
