//! Brand profiles, watermark image assets and profile import/export.

use crate::database::{assets, new_id, profiles};
use crate::error::{AppError, AppResult};
use crate::paths;
use crate::state::AppState;
use crate::watermark::settings::{AnimationSettings, ExportSettings};
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use tauri::State;

const PROFILE_FILE_FORMAT: &str = "markflowx.profile";
const PROFILE_FILE_VERSION: i64 = 1;
const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetData {
    pub asset: assets::Asset,
    pub data_base64: String,
}

async fn store_asset_bytes(state: &AppState, file_name: &str, mime: &str, bytes: &[u8]) -> AppResult<assets::Asset> {
    if bytes.is_empty() || bytes.len() as u64 > paths::MAX_IMAGE_BYTES {
        return Err(AppError::InvalidMedia("Image must be between 1 byte and 25 MB".into()));
    }
    let ext = match mime {
        "image/png" => "png",
        "image/svg+xml" => "svg",
        "image/webp" => "webp",
        "image/jpeg" => "jpg",
        _ => return Err(AppError::InvalidMedia(format!("Unsupported image type {mime}"))),
    };
    if !sniff_matches(mime, bytes) {
        return Err(AppError::InvalidMedia("File contents do not match its image type".into()));
    }
    let id = new_id();
    let dest = state.dirs.assets.join(format!("{id}.{ext}"));
    tokio::fs::write(&dest, bytes).await?;
    assets::insert(&state.db, &id, file_name, mime, &dest.to_string_lossy(), bytes.len() as i64).await
}

/// Light content sniffing so a renamed non-image is rejected early.
fn sniff_matches(mime: &str, b: &[u8]) -> bool {
    match mime {
        "image/png" => b.starts_with(&[0x89, b'P', b'N', b'G']),
        "image/jpeg" => b.starts_with(&[0xFF, 0xD8, 0xFF]),
        "image/webp" => b.len() > 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP",
        "image/svg+xml" => {
            let head = String::from_utf8_lossy(&b[..b.len().min(2048)]).to_ascii_lowercase();
            head.contains("<svg")
        }
        _ => false,
    }
}

#[tauri::command]
pub async fn import_image_asset(state: State<'_, AppState>, path: String) -> AppResult<AssetData> {
    let p = paths::validate_image_file(&path)?;
    let mime = paths::image_mime(&p).ok_or_else(|| AppError::InvalidMedia("Unsupported image".into()))?;
    let bytes = tokio::fs::read(&p).await?;
    let name = p.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let asset = store_asset_bytes(&state, &name, mime, &bytes).await?;
    Ok(AssetData { asset, data_base64: B64.encode(&bytes) })
}

#[tauri::command]
pub async fn read_asset(state: State<'_, AppState>, id: String) -> AppResult<AssetData> {
    let asset = assets::get(&state.db, &id)
        .await
        .map_err(|_| AppError::not_found("Watermark image not found"))?;
    let bytes = tokio::fs::read(&asset.path)
        .await
        .map_err(|_| AppError::not_found(format!("Image file for \"{}\" is missing", asset.file_name)))?;
    Ok(AssetData { asset, data_base64: B64.encode(bytes) })
}

#[tauri::command]
pub async fn list_profiles(state: State<'_, AppState>) -> AppResult<Vec<profiles::BrandProfile>> {
    profiles::list(&state.db).await
}

#[tauri::command]
pub async fn save_profile(state: State<'_, AppState>, input: profiles::ProfileInput) -> AppResult<profiles::BrandProfile> {
    profiles::save(&state.db, &input).await
}

