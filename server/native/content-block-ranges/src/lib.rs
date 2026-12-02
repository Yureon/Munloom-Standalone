use std::cell::RefCell;

mod preprocess;

const MAX_INPUT: usize = 262_144;
const MAX_BLOCK: usize = 1200;
const LF: u16 = b'\n' as u16;

#[derive(Default)]
struct BlockRanges {
    input: Vec<u16>,
    offsets: Vec<u32>,
}

thread_local! {
    static RANGES: RefCell<BlockRanges> = const { RefCell::new(BlockRanges {
        input: Vec::new(),
        offsets: Vec::new(),
    }) };
}

// The server fills this buffer with exactly len UTF-16 code units before calling block_build.
#[unsafe(no_mangle)]
pub extern "C" fn block_input(len: usize) -> *mut u16 {
    if len > MAX_INPUT {
        return std::ptr::null_mut();
    }
    RANGES.with_borrow_mut(|ranges| {
        ranges.input.resize(len, 0);
        ranges.input.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn block_build() -> i32 {
    RANGES.with_borrow_mut(|ranges| {
        let BlockRanges { input, offsets } = ranges;
        offsets.clear();
        if !build_ranges(input, offsets) {
            // Long paragraphs need the JS sentence and grapheme boundary rules.
            return -1;
        }
        if offsets.is_empty() {
            offsets.extend([0, 0]);
        }
        (offsets.len() / 2) as i32
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn block_output() -> *const u32 {
    RANGES.with_borrow(|ranges| ranges.offsets.as_ptr())
}

fn build_ranges(text: &[u16], offsets: &mut Vec<u32>) -> bool {
    let mut start = 0;
    while start < text.len() {
        let tail = &text[start..];
        let search = &tail[..tail.len().min(MAX_BLOCK + 2)];
        let separator = search.windows(2).position(|pair| pair == [LF, LF]);
        let len = separator.unwrap_or(tail.len());
        if len > MAX_BLOCK {
            return false;
        }
        if !tail[..len].iter().copied().all(is_js_whitespace) {
            offsets.extend([start as u32, (start + len) as u32]);
        }
        start += len;
        while text.get(start) == Some(&LF) {
            start += 1;
        }
    }
    true
}

fn is_js_whitespace(unit: u16) -> bool {
    matches!(unit, 0x09..=0x0d | 0x20 | 0xa0 | 0x1680 | 0x2000..=0x200a
        | 0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000 | 0xfeff)
}
