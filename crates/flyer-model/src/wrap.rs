//! `src/model/wrap.ts`, line by line. `width1px` measures at a 1 px font size (in the app: the browser's canvas).

pub fn wrap_count(text: &str, width1px: &mut dyn FnMut(&str) -> f64, px: f64, box_w: f64) -> f64 {
    let mut n = 0.0;
    let space = width1px(" ") * px;
    for para in text.split('\n') {
        let words: Vec<&str> = para.split(' ').filter(|x| !x.is_empty()).collect();
        if words.is_empty() {
            n += 1.0;
            continue;
        }
        let mut lines = 1.0;
        let mut line_w = 0.0;
        for word in words {
            let ww = width1px(word) * px;
            if line_w == 0.0 {
                if ww > box_w + 1e-6 {
                    let k = (ww / box_w - 1e-6).ceil();
                    lines += k - 1.0;
                    line_w = ww - (k - 1.0) * box_w;
                } else {
                    line_w = ww;
                }
            } else if line_w + space + ww <= box_w + 1e-6 {
                line_w += space + ww;
            } else {
                lines += 1.0;
                line_w = crate::js::min(ww, box_w);
            }
        }
        n += lines;
    }
    n
}
