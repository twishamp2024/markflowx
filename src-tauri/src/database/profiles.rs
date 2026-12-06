//! Brand profiles and their watermark layers.
//!
//! Layer styling (`config`) is owned by the shared TypeScript watermark engine
//! and stored as versioned JSON; the backend stores identity, ordering,
//! visibility and asset references in typed columns.

use super::{new_id, now, Db};
use crate::error::{AppError, AppResult};
use crate::watermark::settings::{AnimationSettings, ExportSettings};
use serde::{Deserialize, Serialize};

pub const PROFILE_SCHEMA_VERSION: i64 = 1;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LayerKind {
    Text,
    Image,
}

impl LayerKind {
    fn as_str(self) -> &'static str {
        match self {
            LayerKind::Text => "text",
            LayerKind::Image => "image",
        }
    }
    fn parse(s: &str) -> AppResult<Self> {
        match s {
            "text" => Ok(LayerKind::Text),
            "image" => Ok(LayerKind::Image),
            other => Err(AppError::Database(format!("unknown layer kind {other}"))),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WatermarkLayer {
    pub id: String,
    pub kind: LayerKind,
    pub name: String,
    pub visible: bool,
    pub asset_id: Option<String>,
    pub config: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BrandProfile {
    pub id: String,
    pub name: String,
    pub description: String,
    pub schema_version: i64,
    pub layers: Vec<WatermarkLayer>,
    pub animation: AnimationSettings,
    pub export_settings: Option<ExportSettings>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileInput {
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub layers: Vec<WatermarkLayer>,
    pub animation: AnimationSettings,
    pub export_settings: Option<ExportSettings>,
}

impl ProfileInput {
    pub fn validate(&self) -> AppResult<()> {
        let name = self.name.trim();
        if name.is_empty() {
            return Err(AppError::invalid("Profile name is required"));
        }
        if name.chars().count() > 100 {
            return Err(AppError::invalid("Profile name must be 100 characters or fewer"));
        }
        if self.layers.len() > 32 {
            return Err(AppError::invalid("A profile can have at most 32 layers"));
        }
        for l in &self.layers {
            if l.kind == LayerKind::Image && l.asset_id.is_none() {
                return Err(AppError::invalid(format!("Image layer \"{}\" has no image", l.name)));
            }
            if !l.config.is_object() {
                return Err(AppError::invalid("Layer configuration must be an object"));
            }
        }
        self.animation.validate()?;
        if let Some(s) = &self.export_settings {
            s.validate()?;
        }
        Ok(())
    }
}

#[derive(sqlx::FromRow)]
struct ProfileRow {
    id: String,
    name: String,
    description: String,
    schema_version: i64,
    animation: String,
    export_settings: Option<String>,
    created_at: String,
    updated_at: String,
}

#[derive(sqlx::FromRow)]
struct LayerRow {
    id: String,
    kind: String,
    name: String,
    visible: bool,
    asset_id: Option<String>,
    config: String,
}

async fn load_layers(db: &Db, profile_id: &str) -> AppResult<Vec<WatermarkLayer>> {
    let rows = sqlx::query_as::<_, LayerRow>(
        "SELECT id, kind, name, visible, asset_id, config FROM watermark_layers WHERE profile_id = ? ORDER BY position",
    )
    .bind(profile_id)
    .fetch_all(db)
    .await?;
    rows.into_iter()
        .map(|r| {
            Ok(WatermarkLayer {
                id: r.id,
                kind: LayerKind::parse(&r.kind)?,
                name: r.name,
                visible: r.visible,
                asset_id: r.asset_id,
                config: serde_json::from_str(&r.config)?,
            })
        })
        .collect()
}

async fn hydrate(db: &Db, r: ProfileRow) -> AppResult<BrandProfile> {
    let layers = load_layers(db, &r.id).await?;
    Ok(BrandProfile {
        layers,
        animation: serde_json::from_str(&r.animation).unwrap_or_default(),
        export_settings: r.export_settings.and_then(|s| serde_json::from_str(&s).ok()),
        id: r.id,
        name: r.name,
        description: r.description,
        schema_version: r.schema_version,
        created_at: r.created_at,
        updated_at: r.updated_at,
    })
}

pub async fn list(db: &Db) -> AppResult<Vec<BrandProfile>> {
    let rows = sqlx::query_as::<_, ProfileRow>("SELECT * FROM brand_profiles ORDER BY updated_at DESC")
        .fetch_all(db)
        .await?;
    let mut out = Vec::with_capacity(rows.len());
    for r in rows {
        out.push(hydrate(db, r).await?);
    }
    Ok(out)
}

pub async fn get(db: &Db, id: &str) -> AppResult<BrandProfile> {
    let row = sqlx::query_as::<_, ProfileRow>("SELECT * FROM brand_profiles WHERE id = ?")
        .bind(id)
        .fetch_optional(db)
        .await?
        .ok_or_else(|| AppError::not_found("Brand profile not found"))?;
    hydrate(db, row).await
}

/// Creates or replaces a profile and its layers in one transaction.
pub async fn save(db: &Db, input: &ProfileInput) -> AppResult<BrandProfile> {
    input.validate()?;
    let ts = now();
    let id = input.id.clone().unwrap_or_else(new_id);
    let animation = serde_json::to_string(&input.animation)?;
    let export = input.export_settings.as_ref().map(serde_json::to_string).transpose()?;

    let mut tx = db.begin().await?;
    sqlx::query(
        "INSERT INTO brand_profiles (id, name, description, schema_version, animation, export_settings, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description,
            schema_version = excluded.schema_version, animation = excluded.animation,
            export_settings = excluded.export_settings, updated_at = excluded.updated_at",
    )
    .bind(&id)
    .bind(input.name.trim())
    .bind(&input.description)
    .bind(PROFILE_SCHEMA_VERSION)
    .bind(&animation)
    .bind(&export)
    .bind(&ts)
    .bind(&ts)
    .execute(&mut *tx)
    .await?;

    sqlx::query("DELETE FROM watermark_layers WHERE profile_id = ?")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    for (i, l) in input.layers.iter().enumerate() {
        // Layer ids are scoped to the profile; regenerate to keep them globally unique.
        sqlx::query(
            "INSERT INTO watermark_layers (id, profile_id, position, kind, name, visible, asset_id, config)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(new_id())
        .bind(&id)
        .bind(i as i64)
        .bind(l.kind.as_str())
        .bind(&l.name)
        .bind(l.visible)
        .bind(&l.asset_id)
        .bind(serde_json::to_string(&l.config)?)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    get(db, &id).await
}

pub async fn delete(db: &Db, id: &str) -> AppResult<()> {
    let res = sqlx::query("DELETE FROM brand_profiles WHERE id = ?").bind(id).execute(db).await?;
    if res.rows_affected() == 0 {
        return Err(AppError::not_found("Brand profile not found"));
    }
    Ok(())
}

pub async fn name_exists(db: &Db, name: &str) -> AppResult<bool> {
    let row: Option<(String,)> = sqlx::query_as("SELECT id FROM brand_profiles WHERE lower(name) = lower(?)")
        .bind(name)
        .fetch_optional(db)
        .await?;
    Ok(row.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::connect_memory;
    use serde_json::json;

    fn input(name: &str) -> ProfileInput {
        ProfileInput {
            id: None,
            name: name.into(),
            description: String::new(),
            layers: vec![
                WatermarkLayer {
                    id: "a".into(),
                    kind: LayerKind::Text,
                    name: "Title".into(),
                    visible: true,
                    asset_id: None,
                    config: json!({"text": "© Acme"}),
                },
                WatermarkLayer {
                    id: "b".into(),
                    kind: LayerKind::Text,
                    name: "Handle".into(),
                    visible: false,
                    asset_id: None,
                    config: json!({"text": "@acme"}),
                },
            ],
            animation: AnimationSettings::default(),
            export_settings: Some(ExportSettings::default()),
        }
    }

    #[tokio::test]
    async fn crud_round_trip_preserves_layer_order() {
        let db = connect_memory().await.unwrap();
        let p = save(&db, &input("Acme")).await.unwrap();
        assert_eq!(p.layers.len(), 2);
        assert_eq!(p.layers[0].name, "Title");
        assert!(!p.layers[1].visible);
        assert_eq!(p.layers[0].config["text"], "© Acme");

        let mut edit = input("Acme Renamed");
        edit.id = Some(p.id.clone());
        edit.layers.reverse();
        let p2 = save(&db, &edit).await.unwrap();
        assert_eq!(p2.id, p.id);
        assert_eq!(p2.layers[0].name, "Handle");
        assert_eq!(list(&db).await.unwrap().len(), 1);

        delete(&db, &p.id).await.unwrap();
        assert!(list(&db).await.unwrap().is_empty());
        let orphan: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM watermark_layers").fetch_one(&db).await.unwrap();
        assert_eq!(orphan.0, 0, "layers cascade-delete with their profile");
    }

    #[tokio::test]
    async fn rejects_invalid_profiles() {
        let db = connect_memory().await.unwrap();
        assert!(save(&db, &input("  ")).await.is_err());
        let mut bad = input("x");
        bad.layers[0].kind = LayerKind::Image;
        assert!(save(&db, &bad).await.is_err());
    }
}
