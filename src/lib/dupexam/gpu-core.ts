/** The GPU hashing core: a WebGPU batch SHA-256 for the QUICK stage — one dispatch hashes up to 256 sampled file streams at once (one workgroup per file — GPU_BATCH_LIMITS.MaxFiles), the same digest the CPU lanes compute for the identical byte stream. The byte stream staged per file is EXACTLY the CPU quick stream — the decimal size, a colon, then the head/middle/tail windows — so a GPU digest and a CPU digest for the same file are interchangeable (the memo, the digest cache and the pre-removal verification all compare them directly). The pure-JS mirror (MirrorSha256Stream) re-implements the WGSL block schedule and padding so the test suite cross-checks the algorithm against worker-core's Sha256 without a GPU present. */

/** The batch caps: the flush triggers on whichever comes first — 256 staged files, 16 MiB of staged bytes, or 12 ms with anything staged (the tighter caps keep a small-file scan's quick jobs waiting far less per batch — the GPU lane was idle-blocking behind a 25 ms hold with under 128 files staged on typical small-file trees). */
export const GPU_BATCH_LIMITS = { MaxFiles: 256, MaxBytes: 16 * 1024 * 1024, FlushDelayMs: 12 } as const;

/** Stage one file's quick-hash byte stream CPU-side (the decimal size salt + ":" + the sampled windows) — the identical sequence HashQuick feeds the CPU Sha256, so the digests match across paths. The stream length rides out alongside (the caller's per-file offsets are 4-byte aligned by the staging buffer). */
export function StageQuickStream(size: number, head: Uint8Array, middle: Uint8Array, tail: Uint8Array): Uint8Array {
  // The salt (the exact `${file.size}:` bytes the CPU path hashes).
  const salt = new TextEncoder().encode(`${size}:`);
  // The single concatenation (one allocation, the stream the shader hashes end to end).
  const stream = new Uint8Array(salt.length + head.length + middle.length + tail.length);
  stream.set(salt, 0);
  stream.set(head, salt.length);
  stream.set(middle, salt.length + head.length);
  stream.set(tail, salt.length + head.length + middle.length);
  return stream;
}

/** The WGSL source: the per-file SHA-256. Each workgroup takes ONE file — the workgroup reads its descriptor (byte offset + length into the shared data buffer), runs the standard FIPS 180-4 compression over the 64-byte blocks with the explicit final-block padding (the 0x80 terminator, zero fill and the 64-bit bit length), and writes the eight big-endian state words to the output buffer. Big-endian word loads work because every staged stream starts at a 4-byte-aligned offset (the staging buffer pads BETWEEN streams, never inside one — the digest sees the exact message bytes and nothing else). */
export const GPU_SHA256_WGSL = `
struct FileDesc {
  offset: u32,
  length: u32,
};

@group(0) @binding(0) var<storage, read> data: array<u32>;
@group(0) @binding(1) var<storage, read> descs: array<FileDesc>;
@group(0) @binding(2) var<storage, read_write> digests: array<u32>;

const K: array<u32, 64> = array<u32, 64>(
  0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
  0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u, 0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
  0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
  0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
  0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u, 0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
  0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
  0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
  0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u, 0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
);

var<private> W: array<u32, 64>;
var<private> state: array<u32, 8>;

fn readByte(abs: u32) -> u32 {
  let word = data[abs >> 2u];
  return (word >> ((abs & 3u) * 8u)) & 0xFFu;
}

fn readWordBe(abs: u32) -> u32 {
  return (readByte(abs) << 24u) | (readByte(abs + 1u) << 16u) | (readByte(abs + 2u) << 8u) | readByte(abs + 3u);
}

fn rotr(x: u32, n: u32) -> u32 {
  return (x >> n) | (x << (32u - n));
}

fn compress() {
  for (var t = 16u; t < 64u; t = t + 1u) {
    let w15 = W[t - 15u];
    let w2 = W[t - 2u];
    let s0 = rotr(w15, 7u) ^ rotr(w15, 18u) ^ (w15 >> 3u);
    let s1 = rotr(w2, 17u) ^ rotr(w2, 19u) ^ (w2 >> 10u);
    W[t] = W[t - 16u] + s0 + W[t - 7u] + s1;
  }
  var a = state[0]; var b = state[1]; var c = state[2]; var d = state[3];
  var e = state[4]; var f = state[5]; var g = state[6]; var h = state[7];
  for (var t = 0u; t < 64u; t = t + 1u) {
    let S1 = rotr(e, 6u) ^ rotr(e, 11u) ^ rotr(e, 25u);
    let ch = (e & f) ^ (~e & g);
    let temp1 = h + S1 + ch + K[t] + W[t];
    let S0 = rotr(a, 2u) ^ rotr(a, 13u) ^ rotr(a, 22u);
    let maj = (a & b) ^ (a & c) ^ (b & c);
    let temp2 = S0 + maj;
    h = g; g = f; f = e; e = d + temp1; d = c; c = b; b = a; a = temp1 + temp2;
  }
  state[0] = state[0] + a; state[1] = state[1] + b;
  state[2] = state[2] + c; state[3] = state[3] + d;
  state[4] = state[4] + e; state[5] = state[5] + f;
  state[6] = state[6] + g; state[7] = state[7] + h;
}

@compute @workgroup_size(1)
fn main(@builtin(workgroup_id) wg: vec3<u32>) {
  let fileIdx = wg.x;
  if (fileIdx >= arrayLength(&descs)) {
    return;
  }
  let desc = descs[fileIdx];
  state[0] = 0x6a09e667u; state[1] = 0xbb67ae85u; state[2] = 0x3c6ef372u; state[3] = 0xa54ff53au;
  state[4] = 0x510e527fu; state[5] = 0x9b05688cu; state[6] = 0x1f83d9abu; state[7] = 0x5be0cd19u;
  let length = desc.length;
  // The complete interior blocks (everything but the trailing partial block).
  let fullBlocks = length / 64u;
  for (var block = 0u; block < fullBlocks; block = block + 1u) {
    let base = desc.offset + block * 64u;
    for (var t = 0u; t < 16u; t = t + 1u) {
      W[t] = readWordBe(base + t * 4u);
    }
    compress();
  }
  // The padded tail: the partial block (0-63 bytes) + 0x80 + zero fill + the 64-bit bit length.
  let tailLen = length - fullBlocks * 64u;
  let tailOffset = desc.offset + fullBlocks * 64u;
  let tailBlocks = select(2u, 1u, tailLen < 56u);
  for (var block = 0u; block < tailBlocks; block = block + 1u) {
    for (var t = 0u; t < 16u; t = t + 1u) {
      let byteIdx = t * 4u;
      var word = 0u;
      for (var b = 0u; b < 4u; b = b + 1u) {
        let inTail = block * 64u + byteIdx + b;
        var byte = 0u;
        if (inTail < tailLen) {
          byte = readByte(tailOffset + inTail);
        } else if (inTail == tailLen) {
          byte = 0x80u;
        }
        word = word | (byte << (24u - b * 8u));
      }
      W[t] = word;
    }
    // The bit length rides the FINAL padded block's last two words (big-endian 64-bit).
    if (block == tailBlocks - 1u) {
      W[14] = length / 0x20000000u;
      W[15] = (length % 0x20000000u) * 8u;
    }
    compress();
  }
  // The digest words land big-endian-ordered in the output (the hex conversion on the CPU side reads each word's bytes in order).
  let outBase = fileIdx * 8u;
  digests[outBase + 0u] = state[0];
  digests[outBase + 1u] = state[1];
  digests[outBase + 2u] = state[2];
  digests[outBase + 3u] = state[3];
  digests[outBase + 4u] = state[4];
  digests[outBase + 5u] = state[5];
  digests[outBase + 6u] = state[6];
  digests[outBase + 7u] = state[7];
}
`;

