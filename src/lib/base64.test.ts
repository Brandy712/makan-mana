import { base64ToBytes } from './base64';

const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);

describe('base64ToBytes', () => {
  it('decodes text, with and without padding', () => {
    expect(text(base64ToBytes('TWFrYW4gTWFuYQ=='))).toBe('Makan Mana');
    expect(text(base64ToBytes('TWFr'))).toBe('Mak');
    expect(text(base64ToBytes('TWE='))).toBe('Ma');
  });

  it('decodes the first bytes of a real JPEG', () => {
    // Every JPEG starts with the bytes FF D8 FF
    expect(Array.from(base64ToBytes('/9j/4AAQ'))).toEqual([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  });

  it('ignores a data: prefix and line breaks', () => {
    expect(text(base64ToBytes('data:image/jpeg;base64,TWFr\nYW4='))).toBe('Makan');
  });

  it('returns nothing for empty input', () => {
    expect(base64ToBytes('')).toHaveLength(0);
  });
});
