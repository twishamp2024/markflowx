//! Parser for FFmpeg's machine-readable `-progress` output.

use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JobProgress {
    pub job_id: String,
    /// 0.0 ..= 1.0
    pub progress: f64,
    pub out_time_sec: f64,
    pub fps: Option<f64>,
    pub speed: Option<f64>,
    pub eta_sec: Option<f64>,
}

pub struct ProgressParser {
    job_id: String,
    duration: f64,
    out_time: f64,
    fps: Option<f64>,
    speed: Option<f64>,
}

impl ProgressParser {
    pub fn new(job_id: impl Into<String>, duration: f64) -> Self {
        Self { job_id: job_id.into(), duration, out_time: 0.0, fps: None, speed: None }
    }

    /// Feeds one `key=value` line. Returns a snapshot at the end of each block.
    pub fn feed(&mut self, line: &str) -> Option<JobProgress> {
        let (key, value) = line.trim().split_once('=')?;
        let value = value.trim();
        match key {
            // Despite its name, `out_time_ms` is in microseconds as well.
            "out_time_us" | "out_time_ms" => {
                if let Ok(us) = value.parse::<f64>() {
                    if us >= 0.0 {
                        self.out_time = us / 1_000_000.0;
                    }
                }
            }
            "fps" => self.fps = value.parse::<f64>().ok().filter(|v| *v > 0.0),
            "speed" => {
                self.speed = value.trim_end_matches('x').trim().parse::<f64>().ok().filter(|v| *v > 0.0)
            }
            "progress" => {
                let done = value == "end";
                return Some(self.snapshot(done));
            }
            _ => {}
        }
        None
    }

    fn snapshot(&self, done: bool) -> JobProgress {
        let progress = if done {
            1.0
        } else if self.duration > 0.0 {
            (self.out_time / self.duration).clamp(0.0, 0.999)
        } else {
            0.0
        };
        let eta_sec = match self.speed {
            Some(s) if !done && self.duration > 0.0 => Some(((self.duration - self.out_time).max(0.0)) / s),
            _ => None,
        };
        JobProgress {
            job_id: self.job_id.clone(),
            progress,
            out_time_sec: self.out_time,
            fps: self.fps,
            speed: self.speed,
            eta_sec,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_progress_blocks() {
        let mut p = ProgressParser::new("j", 10.0);
        assert!(p.feed("frame=120").is_none());
        assert!(p.feed("fps=60.0").is_none());
        assert!(p.feed("out_time_us=5000000").is_none());
        assert!(p.feed("speed=2.5x").is_none());
        let snap = p.feed("progress=continue").unwrap();
        assert!((snap.progress - 0.5).abs() < 1e-9);
        assert_eq!(snap.fps, Some(60.0));
        assert!((snap.eta_sec.unwrap() - 2.0).abs() < 1e-9);
        let end = p.feed("progress=end").unwrap();
        assert_eq!(end.progress, 1.0);
        assert_eq!(end.eta_sec, None);
    }

    #[test]
    fn ignores_na_values() {
        let mut p = ProgressParser::new("j", 10.0);
        p.feed("out_time_us=N/A");
        p.feed("speed=N/A");
        let s = p.feed("progress=continue").unwrap();
        assert_eq!(s.progress, 0.0);
        assert_eq!(s.speed, None);
    }
}
