use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum FilterType {
    PK,
    LSC,
    HSC,
    LS,
    HS,
    LPQ,
    HPQ,
    LP,
    HP,
    BP,
    NO,
    AP,
}

impl fmt::Display for FilterType {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = match self {
            FilterType::PK => "PK",
            FilterType::LSC => "LSC",
            FilterType::HSC => "HSC",
            FilterType::LS => "LS",
            FilterType::HS => "HS",
            FilterType::LPQ => "LPQ",
            FilterType::HPQ => "HPQ",
            FilterType::LP => "LP",
            FilterType::HP => "HP",
            FilterType::BP => "BP",
            FilterType::NO => "NO",
            FilterType::AP => "AP",
        };
        write!(f, "{s}")
    }
}

fn default_channel() -> String {
    "all".to_string()
}

fn default_device() -> String {
    "all".to_string()
}

fn default_enabled() -> bool {
    true
}

fn default_source_format() -> String {
    "prism".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FilterBand {
    pub id: String,
    pub enabled: bool,
    pub filter_type: FilterType,
    pub freq: f64,
    pub gain: f64,
    pub q: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bandwidth_oct: Option<f64>,
    #[serde(default = "default_channel")]
    pub channel: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EqPreset {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_device")]
    pub device: String,
    #[serde(default = "default_channel")]
    pub channel: String,
    #[serde(default)]
    pub preamp: f64,
    #[serde(default = "default_enabled")]
    pub enabled: bool,
    #[serde(default)]
    pub bands: Vec<FilterBand>,
    #[serde(default)]
    pub extra_commands_before: Vec<String>,
    #[serde(default)]
    pub extra_commands_after: Vec<String>,
    #[serde(default = "default_source_format")]
    pub source_format: String,
    #[serde(default)]
    pub source_path: Option<String>,
}

impl EqPreset {
    pub fn validate(&self) -> Result<(), String> {
        if !self.preamp.is_finite() {
            return Err("Preamp must be finite".into());
        }
        if self.device.contains(['\n', '\r', '\0']) || self.channel.contains(['\n', '\r', '\0']) {
            return Err("Device and preamp channel must be single-line values".into());
        }
        if self
            .extra_commands_before
            .iter()
            .chain(&self.extra_commands_after)
            .any(|command| command.contains('\0'))
        {
            return Err("APO commands cannot contain a NUL character".into());
        }
        for (index, band) in self.bands.iter().enumerate() {
            let label = format!("Filter {}", index + 1);
            if !band.freq.is_finite() || band.freq <= 0.0 {
                return Err(format!("{label}: frequency must be finite and positive"));
            }
            if !band.q.is_finite() || band.q <= 0.0 {
                return Err(format!("{label}: Q must be finite and positive"));
            }
            if !band.gain.is_finite() {
                return Err(format!("{label}: gain must be finite"));
            }
            if band.channel.contains(['\n', '\r', '\0']) {
                return Err(format!("{label}: channel must be a single-line value"));
            }
            if let Some(bandwidth) = band.bandwidth_oct {
                if !bandwidth.is_finite() || bandwidth <= 0.0 {
                    return Err(format!("{label}: bandwidth must be finite and positive"));
                }
                if matches!(
                    band.filter_type,
                    FilterType::LS
                        | FilterType::HS
                        | FilterType::LSC
                        | FilterType::HSC
                        | FilterType::LP
                        | FilterType::HP
                ) {
                    return Err(format!("{label}: this filter type does not accept BW Oct"));
                }
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ApoStatus {
    pub installed: bool,
    pub apo_dir: String,
    pub config_dir: String,
    pub writable: bool,
    pub prism_active: bool,
    pub peace_active: bool,
    pub prism_routing: ApoRouting,
    pub peace_routing: ApoRouting,
    pub peace_installed: bool,
    pub playback_apo_registered: bool,
    pub has_other_processing: bool,
    pub other_includes: Vec<String>,
    pub config_txt_content: String,
    pub routing_warnings: Vec<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ApoRouting {
    None,
    Direct,
    Indirect,
    Ambiguous,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioDevice {
    pub id: String,
    pub name: String,
    pub connection_name: String,
    pub is_default: bool,
    pub apo_installed: bool,
    pub apo_pre_mix: bool,
    pub apo_post_mix: bool,
    pub enhancements_disabled: bool,
    pub sample_rate: Option<u32>,
    pub channel_mask: Option<u32>,
    pub channel_layout: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PresetSummary {
    pub id: String,
    pub name: String,
    pub source_format: String,
    pub path: String,
    pub band_count: usize,
    pub preamp: f64,
}
