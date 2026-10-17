// Pure hex helpers, ported from multitools/front/src/lib/hexUtils.ts
// Only the subset needed by the forwarder patch logic.

export const NTR = 0;
export const TWL = 1;

export function getHexString(byteArray: ArrayLike<number>): string {
  return Array.from(byteArray, (byte) => ("0" + (byte & 0xff).toString(16)).slice(-2)).join("");
}

export function getHexNumber(byteArray: ArrayLike<number>): number {
  return parseInt("0x" + getHexString(byteArray), 16);
}

export function reverseArray<T>(original: ArrayLike<T>): T[] {
  const reversed: T[] = [];
  for (let i = original.length - 1; i >= 0; i--) {
    reversed.push(original[i]);
  }
  return reversed;
}

export function getBytesFromWord(s: string): number[] {
  const encoder = new TextEncoder();
  return Array.from(encoder.encode(s));
}

export function getWordFromHexOneByte(bytes: ArrayLike<number>): string {
  let result = "";
  try {
    for (let i = 0; i < bytes.length; i++) {
      result += String.fromCharCode(parseInt("0x" + getHexString([bytes[i]]), 16));
    }
  } catch {
    // ignore malformed bytes
  }
  return result;
}