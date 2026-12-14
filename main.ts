// Top-10 word frequency, least CPU.
//
// One pass over the raw bytes. Words are maximal runs of a-z; every other
// byte is a separator. While scanning a word we fold its bytes into a
// 32-bit hash (xor then multiply by the golden-ratio constant, which
// avalanches well enough that the low bits can index the table directly).
// Counts live in a custom open-addressing hash table over typed arrays:
// each slot stores the word's start offset and length in the input buffer,
// its hash, and its count. No string is allocated per word; a probe hit is
// confirmed by comparing the actual bytes, so hash collisions between
// different words can never merge their counts. The table doubles (rehashing
// from the stored hashes) whenever it passes 70% load. Occupied slot indices
// are remembered so the final top-10 selection only visits distinct words.
//
// Selection keeps the best ten slots sorted by count descending, then word
// ascending in byte order (a word that prefixes another comes first, which
// the length tiebreak in cmpWord gives). A candidate only enters when it
// beats the current tenth place, so ties at the cutoff resolve correctly.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

// Input: the only file in /input, answer to /output/<id>.out. When /input
// does not exist (local sample check), fall back to stdin/stdout.
const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
let inName = null;
try {
  const names = readdirSync(inDir);
  for (const name of names) {
    if (name.endsWith('.in')) { inName = name; break; }
  }
  if (inName === null && names.length > 0) inName = names[0];
} catch {
  inName = null;
}
const buf = inName === null ? readFileSync(0) : readFileSync(inDir + '/' + inName);
const n = buf.length;

// Table sized from the input: distinct words are at most a fraction of the
// byte count, and growth handles the many-distinct case.
let cap = 8192;
while (cap < (n >> 5) && cap < 262144) cap <<= 1;
let mask = cap - 1;
let starts = new Int32Array(cap);
let lens = new Int32Array(cap);
let counts = new Int32Array(cap);
let hashes = new Int32Array(cap);
let distinct = 0;
const occupied = [];

function grow() {
  const oldStarts = starts, oldLens = lens, oldCounts = counts, oldHashes = hashes;
  cap <<= 1;
  mask = cap - 1;
  starts = new Int32Array(cap);
  lens = new Int32Array(cap);
  counts = new Int32Array(cap);
  hashes = new Int32Array(cap);
  occupied.length = 0;
  for (let i = 0; i < oldCounts.length; i++) {
    const cnt = oldCounts[i];
    if (cnt !== 0) {
      let slot = oldHashes[i] & mask;
      while (counts[slot] !== 0) slot = (slot + 1) & mask;
      starts[slot] = oldStarts[i];
      lens[slot] = oldLens[i];
      counts[slot] = cnt;
      hashes[slot] = oldHashes[i];
      occupied.push(slot);
    }
  }
}

// Record one occurrence of the word buf[start..end) with hash h.
let start = -1;
let h = 0;
function flush(end) {
  const len = end - start;
  let slot = h & mask;
  for (;;) {
    const cnt = counts[slot];
    if (cnt === 0) {
      starts[slot] = start;
      lens[slot] = len;
      counts[slot] = 1;
      hashes[slot] = h;
      occupied.push(slot);
      distinct++;
      if (distinct * 10 > cap * 7) grow();
      return;
    }
    if (hashes[slot] === h && lens[slot] === len) {
      const st = starts[slot];
      let equal = true;
      for (let j = 0; j < len; j++) {
        if (buf[st + j] !== buf[start + j]) { equal = false; break; }
      }
      if (equal) {
        counts[slot] = cnt + 1;
        return;
      }
    }
    slot = (slot + 1) & mask;
  }
}

for (let i = 0; i < n; i++) {
  const c = buf[i];
  if (c >= 97 && c <= 122) {
    if (start < 0) { start = i; h = 0; }
    h = Math.imul(h ^ c, 0x9e3779b1);
  } else if (start >= 0) {
    flush(i);
    start = -1;
  }
}
if (start >= 0) flush(n);

// Byte-order word comparison between two slots; shorter prefix first.
function cmpWord(a, b) {
  const la = lens[a], lb = lens[b];
  const sa = starts[a], sb = starts[b];
  const m = la < lb ? la : lb;
  for (let j = 0; j < m; j++) {
    const d = buf[sa + j] - buf[sb + j];
    if (d !== 0) return d;
  }
  return la - lb;
}

// Keep the best ten, best first.
const top = []; // [slot, count]
for (const slot of occupied) {
  const cnt = counts[slot];
  if (top.length < 10 || cnt > top[9][1] ||
      (cnt === top[9][1] && cmpWord(slot, top[9][0]) < 0)) {
    let i = top.length < 9 ? top.length : 9;
    while (i > 0 && (top[i - 1][1] < cnt ||
           (top[i - 1][1] === cnt && cmpWord(slot, top[i - 1][0]) < 0))) {
      top[i] = top[i - 1];
      i--;
    }
    top[i] = [slot, cnt];
    if (top.length > 10) top.length = 10;
  }
}

let out = '';
for (const [slot, cnt] of top) {
  out += buf.toString('latin1', starts[slot], starts[slot] + lens[slot]) + ' ' + cnt + '\n';
}
if (inName === null) {
  process.stdout.write(out);
} else {
  const id = inName.endsWith('.in') ? inName.slice(0, -3) : inName;
  writeFileSync(outDir + '/' + id + '.out', out);
}