#[tauri::command]
pub async fn delete_profile(state: State<'_, AppState>, id: String) -> AppResult<()> {
    profiles::delete(&state.db, &id).await
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProfileFileAsset {
    id: String,
    file_name: String,
    mime: String,
    data_base64: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProfileFileBody {
    name: String,
    #[serde(default)]
    description: String,
    layers: Vec<profiles::WatermarkLayer>,
    animation: AnimationSettings,
    export_settings: Option<ExportSettings>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProfileFile {
    format: String,
    schema_version: i64,
    exported_at: String,
    profile: ProfileFileBody,
    #[serde(default)]
    assets: Vec<ProfileFileAsset>,
}

fn validate_save_path(raw: &str) -> AppResult<PathBuf> {
    let p = Path::new(raw);
    if !p.is_absolute() {
        return Err(AppError::invalid("Choose an absolute file path"));
    }
    let parent = p.parent().ok_or_else(|| AppError::invalid("Invalid destination"))?;
    paths::validate_directory(&parent.to_string_lossy())?;
    let mut out = p.to_path_buf();
    if out.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()) != Some("json".into()) {
        out.set_extension("json");
    }
    Ok(out)
}

#[tauri::command]
pub async fn export_profile(state: State<'_, AppState>, id: String, path: String) -> AppResult<String> {
    let dest = validate_save_path(&path)?;
    let p = profiles::get(&state.db, &id).await?;
    let mut files = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for l in &p.layers {
        if let Some(aid) = &l.asset_id {
            if seen.insert(aid.clone()) {
                let a = assets::get(&state.db, aid).await?;
                let bytes = tokio::fs::read(&a.path).await?;
                files.push(ProfileFileAsset {
                    id: a.id,
                    file_name: a.file_name,
                    mime: a.mime,
                    data_base64: B64.encode(bytes),
                });
            }
        }
    }
    let doc = ProfileFile {
        format: PROFILE_FILE_FORMAT.into(),
        schema_version: PROFILE_FILE_VERSION,
        exported_at: crate::database::now(),
        profile: ProfileFileBody {
            name: p.name,
            description: p.description,
            layers: p.layers,
            animation: p.animation,
            export_settings: p.export_settings,
        },
        assets: files,
    };
    tokio::fs::write(&dest, serde_json::to_vec_pretty(&doc)?).await?;
    Ok(dest.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn import_profile(state: State<'_, AppState>, path: String) -> AppResult<profiles::BrandProfile> {
    let p = paths::validate_existing_file(&path)?;
    if std::fs::metadata(&p)?.len() > 200 * 1024 * 1024 {
        return Err(AppError::invalid("Profile file is too large"));
    }
    let bytes = tokio::fs::read(&p).await?;
    let doc: ProfileFile = serde_json::from_slice(&bytes)
        .map_err(|e| AppError::invalid(format!("Not a MarkFlowX profile file: {e}")))?;
    if doc.format != PROFILE_FILE_FORMAT {
        return Err(AppError::invalid("Not a MarkFlowX profile file"));
    }
    if doc.schema_version > PROFILE_FILE_VERSION || doc.schema_version < 1 {
        return Err(AppError::invalid(format!(
            "This profile was created by a newer MarkFlowX (schema {}); please update the app",
            doc.schema_version
        )));
    }

    let mut id_map: HashMap<String, String> = HashMap::new();
    for a in &doc.assets {
        let data = B64.decode(a.data_base64.as_bytes())?;
        let stored = store_asset_bytes(&state, &a.file_name, &a.mime, &data).await?;
        id_map.insert(a.id.clone(), stored.id);
    }
    let mut layers = doc.profile.layers;
    for l in &mut layers {
        if let Some(old) = &l.asset_id {
            l.asset_id = Some(
                id_map
                    .get(old)
                    .cloned()
                    .ok_or_else(|| AppError::invalid(format!("Image for layer \"{}\" is missing from the file", l.name)))?,
            );
        }
    }

    let base = doc.profile.name.trim().to_string();
    let mut name = base.clone();
    let mut n = 1;
    while profiles::name_exists(&state.db, &name).await? {
        name = if n == 1 { format!("{base} (imported)") } else { format!("{base} (imported {n})") };
        n += 1;
    }
    profiles::save(
        &state.db,
        &profiles::ProfileInput {
            id: None,
            name,
            description: doc.profile.description,
            layers,
            animation: doc.profile.animation,
            export_settings: doc.profile.export_settings,
        },
    )
    .await
}
