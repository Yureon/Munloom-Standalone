// Single-threaded wasm32 instance, fixed scratch space, no allocations.
// JS owns the input/output bitmaps and copies two equally sized slices here.
const MAX_WORDS: usize = 131_072;
static mut SCRATCH: [u32; MAX_WORDS * 2] = [0; MAX_WORDS * 2];

#[no_mangle]
pub extern "C" fn bitmap_abi() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn bitmap_ptr(words: usize) -> *mut u32 {
    if words == 0 || words > MAX_WORDS { return core::ptr::null_mut(); }
    core::ptr::addr_of_mut!(SCRATCH).cast::<u32>()
}

#[no_mangle]
pub extern "C" fn bitmap_combine(words: usize, op: u32) -> u32 {
    if words == 0 || words > MAX_WORDS || op > 2 { return 0; }
    // Host calls are synchronous and no references escape this invocation.
    let ptr = core::ptr::addr_of_mut!(SCRATCH).cast::<u32>();
    unsafe {
        let target = core::slice::from_raw_parts_mut(ptr, words);
        let source = core::slice::from_raw_parts(ptr.add(words), words);
        match op {
            0 => target.iter_mut().zip(source).for_each(|(a,b)| *a &= *b),
            1 => target.iter_mut().zip(source).for_each(|(a,b)| *a |= *b),
            2 => target.iter_mut().zip(source).for_each(|(a,b)| *a &= !*b),
            _ => unreachable!(),
        }
    }
    1
}
