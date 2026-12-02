use std::cell::RefCell;

const MAX_INPUT: usize = 1_048_576;

thread_local! {
    static TEXT: RefCell<(Vec<u16>, Vec<u16>)> = const {
        RefCell::new((Vec::new(), Vec::new()))
    };
}

#[unsafe(no_mangle)]
pub extern "C" fn text_input(len: usize) -> *mut u16 {
    if len > MAX_INPUT {
        return std::ptr::null_mut();
    }
    TEXT.with_borrow_mut(|(input, _)| {
        input.resize(len, 0);
        input.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn text_output() -> *const u16 {
    TEXT.with_borrow(|(_, output)| output.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn text_output_len() -> usize {
    TEXT.with_borrow(|(_, output)| output.len())
}

#[unsafe(no_mangle)]
pub extern "C" fn text_normalize() {
    TEXT.with_borrow_mut(|(input, output)| {
        output.clear();
        output.reserve(input.len());
        let mut start = 0;
        let mut index = 0;
        while index < input.len() {
            let unit = input[index];
            if matches!(unit, 0x0d | 0x09 | 0x200b..=0x200d | 0x2060) {
                output.extend_from_slice(&input[start..index]);
                match unit {
                    0x0d => {
                        output.push(0x0a);
                        if input.get(index + 1) == Some(&0x0a) {
                            index += 1;
                        }
                    }
                    0x09 => output.extend_from_slice(&[0x20, 0x20]),
                    _ => {}
                }
                start = index + 1;
            }
            index += 1;
        }
        output.extend_from_slice(&input[start..]);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn text_split_dense(mut previous: u16) -> usize {
    TEXT.with_borrow_mut(|(input, output)| {
        output.clear();
        let mut start = 0;
        let mut count = 0;
        for (index, &unit) in input.iter().enumerate() {
            if matches!(previous, 0x2e | 0x21 | 0x3f | 0x2026)
                && matches!(unit, 0xac00..=0xd7a3 | 0x41..=0x5a | 0x22 | 0x27 | 0x28 | 0x5b)
            {
                output.extend_from_slice(&input[start..index]);
                output.push(0x20);
                start = index;
                count += 1;
            }
            previous = unit;
        }
        if count != 0 {
            output.extend_from_slice(&input[start..]);
        }
        count
    })
}

// Unified preprocessing stage. Noise filtering and all marker/paragraph policy
// remain on the JS side. No UTF-8 conversion or grapheme offset changes here.
#[unsafe(no_mangle)]
pub extern "C" fn text_prepare(flags: u32) -> usize {
    TEXT.with_borrow_mut(|(input, output)| {
        output.clear();
        output.reserve(input.len());
        let normalize = flags & 1 != 0;
        let trim = flags & 2 != 0;
        let dense = flags & 4 != 0;
        let mut count = 0;
        let mut index = 0;
        while index < input.len() {
            let mut unit = input[index];
            index += 1;
            if normalize {
                match unit {
                    0x0d => {
                        unit = 0x0a;
                        if input.get(index) == Some(&0x0a) { index += 1; }
                    }
                    0x09 => { output.extend([0x20, 0x20]); continue; }
                    0x200b..=0x200d | 0x2060 => continue,
                    _ => {}
                }
            }
            if trim && matches!(unit, 0x0a | 0x0d | 0x2028 | 0x2029) {
                trim_line_end(output);
            }
            if dense && matches!(output.last().copied(), Some(0x2e | 0x21 | 0x3f | 0x2026))
                && matches!(unit, 0xac00..=0xd7a3 | 0x41..=0x5a | 0x22 | 0x27 | 0x28 | 0x5b) {
                output.push(0x20);
                count += 1;
            }
            output.push(unit);
        }
        if trim { trim_line_end(output); }
        count
    })
}

fn trim_line_end(output: &mut Vec<u16>) {
    while matches!(output.last().copied(), Some(0x20 | 0xa0)) { output.pop(); }
}
