//! Export planning: output dimensions and collision-free output paths.

use crate::database::media::MediaItem;
use crate::error::{AppError, AppResult};
use crate::paths::{self, NamingContext};
use crate::watermark::settings::{output_dimensions, ExportSettings};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPlan {
    pub media_id: String,
    pub out_width: u32,
    pub out_height: u32,
    pub output_path: String,
}

pub fn plan_one(
    media: &MediaItem,
    settings: &ExportSettings,
    profile_name: &str,
    index: usize,
    default_output_dir: Option<&str>,
    reserved: &mut Vec<PathBuf>,
) -> AppResult<ExportPlan> {
    settings.validate()?;
    let input = Path::new(&media.path);
    let (w, h) = output_dimensions(media.width as u32, media.height as u32, &settings.resolution);

    let dir = match settings.output_dir.as_deref().or(default_output_dir).filter(|d| !d.trim().is_empty()) {
        Some(d) => paths::validate_directory(d)?,
        None => input
            .parent()
            .map(Path::to_path_buf)
            .ok_or_else(|| AppError::invalid("Cannot determine the source folder"))?,
    };

    let stem = input.file_stem().unwrap_or_default().to_string_lossy();
    let name = paths::expand_template(
        &settings.naming_template,
        &NamingContext {
            source_stem: &stem,
            profile_name,
            index,
            width: w,
            height: h,
            now: chrono::Local::now(),
        },
    );
    let out = paths::unique_output_path(&dir, &name, settings.container.extension(), input, reserved, settings.overwrite)?;
    reserved.push(out.clone());
    Ok(ExportPlan {
        media_id: media.id.clone(),
        out_width: w,
        out_height: h,
        output_path: out.to_string_lossy().into_owned(),
    })
}
