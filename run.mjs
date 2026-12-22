// Fastest phone normalizer: one pass over the input bytes.
//
// Revision note: the first draft split the file into lines and read
// each with regular expressions and a lookup object; it passed the
// public examples but spent most of its time building strings. This
// version scans the raw bytes once, collects each line's digits into a
// reused buffer, validates an extension tail in place when a letter
// or # appears, and writes answers straight into a preallocated output
// buffer. The 46 calling codes are packed into a 1000-entry table
// indexed by the first three digits (a 1-digit code fills 100 slots, a
// 2-digit code 10), so the country lookup is a single array read; the
// packed value carries the code length, trunk flag, Italy flag and a
// bitmask of allowed national lengths. Valid digit runs (after any
// international prefix) are 8 to 14 long, which rejects most invalid
// lines before the lookup.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

// Calling codes from the brief's table, with packed info per code:
// codeLength | trunk<<2 | italy<<3 | (lengthMask<<4), where bit L of
// lengthMask is set when a national number of L digits is allowed.
const CODES = [1, 20, 27, 30, 31, 32, 33, 34, 39, 40, 41, 44, 45, 46, 47, 48,
  49, 51, 52, 55, 56, 60, 61, 64, 65, 66, 81, 82, 84, 86, 90, 91, 92, 94,
  212, 234, 254, 351, 353, 380, 420, 852, 886, 966, 971, 972];
const INFO = [16385, 28678, 8198, 16386, 8198, 12294, 8198, 8194, 64522, 8198,
  8198, 24582, 4098, 14342, 4098, 8194, 64518, 12294, 16386, 49158, 8194,
  28678, 8198, 28678, 4098, 12294, 24582, 28678, 24582, 49158, 16390, 16390,
  24582, 8198, 8199, 20487, 8199, 8195, 14343, 8199, 8195, 4099, 12295, 8199,
  12295, 12295, 12295];
const LOOKUP = new Int32Array(1000);
for (let k = 0; k < CODES.length; k++) {
  const code = CODES[k];
  const span = code < 10 ? 100 : code < 100 ? 10 : 1;
  LOOKUP.fill(INFO[k], code * span, code * span + span);
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inputDir)[0];
const data = readFileSync(inputDir + '/' + name);
const len = data.length;

let out = Buffer.alloc(Math.max(65536, len));
let op = 0;
const digits = new Uint8Array(64);
let dn = 0; // digits collected on this line
let plus = false;
let bad = false;

function finishLine() {
  if (op + 16 > out.length) {
    const bigger = Buffer.alloc(out.length * 2);
    out.copy(bigger);
    out = bigger;
  }
  let start = -1; // index of the calling code, or -1 for INVALID
  let nat = 0; // index where the national number begins
  let codeEnd = 0;
  if (!bad && dn > 0) {
    if (plus) {
      start = 0;
    } else if (dn >= 2 && digits[0] === 0 && digits[1] === 0) {
      start = 2; // 00 prefix
    } else if (dn >= 3 && digits[0] === 0 && digits[1] === 1 && digits[2] === 1) {
      start = 3; // 011 prefix
    } else if (digits[0] !== 0) {
      if (dn === 10 && digits[0] >= 2) {
        // Ten digits with no prefix: a North American national number.
        out[op++] = 43; // +
        out[op++] = 49; // 1
        for (let i = 0; i < 10; i++) out[op++] = digits[i] + 48;
        out[op++] = 10;
        dn = 0; plus = false; bad = false;
        return;
      }
      start = 0;
    }
    if (start >= 0) {
      const rem = dn - start;
      if (rem < 8 || rem > 14) {
        start = -1;
      } else {
        const info = LOOKUP[digits[start] * 100 + digits[start + 1] * 10 + digits[start + 2]];
        if (info === 0) {
          start = -1;
        } else {
          const codeLen = info & 3;
          codeEnd = start + codeLen;
          nat = codeEnd;
          if ((info & 4) !== 0 && digits[nat] === 0) nat++; // drop one trunk 0
          const natLen = dn - nat;
          if (((info >> (4 + natLen)) & 1) === 0) start = -1;
          else if (digits[nat] === 0 && (info & 8) === 0) start = -1; // only Italy keeps 0
          else if (codeLen === 1 && digits[nat] < 2) start = -1; // +1 begins 2-9
        }
      }
    }
  }
  if (start < 0) {
    out[op++] = 73; out[op++] = 78; out[op++] = 86; out[op++] = 65;
    out[op++] = 76; out[op++] = 73; out[op++] = 68; out[op++] = 10;
  } else {
    out[op++] = 43; // +
    for (let i = start; i < codeEnd; i++) out[op++] = digits[i] + 48;
    for (let i = nat; i < dn; i++) out[op++] = digits[i] + 48;
    out[op++] = 10;
  }
  dn = 0; plus = false; bad = false;
}

for (let i = 0; i < len; i++) {
  const c = data[i];
  if (c === 10) { // LF ends the line
    finishLine();
    continue;
  }
  if (bad) continue;
  if (c >= 48 && c <= 57) { // digit
    if (dn < 64) digits[dn] = c - 48;
    dn++;
  } else if (c === 32 || c === 9 || c === 45 || c === 46 || c === 47 || c === 40 || c === 41) {
    // noise: space, tab, hyphen, dot, slash, brackets
  } else if (c === 43) { // +
    if (plus || dn > 0) bad = true;
    else plus = true;
  } else if (c === 13) { // CR only as part of a CR LF line end
    if (i + 1 < len && data[i + 1] !== 10) bad = true;
  } else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 35) {
    // First letter or #: the rest of the line must be an extension.
    let j = i;
    if (c === 35 || (c | 32) === 120) { // # or x
      j++;
    } else if ((c | 32) === 101) { // e: ext, ext. or extension
      if ((data[j + 1] | 32) !== 120 || (data[j + 2] | 32) !== 116) {
        bad = true;
      } else {
        j += 3;
        if ((data[j] | 32) === 101 && (data[j + 1] | 32) === 110 &&
            (data[j + 2] | 32) === 115 && (data[j + 3] | 32) === 105 &&
            (data[j + 4] | 32) === 111 && (data[j + 5] | 32) === 110) {
          j += 6; // extension
        } else if (data[j] === 46) {
          j++; // ext.
        }
      }
    } else {
      bad = true;
    }
    if (!bad) {
      while (data[j] === 32 || data[j] === 9) j++;
      let ext = 0;
      while (data[j] >= 48 && data[j] <= 57) { ext++; j++; }
      if (ext < 1 || ext > 6) {
        bad = true;
      } else {
        while (data[j] === 32 || data[j] === 9) j++;
        if (data[j] === 13) j++;
        if (j < len && data[j] !== 10) bad = true;
      }
    }
    while (i + 1 < len && data[i + 1] !== 10) i++; // skip to the line end
  } else {
    bad = true;
  }
}
if (len > 0 && data[len - 1] !== 10) finishLine();

const outPath = outputDir + '/' + name.slice(0, -2) + 'out';
try {
  writeFileSync(outPath, out.subarray(0, op));
} catch {
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(outPath, out.subarray(0, op));
}
