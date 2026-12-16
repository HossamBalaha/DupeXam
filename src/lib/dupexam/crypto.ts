/** The digests the app needs outside the browser worker: a pure SHA-256 class plus CRC32/FNV-1a. */

/** The module-level message-schedule scratch (Update is synchronous, so one shared 64-word buffer serves every instance — the per-block allocation is gone). */
const scheduleScratch = new Uint32Array(64);

/** The module-level SHA-256 round constants (one construction for the whole session — the per-block literal array is gone). */
const K_TABLE = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);


/** The pure-JS incremental SHA-256 (the main-thread copy — the worker runs its own module copy; keep the two in step through the parity test). */
export class Sha256 {
  // The running state: eight 32-bit words, the 64-byte buffer and its fill.
  private state = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  private buffer = new Uint8Array(64);
  private bufferFill = 0;
  private lengthBytes = 0;

  /** Feed bytes (or a string, encoded as UTF-8) into the hash. */
  Update(data: string | Uint8Array | ArrayBuffer): this {
    // Normalize the input to a byte view.
    let bytes: Uint8Array;
    if (typeof data === "string") {
      bytes = new TextEncoder().encode(data);
    } else if (data instanceof Uint8Array) {
      bytes = data;
    } else {
      bytes = new Uint8Array(data);
    }
    // The total consumed so far.
    this.lengthBytes += bytes.length;
    // Consume the input through the 64-byte buffer.
    let offset = 0;
    while (offset < bytes.length) {
      // The chunk that fits in the buffer.
      const take = Math.min(64 - this.bufferFill, bytes.length - offset);
      this.buffer.set(bytes.subarray(offset, offset + take), this.bufferFill);
      this.bufferFill += take;
      offset += take;
      // A full buffer compresses immediately.
      if (this.bufferFill === 64) {
        this.Compress(this.buffer, 0);
        this.bufferFill = 0;
      }
    }
    return this;
  }

  /** The 32-bit rotate-right. */
  private Rotr(x: number, n: number): number {
    // The rotate composition.
    return (((x >>> n) | (x << (32 - n))) & 0xffffffff) >>> 0;
  }

  /** Compress one 64-byte block starting at the given offset. */
  private Compress(block: Uint8Array, offset: number): void {
    // The round constants (the module-level table).
    const K = K_TABLE;
    // The message schedule (the shared module scratch — one allocation, reused by every block).
    const W = scheduleScratch;
    for (let i = 0; i < 16; i += 1) {
      // The big-endian word load.
      W[i] = ((block[offset + i * 4] << 24) | (block[offset + i * 4 + 1] << 16) | (block[offset + i * 4 + 2] << 8) | block[offset + i * 4 + 3]) & 0xffffffff;
    }
    for (let i = 16; i < 64; i += 1) {
      // The schedule expansion words.
      const w15 = W[i - 15];
      const w2 = W[i - 2];
      const s0 = (this.Rotr(w15, 7) ^ this.Rotr(w15, 18) ^ (w15 >>> 3)) >>> 0;
      const s1 = (this.Rotr(w2, 17) ^ this.Rotr(w2, 19) ^ (w2 >>> 10)) >>> 0;
      W[i] = ((W[i - 16] + s0 + W[i - 7] + s1) & 0xffffffff) >>> 0;
    }
    // The working variables.
    let a = this.state[0];
    let b = this.state[1];
    let c = this.state[2];
    let d = this.state[3];
    let e = this.state[4];
    let f = this.state[5];
    let g = this.state[6];
    let h = this.state[7];
    for (let i = 0; i < 64; i += 1) {
      // The round functions.
      const S1 = this.Rotr(e, 6) ^ this.Rotr(e, 11) ^ this.Rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (((h + S1 + ch) & 0xffffffff) + ((K[i] + W[i]) & 0xffffffff)) & 0xffffffff;
      const S0 = this.Rotr(a, 2) ^ this.Rotr(a, 13) ^ this.Rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) & 0xffffffff;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) & 0xffffffff;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) & 0xffffffff;
    }
    // The state fold.
    this.state[0] = (this.state[0] + a) & 0xffffffff;
    this.state[1] = (this.state[1] + b) & 0xffffffff;
    this.state[2] = (this.state[2] + c) & 0xffffffff;
    this.state[3] = (this.state[3] + d) & 0xffffffff;
    this.state[4] = (this.state[4] + e) & 0xffffffff;
    this.state[5] = (this.state[5] + f) & 0xffffffff;
    this.state[6] = (this.state[6] + g) & 0xffffffff;
    this.state[7] = (this.state[7] + h) & 0xffffffff;
  }

  /** Finish and return the lowercase hex digest. */
  Digest(): string {
    // The bit length (big-endian, last 8 bytes).
    const bits = this.lengthBytes * 8;
    const lenBytes = new Uint8Array(8);
    // The high word.
    let hi = Math.floor(bits / 4294967296);
    // The low word.
    let lo = bits >>> 0;
    for (let i = 3; i >= 0; i -= 1) {
      // The high half bytes.
      lenBytes[i] = hi & 0xff;
      hi = hi >>> 8;
    }
    for (let i = 3; i >= 0; i -= 1) {
      // The low half bytes.
      lenBytes[4 + i] = lo & 0xff;
      lo = lo >>> 8;
    }
    // The pad length: fill to 56 mod 64 then the 8 length bytes.
    const padLen = this.bufferFill < 56 ? 64 - this.bufferFill : 128 - this.bufferFill;
    // The pad block(s): 0x80 then zeros (the final 8 bytes ride separately).
    const pad = new Uint8Array(padLen);
    pad[0] = 0x80;
    // The pad bytes minus the length tail.
    this.Update(pad.subarray(0, padLen - 8));
    this.Update(lenBytes);
    // The hex serialization.
    let out = "";
    for (let i = 0; i < 8; i += 1) {
      out += this.state[i].toString(16).padStart(8, "0");
    }
    return out;
  }
}

/** The CRC32 checksum as an 8-hex string. */
export function Crc32(bytes: Uint8Array): string {
  // The table (built lazily once).
  let table = (Crc32 as unknown as { Table?: Uint32Array }).Table;
  if (!table) {
    table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      // The reflected polynomial row.
      let c = i;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[i] = c;
    }
    (Crc32 as unknown as { Table?: Uint32Array }).Table = table;
  }
  // The running CRC.
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  // The final inversion.
  const final = (crc ^ 0xffffffff) >>> 0;
  return final.toString(16).padStart(8, "0");
}

/** The FNV-1a hash as an 8-hex string. */
export function Fnv1a(bytes: Uint8Array): string {
  // The offset basis and prime.
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    // The 32-bit multiply (imul keeps the precision).
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
