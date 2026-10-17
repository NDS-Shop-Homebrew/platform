// Read-only NDS ROM parser (Buffer-based port of NDSFile).
// Reads binary header/banner properties straight from a Node Buffer.

import { NTR, TWL, getHexNumber, reverseArray } from "./hexUtils.js";

export interface ParsedNDS {
  buffer: Buffer;
  getBytes: (start: number, end: number) => number[];
  getBannerLocation: () => number;
  getCardMode: () => number;
  getBannerIconBytes: () => number[];
  getJapaneseNameBytes: () => number[];
  getEnglishNameBytes: () => number[];
}

export function parseNDS(buffer: Buffer): ParsedNDS {
  const getBytes = (start: number, end: number): number[] =>
    Array.from(buffer.subarray(start, end));

  const getBannerLocation = (): number => {
    const result = getBytes(0x68, 0x6c);
    return getHexNumber(reverseArray(result));
  };

  const getCardMode = (): number => {
    const b = buffer[0x12];
    if (b === 0) return NTR;
    if (b === 2 || b === 3) return TWL;
    return 0;
  };

  const getBannerIconBytes = (): number[] => {
    const location = getBannerLocation();
    const mode = getCardMode();
    if (mode === NTR) return getBytes(location, location + 0x840);
    if (mode === TWL) return getBytes(location, location + 0x23c0);
    return [];
  };

  const getJapaneseNameBytes = (): number[] => {
    const bl = getBannerLocation();
    return getBytes(bl + 0x240, bl + 0x340);
  };

  const getEnglishNameBytes = (): number[] => {
    const bl = getBannerLocation();
    return getBytes(bl + 0x340, bl + 0x440);
  };

  return {
    buffer,
    getBytes,
    getBannerLocation,
    getCardMode,
    getBannerIconBytes,
    getJapaneseNameBytes,
    getEnglishNameBytes,
  };
}
