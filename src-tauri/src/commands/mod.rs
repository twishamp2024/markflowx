//! Tauri command handlers — the typed boundary between the UI and the backend.
//! Every command returns `Result<T, AppError>`; see `src/services/api.ts` for
//! the matching TypeScript signatures.

pub mod media;
pub mod profiles;
pub mod queue;
pub mod system;
