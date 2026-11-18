import { describe, expect, it } from 'vitest';
import { BloomFilter } from './bloomFilter.js';
import { murmur3x64_128 } from './murmur3.js';

const hex = (text: string) =>
  murmur3x64_128(new TextEncoder().encode(text))
    .map((h) => h.toString(16).padStart(16, '0'))
    .join('');

describe('murmur3x64_128', () => {
  it.each([
    ['', '00000000000000000000000000000000'],
    ['The quick brown fox jumps over the lazy dog', 'e34bbc7bbc071b6c7a433ca9c49a9347'],
  ])('matches the reference vector for %j', (input, expected) => {
    expect(hex(input)).toBe(expected);
  });

  it('covers every tail length (0 to 15 trailing bytes) without throwing', () => {
    for (let n = 0; n <= 33; n++) expect(hex('x'.repeat(n))).toHaveLength(32);
  });
});

describe('BloomFilter', () => {
  it('reports added values and rejects others', () => {
    const filter = BloomFilter.empty(4096, 13);
    filter.add('revoked.jwt.token');
    expect(filter.mightContain('revoked.jwt.token')).toBe(true);
    expect(filter.mightContain('another.jwt.token')).toBe(false);
  });

  it('round-trips through the word layout AGS sends', () => {
    const source = BloomFilter.empty(1024, 7);
    source.add('a');
    source.add('b');
    const words = (source as unknown as { words: bigint[] }).words;
    const copy = BloomFilter.fromWords({ bits: words, k: 7, m: 1024 });
    expect(copy.mightContain('a') && copy.mightContain('b')).toBe(true);
    expect(copy.mightContain('c')).toBe(false);
  });

  it('refuses parameters that do not fit the bits', () => {
    expect(() => BloomFilter.fromWords({ bits: [0n], k: 3, m: 65 })).toThrow('invalid bloom filter parameters');
    expect(() => BloomFilter.fromWords({ bits: [0n], k: 0, m: 64 })).toThrow('invalid bloom filter parameters');
  });
});
