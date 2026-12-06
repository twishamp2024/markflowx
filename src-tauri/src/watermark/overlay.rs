//! Validation of overlay PNGs produced by the frontend renderer.

use crate::error::{AppError, AppResult};

const PNG_SIGNATURE: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
pub const MAX_OVERLAY_BYTES: usize = 64 * 1024 * 1024;

/// Returns (width, height) from a PNG's IHDR chunk.
pub fn png_dimensions(bytes: &[u8]) -> AppResult<(u32, u32)> {
    if bytes.len() < 24 || bytes[..8] != PNG_SIGNATURE || &bytes[12..16] != b"IHDR" {
        return Err(AppError::invalid("Overlay is not a valid PNG image"));
    }
    let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    Ok((w, h))
}

/// Ensures the overlay matches the planned output frame exactly.
pub fn validate_overlay(bytes: &[u8], width: u32, height: u32) -> AppResult<()> {
    if bytes.len() > MAX_OVERLAY_BYTES {
        return Err(AppError::invalid("Overlay image is too large"));
    }
    let (w, h) = png_dimensions(bytes)?;
    if (w, h) != (width, height) {
        return Err(AppError::invalid(format!(
            "Overlay is {w}x{h} but the output frame is {width}x{height}"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_png(w: u32, h: u32) -> Vec<u8> {
        let mut v = PNG_SIGNATURE.to_vec();
        v.extend_from_slice(&13u32.to_be_bytes());
        v.extend_from_slice(b"IHDR");
        v.extend_from_slice(&w.to_be_bytes());
        v.extend_from_slice(&h.to_be_bytes());
        v
    }

    #[test]
    fn reads_and_validates_dimensions() {
        let png = fake_png(1920, 1080);
        assert_eq!(png_dimensions(&png).unwrap(), (1920, 1080));
        assert!(validate_overlay(&png, 1920, 1080).is_ok());
        assert!(validate_overlay(&png, 1280, 720).is_err());
        assert!(png_dimensions(b"GIF89a....................").is_err());
    }
}
