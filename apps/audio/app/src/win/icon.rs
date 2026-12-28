//! App icons, straight from the app's own file, as pictures the page can show.

use super::wide;
use base64::Engine;
use windows::core::PCWSTR;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::UI::Shell::{SHDefExtractIconW, SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON};
use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, HICON, ICONINFO};

pub fn png_of(path: &str) -> Option<String> {
    let w = wide(path);
    unsafe {
        let mut icon = HICON::default();
        let _ = SHDefExtractIconW(PCWSTR(w.as_ptr()), 0, 0, Some(&mut icon), None, 96);
        if icon.is_invalid() {
            let mut info = SHFILEINFOW::default();
            SHGetFileInfoW(PCWSTR(w.as_ptr()), Default::default(), Some(&mut info), size_of::<SHFILEINFOW>() as u32, SHGFI_ICON);
            icon = info.hIcon;
        }
        if icon.is_invalid() {
            return None;
        }
        let out = pixels(icon);
        let _ = DestroyIcon(icon);
        let (px, n, m) = out?;
        let mut file = vec![];
        let mut e = png::Encoder::new(&mut file, n, m);
        e.set_color(png::ColorType::Rgba);
        e.write_header().ok()?.write_image_data(&px).ok()?;
        Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(file)))
    }
}

unsafe fn pixels(icon: HICON) -> Option<(Vec<u8>, u32, u32)> {
    let mut info = ICONINFO::default();
    unsafe {
        GetIconInfo(icon, &mut info).ok()?;
        let mut bm = BITMAP::default();
        GetObjectW(info.hbmColor.into(), size_of::<BITMAP>() as i32, Some(&mut bm as *mut _ as _));
        let (w, h) = (bm.bmWidth, bm.bmHeight);
        let mut out = None;
        if w > 0 && h > 0 && w <= 512 && h <= 512 {
            let dc = GetDC(None);
            let head = BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() };
            let read = |b: HBITMAP| {
                let mut px = vec![0u8; (w * h * 4) as usize];
                let mut bi = BITMAPINFO { bmiHeader: head, ..Default::default() };
                (GetDIBits(dc, b, 0, h as u32, Some(px.as_mut_ptr() as _), &mut bi, DIB_RGB_COLORS) > 0).then_some(px)
            };
            if let Some(mut px) = read(info.hbmColor) {
                if px.chunks(4).all(|p| p[3] == 0) {
                    // An old icon without see-through parts: those are in the mask.
                    let mask = read(info.hbmMask);
                    for (i, p) in px.chunks_mut(4).enumerate() {
                        p[3] = if mask.as_ref().is_some_and(|m| m[i * 4] > 0) { 0 } else { 255 };
                    }
                }
                px.chunks_mut(4).for_each(|p| p.swap(0, 2));
                out = Some((px, w as u32, h as u32));
            }
            ReleaseDC(None, dc);
        }
        let _ = DeleteObject(info.hbmColor.into());
        let _ = DeleteObject(info.hbmMask.into());
        out
    }
}
