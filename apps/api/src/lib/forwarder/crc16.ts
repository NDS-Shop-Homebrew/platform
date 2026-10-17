/**
 * Calcule le CRC16-Modbus (polynôme inversé 0xA001, init 0xFFFF)
 * Utilisé par le header et le banner NDS/DSi (cf. GBATEK).
 */
export function crc16(bytes: Uint8Array | Buffer): number {
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let j = 0; j < 8; j++) {
      if (crc & 1) {
        crc = (crc >>> 1) ^ 0xa001;
      } else {
        crc >>>= 1;
      }
    }
  }
  return crc & 0xffff;
}