//! The prebuilt Skia for Windows ARM64 (skia-bindings 0.159) was compiled with a newer MSVC than this PC's 14.44,
//! whose C++ library also provides these "vector algorithm" helpers on ARM64. 14.44 has them only for x64, so
//! linking fails. These are plain versions with the same contract as microsoft/STL `stl/src/vector_algorithms.cpp`
//! (Apache-2.0 WITH LLVM-exception): same names, arguments and results. Remove when the build tools are 14.45+.
#![allow(clippy::missing_safety_doc)]

use std::ffi::c_void;

unsafe fn slice<'a, T>(first: *const c_void, last: *const c_void) -> &'a [T] {
    let n = (last as usize - first as usize) / std::mem::size_of::<T>();
    if n == 0 {
        &[]
    } else {
        std::slice::from_raw_parts(first as *const T, n)
    }
}

unsafe fn at<T>(first: *const c_void, i: usize) -> *const c_void {
    (first as *const T).add(i) as *const c_void
}

macro_rules! find_trivial {
    ($name:ident, $t:ty) => {
        /// First element equal to `val`, or `last`.
        #[no_mangle]
        pub unsafe extern "C" fn $name(first: *const c_void, last: *const c_void, val: $t) -> *const c_void {
            match slice::<$t>(first, last).iter().position(|&x| x == val) {
                Some(i) => at::<$t>(first, i),
                None => last,
            }
        }
    };
}
find_trivial!(__std_find_trivial_1, u8);
find_trivial!(__std_find_trivial_4, u32);
find_trivial!(__std_find_trivial_8, u64);

/// Last element equal to `val`, or `last` when there is none.
#[no_mangle]
pub unsafe extern "C" fn __std_find_last_trivial_2(first: *const c_void, last: *const c_void, val: u16) -> *const c_void {
    match slice::<u16>(first, last).iter().rposition(|&x| x == val) {
        Some(i) => at::<u16>(first, i),
        None => last,
    }
}

/// Index of the last byte not equal to `val`, or `usize::MAX` (npos).
#[no_mangle]
pub unsafe extern "C" fn __std_find_last_not_ch_pos_1(first: *const c_void, last: *const c_void, val: u8) -> usize {
    slice::<u8>(first, last).iter().rposition(|&x| x != val).unwrap_or(usize::MAX)
}

/// Index of the first haystack byte that is in the needle, or `usize::MAX` (npos).
#[no_mangle]
pub unsafe extern "C" fn __std_find_first_of_trivial_pos_1(hay: *const c_void, hay_len: usize, needle: *const c_void, needle_len: usize) -> usize {
    let h = if hay_len == 0 { &[][..] } else { std::slice::from_raw_parts(hay as *const u8, hay_len) };
    let n = if needle_len == 0 { &[][..] } else { std::slice::from_raw_parts(needle as *const u8, needle_len) };
    h.iter().position(|b| n.contains(b)).unwrap_or(usize::MAX)
}

/// `std::search` on bytes: the first place [first2, first2 + count2) occurs in [first1, last1), or `last1`.
#[no_mangle]
pub unsafe extern "C" fn __std_search_1(first1: *const c_void, last1: *const c_void, first2: *const c_void, count2: usize) -> *const c_void {
    if count2 == 0 {
        return first1;
    }
    let h = slice::<u8>(first1, last1);
    let n = std::slice::from_raw_parts(first2 as *const u8, count2);
    match h.windows(count2).position(|w| w == n) {
        Some(i) => at::<u8>(first1, i),
        None => last1,
    }
}

/// `std::max_element` (the first largest), or `last` when empty.
macro_rules! max_element {
    ($name:ident, $t:ty) => {
        #[no_mangle]
        pub unsafe extern "C" fn $name(first: *const c_void, last: *const c_void) -> *const c_void {
            let s = slice::<$t>(first, last);
            if s.is_empty() {
                return last;
            }
            let mut best = 0;
            for i in 1..s.len() {
                if s[best] < s[i] {
                    best = i;
                }
            }
            at::<$t>(first, best)
        }
    };
}
max_element!(__std_max_element_1u, u8);
max_element!(__std_max_element_2u, u16);
max_element!(__std_max_element_f_, f32);

/// `std::min_element` on floats (the first smallest), or `last` when empty.
#[no_mangle]
pub unsafe extern "C" fn __std_min_element_f_(first: *const c_void, last: *const c_void) -> *const c_void {
    let s = slice::<f32>(first, last);
    if s.is_empty() {
        return last;
    }
    let mut best = 0;
    for i in 1..s.len() {
        if s[i] < s[best] {
            best = i;
        }
    }
    at::<f32>(first, best)
}

#[repr(C)]
pub struct MinMaxElement {
    min: *const c_void,
    max: *const c_void,
}

/// `std::minmax_element` on floats: the first smallest and the last largest.
#[no_mangle]
pub unsafe extern "C" fn __std_minmax_element_f_(first: *const c_void, last: *const c_void) -> MinMaxElement {
    let s = slice::<f32>(first, last);
    if s.is_empty() {
        return MinMaxElement { min: last, max: last };
    }
    let (mut lo, mut hi) = (0, 0);
    for i in 1..s.len() {
        if s[i] < s[lo] {
            lo = i;
        }
        if !(s[i] < s[hi]) {
            hi = i;
        }
    }
    MinMaxElement { min: at::<f32>(first, lo), max: at::<f32>(first, hi) }
}

/// `std::ranges::max` of a non-empty int32 range: the value.
#[no_mangle]
pub unsafe extern "C" fn __std_max_4i(first: *const c_void, last: *const c_void) -> i32 {
    slice::<i32>(first, last).iter().copied().max().unwrap_or(i32::MIN)
}

/// Index of the first differing 16-bit element, or `count`.
#[no_mangle]
pub unsafe extern "C" fn __std_mismatch_2(first1: *const c_void, first2: *const c_void, count: usize) -> usize {
    if count == 0 {
        return 0;
    }
    let a = std::slice::from_raw_parts(first1 as *const u16, count);
    let b = std::slice::from_raw_parts(first2 as *const u16, count);
    a.iter().zip(b).position(|(x, y)| x != y).unwrap_or(count)
}

/// Replaces every byte equal to `old` with `new`.
#[no_mangle]
pub unsafe extern "C" fn __std_replace_1(first: *mut c_void, last: *mut c_void, old: u8, new: u8) {
    let n = last as usize - first as usize;
    if n == 0 {
        return;
    }
    for b in std::slice::from_raw_parts_mut(first as *mut u8, n) {
        if *b == old {
            *b = new;
        }
    }
}

/// Reverses an array of 8-byte elements in place.
#[no_mangle]
pub unsafe extern "C" fn __std_reverse_trivially_swappable_8(first: *mut c_void, last: *mut c_void) {
    let n = (last as usize - first as usize) / 8;
    if n > 1 {
        std::slice::from_raw_parts_mut(first as *mut u64, n).reverse();
    }
}
