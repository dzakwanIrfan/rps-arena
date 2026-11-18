import { murmur3x64_128 } from './murmur3.js';

const MASK64 = (1n << 64n) - 1n;
const POSITIVE63 = (1n << 63n) - 1n;
const encoder = new TextEncoder();

// AGS: the IAM revocation list ships revoked tokens as this bloom filter. The layout was measured against the live
// list (2026-11-18): positions come from MurmurHash3 x64_128 of the raw token, combined as
// (h1 + i·h2) with the sign bit cleared, modulo m (the Guava "MURMUR128_MITZ_64" strategy), and bit j lives in
// 64-bit word j >> 6 at position j & 63 (least significant bit first).
export class BloomFilter {
  private constructor(
    private readonly words: bigint[],
    private readonly k: number,
    private readonly m: bigint,
  ) {}

  static fromWords({ bits, k, m }: { bits: readonly bigint[]; k: number; m: number }): BloomFilter {
    if (!Number.isInteger(k) || k < 1 || !Number.isInteger(m) || m < 1 || bits.length * 64 < m) {
      throw new Error('invalid bloom filter parameters');
    }
    return new BloomFilter([...bits], k, BigInt(m));
  }

  static empty(m: number, k: number): BloomFilter {
    return new BloomFilter(new Array<bigint>(Math.ceil(m / 64)).fill(0n), k, BigInt(m));
  }

  private *positions(value: string): Generator<bigint> {
    const [h1, h2] = murmur3x64_128(encoder.encode(value));
    let combined = h1;
    for (let i = 0; i < this.k; i++) {
      yield (combined & POSITIVE63) % this.m;
      combined = (combined + h2) & MASK64;
    }
  }

  // False positives are possible (a valid token is rarely reported as revoked); false negatives are not.
  mightContain(value: string): boolean {
    for (const position of this.positions(value)) {
      const word = this.words[Number(position >> 6n)] ?? 0n;
      if (((word >> (position & 63n)) & 1n) === 0n) return false;
    }
    return true;
  }

  // Used by tests to build filters with the same layout AGS uses.
  add(value: string): void {
    for (const position of this.positions(value)) {
      const index = Number(position >> 6n);
      this.words[index] = (this.words[index] ?? 0n) | (1n << (position & 63n));
    }
  }
}
