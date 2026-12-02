use std::cell::RefCell;
use std::collections::HashSet;

const MAX_INPUT: usize = 64_000;
const SHA1_INITIAL: [u32; 5] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];

#[derive(Default)]
struct Sketch {
    input: Vec<u16>,
    seen: HashSet<u64>,
    hashes: Vec<u32>,
}

thread_local! {
    static SKETCH: RefCell<Sketch> = RefCell::new(Sketch::default());
}

// The synchronous JS caller writes exactly len UTF-16 units into the exported memory.
#[unsafe(no_mangle)]
pub extern "C" fn fingerprint_input(len: usize) -> *mut u16 {
    if len > MAX_INPUT {
        return std::ptr::null_mut();
    }
    SKETCH.with_borrow_mut(|sketch| {
        sketch.input.resize(len, 0);
        sketch.input.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn fingerprint_build(limit: usize) -> usize {
    SKETCH.with_borrow_mut(|sketch| {
        let Sketch {
            input,
            seen,
            hashes,
        } = sketch;
        let width = if input.len() < 64 { 2 } else { 4 };
        seen.clear();
        hashes.clear();
        for gram in input.windows(width) {
            // Deduplicate before UTF-8 conversion. Different broken surrogate
            // sequences can encode to the same replacement character.
            let key = gram
                .iter()
                .fold(0_u64, |key, &unit| (key << 16) | u64::from(unit));
            if seen.insert(key) {
                hashes.push(sha1_prefix(gram));
            }
        }
        if limit < hashes.len() {
            hashes.select_nth_unstable(limit);
            hashes.truncate(limit);
        }
        hashes.sort_unstable();
        hashes.len()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn fingerprint_output() -> *const u32 {
    SKETCH.with_borrow(|sketch| sketch.hashes.as_ptr())
}

fn sha1_prefix(gram: &[u16]) -> u32 {
    // Four UTF-16 units encode to at most twelve bytes, so a complete SHA-1
    // message for this fingerprint always fits in one padded block.
    let mut block = [0_u8; 64];
    let mut length = 0;
    for scalar in char::decode_utf16(gram.iter().copied()) {
        let mut utf8 = [0; 4];
        let bytes = scalar
            .unwrap_or(char::REPLACEMENT_CHARACTER)
            .encode_utf8(&mut utf8)
            .as_bytes();
        block[length..length + bytes.len()].copy_from_slice(bytes);
        length += bytes.len();
    }
    block[length] = 0x80;
    block[63] = (length * 8) as u8;

    let mut words = [0_u32; 80];
    for (i, bytes) in block.chunks_exact(4).enumerate() {
        words[i] = u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
    }
    for i in 16..80 {
        words[i] = (words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16]).rotate_left(1);
    }
    let [mut a, mut b, mut c, mut d, mut e] = SHA1_INITIAL;
    for (i, word) in words.into_iter().enumerate() {
        let (f, k) = match i {
            0..=19 => ((b & c) | (!b & d), 0x5a827999),
            20..=39 => (b ^ c ^ d, 0x6ed9eba1),
            40..=59 => ((b & c) | (b & d) | (c & d), 0x8f1bbcdc),
            _ => (b ^ c ^ d, 0xca62c1d6),
        };
        let next = a
            .rotate_left(5)
            .wrapping_add(f)
            .wrapping_add(e)
            .wrapping_add(k)
            .wrapping_add(word);
        (a, b, c, d, e) = (next, a, b.rotate_left(30), c, d);
    }
    SHA1_INITIAL[0].wrapping_add(a)
}