/** The SHA-256 round constants (the mirror's own table — a literal copy of the FIPS 180-4 K so the mirror never imports the CPU implementation it is meant to cross-check). */
const MIRROR_K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];

/** The pure-JS MIRROR of the WGSL pass: byte-addressed SHA-256 over a staged stream with the SAME explicit padded-tail-block structure (interior blocks, then 0x80 + zero fill + the 64-bit bit length) — the test suite cross-checks this against worker-core's Sha256 over the identical staged bytes, which pins the algorithm the shader implements (the constants, the schedule, the padding and the big-endian word order) even on machines with no WebGPU at all. */
export function MirrorSha256Stream(stream: Uint8Array): string {
  // The state words (the FIPS 180-4 IV).
  const state = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  // The schedule scratch.
  const W = new Uint32Array(64);
  // One compression over 64 big-endian words (the WGSL compress loop, in JS).
  const compress = (words: Uint32Array) => {
    for (let t = 0; t < 16; t += 1) {
      W[t] = words[t];
    }
    for (let t = 16; t < 64; t += 1) {
      const w15 = W[t - 15];
      const w2 = W[t - 2];
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
    }
    let a = state[0], b = state[1], c = state[2], d = state[3], e = state[4], f = state[5], g = state[6], h = state[7];
    for (let t = 0; t < 64; t += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + MIRROR_K[t] + W[t]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0; d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    state[0] = (state[0] + a) | 0; state[1] = (state[1] + b) | 0; state[2] = (state[2] + c) | 0; state[3] = (state[3] + d) | 0;
    state[4] = (state[4] + e) | 0; state[5] = (state[5] + f) | 0; state[6] = (state[6] + g) | 0; state[7] = (state[7] + h) | 0;
  };
  // The big-endian word reader (the WGSL readWordBe).
  const readWordBe = (abs: number) => (stream[abs] << 24) | (stream[abs + 1] << 16) | (stream[abs + 2] << 8) | stream[abs + 3];
  // The interior blocks.
  const length = stream.length;
  const fullBlocks = Math.floor(length / 64);
  const blockWords = new Uint32Array(16);
  for (let block = 0; block < fullBlocks; block += 1) {
    for (let t = 0; t < 16; t += 1) {
      blockWords[t] = readWordBe(block * 64 + t * 4) | 0;
    }
    compress(blockWords);
  }
  // The padded tail (the WGSL tailBlocks loop).
  const tailLen = length - fullBlocks * 64;
  const tailBlocks = tailLen < 56 ? 1 : 2;
  for (let block = 0; block < tailBlocks; block += 1) {
    for (let t = 0; t < 16; t += 1) {
      let word = 0;
      for (let b = 0; b < 4; b += 1) {
        const inTail = block * 64 + t * 4 + b;
        let byte = 0;
        if (inTail < tailLen) {
          byte = stream[fullBlocks * 64 + inTail];
        } else if (inTail === tailLen) {
          byte = 0x80;
        }
        word |= byte << (24 - b * 8);
      }
      blockWords[t] = word | 0;
    }
    if (block === tailBlocks - 1) {
      const bitsHi = Math.floor(length / 0x20000000);
      const bitsLo = (length % 0x20000000) * 8;
      blockWords[14] = bitsHi | 0;
      blockWords[15] = bitsLo | 0;
    }
    compress(blockWords);
  }
  // The hex digest (each state word, big-endian byte order).
  let out = "";
  for (let i = 0; i < 8; i += 1) {
    out += (state[i] >>> 0).toString(16).padStart(8, "0");
  }
  return out;
}
