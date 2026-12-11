use crate::apo::types::AudioDevice;

#[cfg(windows)]
use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};
#[cfg(windows)]
use winreg::RegKey;

#[cfg(windows)]
const WAVE_FORMAT: &str = "{f19f064d-082c-4e27-bc73-6882a1bb8e4c},0";
#[cfg(windows)]
const PHYSICAL_SPEAKERS: &str = "{1da5d803-d492-4edd-8c23-e0c0ffee7f0e},3";
#[cfg(windows)]
const SYSTEM_EFFECTS_DISABLED: &str = "{1da5d803-d492-4edd-8c23-e0c0ffee7f0e},5";
#[cfg(windows)]
const RENDER_DEVICES: &str =
    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Render";

#[derive(Default)]
struct EndpointFormat {
    sample_rate: Option<u32>,
    channel_count: Option<u16>,
    mask: Option<u32>,
}

fn wave_format(value: &[u8], physical_speakers: Option<u32>) -> EndpointFormat {
    // The device format property wraps WAVEFORMATEX in an eight-byte header.
    let mut format = EndpointFormat {
        mask: physical_speakers.filter(|mask| *mask != 0),
        ..Default::default()
    };
    if value.len() < 26 {
        return format;
    }
    let kind = u16::from_le_bytes([value[8], value[9]]);
    let channel_count = u16::from_le_bytes([value[10], value[11]]);
    let rate = u32::from_le_bytes([value[12], value[13], value[14], value[15]]);
    format.sample_rate = (rate > 0).then_some(rate);
    format.channel_count = (1..=64).contains(&channel_count).then_some(channel_count);
    if kind == 0xfffe && value.len() >= 48 {
        let mask = u32::from_le_bytes([value[28], value[29], value[30], value[31]]);
        format.mask = (mask != 0).then_some(mask).or(format.mask);
    }
    format
}

impl EndpointFormat {
    fn layout(&self) -> Option<Vec<String>> {
        let channel_count = usize::from(self.channel_count?);
        let mask = self.mask.unwrap_or_else(|| match channel_count {
            1 => 0x4,
            2 => 0x3,
            4 => 0x33,
            6 => 0x60f,
            8 => 0x63f,
            _ => 0,
        });
        let mut layout = Vec::new();
        for bit in 0..31 {
            if mask & (1 << bit) == 0 {
                continue;
            }
            let name = match bit {
                0 => "L",
                1 => "R",
                2 => "C",
                3 => "LFE",
                4 => "RL",
                5 => "RR",
                8 => "RC",
                9 => "SL",
                10 => "SR",
                _ => "",
            };
            let name = if name.is_empty() {
                (layout.len() + 1).to_string()
            } else {
                name.to_string()
            };
            layout.push(name);
        }
        layout.extend((layout.len() + 1..=channel_count).map(|channel| channel.to_string()));
        Some(layout)
    }
}

#[cfg(windows)]
fn read_format(properties: &RegKey) -> EndpointFormat {
    let details = properties.get_raw_value(WAVE_FORMAT).ok();
    let physical = properties.get_value(PHYSICAL_SPEAKERS).ok();
    wave_format(
        details
            .as_ref()
            .map(|value| value.bytes.as_slice())
            .unwrap_or_default(),
        physical,
    )
}

#[cfg(windows)]
fn open_render_devices() -> Option<RegKey> {
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey_with_flags(RENDER_DEVICES, KEY_READ | KEY_WOW64_64KEY)
        .ok()
}

#[cfg(windows)]
fn open_active_endpoint(devices: &RegKey, id: &str) -> Option<RegKey> {
    let endpoint = devices.open_subkey(id).ok()?;
    let state: u32 = endpoint.get_value("DeviceState").ok()?;
    (state == 1).then_some(endpoint)
}

#[derive(Default)]
struct Registration {
    pre_mix: bool,
    post_mix: bool,
    enhancements_disabled: bool,
}

impl Registration {
    fn registered(&self) -> bool {
        self.pre_mix || self.post_mix
    }
}

#[cfg(windows)]
fn registration(endpoint: &RegKey) -> Registration {
    const PRE_MIX: &str = "{EACD2258-FCAC-4FF4-B36D-419E924A6D79}";
    const POST_MIX: &str = "{EC1CC9CE-FAED-4822-828A-82A81A6F018F}";
    let Ok(fx) = endpoint.open_subkey("FxProperties") else {
        return Registration::default();
    };
    let mut result = Registration {
        enhancements_disabled: fx
            .get_value::<u32, _>(SYSTEM_EFFECTS_DISABLED)
            .is_ok_and(|value| value != 0),
        ..Default::default()
    };
    // A single CLSID and its corresponding multi-effect slot can both register an APO.
    for slot in [1, 2, 5, 6, 7, 13, 14, 15] {
        let property = format!("{{d04e05a6-594b-4fb6-a80d-01af5eed7d1d}},{slot}");
        let classes = fx
            .get_value::<Vec<String>, _>(&property)
            .or_else(|_| {
                fx.get_value::<String, _>(&property)
                    .map(|class| vec![class])
            })
            .unwrap_or_default();
        for class in classes {
            result.pre_mix |= class.eq_ignore_ascii_case(PRE_MIX);
            result.post_mix |= class.eq_ignore_ascii_case(POST_MIX);
        }
    }
    result
}

pub fn any_playback_registered() -> bool {
    #[cfg(windows)]
    if let Some(devices) = open_render_devices() {
        return devices
            .enum_keys()
            .flatten()
            .filter_map(|id| open_active_endpoint(&devices, &id))
            .any(|endpoint| registration(&endpoint).registered());
    }
    false
}

pub fn selected_sample_rate(_id: &str) -> Option<u32> {
    #[cfg(windows)]
    {
        let devices = open_render_devices()?;
        let id = _id.trim();
        if id.eq_ignore_ascii_case("all") || id.is_empty() {
            return devices
                .enum_keys()
                .flatten()
                .filter_map(|id| open_active_endpoint(&devices, &id))
                .filter(|endpoint| {
                    let effects = registration(endpoint);
                    effects.registered() && !effects.enhancements_disabled
                })
                .filter_map(|endpoint| endpoint.open_subkey("Properties").ok())
                .filter_map(|properties| read_format(&properties).sample_rate)
                .min();
        }
        let guid = uuid::Uuid::parse_str(id).ok()?;
        let endpoint = open_active_endpoint(&devices, &guid.braced().to_string())?;
        let properties = endpoint.open_subkey("Properties").ok()?;
        read_format(&properties).sample_rate
    }
    #[cfg(not(windows))]
    None
}

#[cfg(windows)]
fn default_endpoint() -> Option<uuid::Uuid> {
    use windows::Win32::Foundation::RPC_E_CHANGED_MODE;
    use windows::Win32::Media::Audio::{
        eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_MULTITHREADED,
    };

    // The blocking worker can be initialized with either COM apartment model.
    unsafe {
        let initialized = CoInitializeEx(None, COINIT_MULTITHREADED);
        if initialized.is_err() && initialized != RPC_E_CHANGED_MODE {
            return None;
        }
        let result = (|| {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_INPROC_SERVER).ok()?;
            let endpoint = enumerator
                .GetDefaultAudioEndpoint(eRender, eMultimedia)
                .ok()?;
            let raw = endpoint.GetId().ok()?;
            let id = raw.to_string().ok();
            CoTaskMemFree(Some(raw.0.cast()));
            let id = id?;
            let (_, guid) = id.rsplit_once('.')?;
            uuid::Uuid::parse_str(guid).ok()
        })();
        if initialized.is_ok() {
            CoUninitialize();
        }
        result
    }
}

/// Enumerates active Windows playback endpoints and their configured APO stages.
pub fn list_audio_devices() -> Vec<AudioDevice> {
    let mut devices = vec![AudioDevice {
        id: "all".to_string(),
        name: "All Devices".to_string(),
        connection_name: "All".to_string(),
        is_default: false,
        apo_installed: false,
        apo_pre_mix: false,
        apo_post_mix: false,
        enhancements_disabled: false,
        sample_rate: None,
        channel_mask: None,
        channel_layout: None,
    }];

    #[cfg(windows)]
    if let Some(render_devices) = open_render_devices() {
        let default = default_endpoint();
        let mut enumerated = Vec::new();
        for endpoint_id in render_devices.enum_keys().flatten() {
            let Some(endpoint) = open_active_endpoint(&render_devices, &endpoint_id) else {
                continue;
            };
            let Ok(properties) = endpoint.open_subkey("Properties") else {
                continue;
            };
            let connection: String = properties
                .get_value("{a45c254e-df1c-4efd-8020-67d146a850e0},2")
                .unwrap_or_default();
            let adapter: String = properties
                .get_value("{b3f8fa53-0004-438e-9003-51a46e139bfc},6")
                .unwrap_or_default();
            if connection.is_empty() && adapter.is_empty() {
                continue;
            }
            let name = match (connection.is_empty(), adapter.is_empty()) {
                (false, false) => format!("{connection} ({adapter})"),
                (false, true) => connection.clone(),
                _ => adapter.clone(),
            };
            let connection_name = if connection.is_empty() {
                adapter
            } else {
                connection
            };
            let format = read_format(&properties);
            let effects = registration(&endpoint);
            let parsed_id = uuid::Uuid::parse_str(&endpoint_id).ok();
            enumerated.push(AudioDevice {
                id: parsed_id
                    .map(|guid| guid.braced().to_string())
                    .unwrap_or(endpoint_id),
                name,
                connection_name,
                is_default: default.is_some() && default == parsed_id,
                apo_installed: effects.registered(),
                apo_pre_mix: effects.pre_mix,
                apo_post_mix: effects.post_mix,
                enhancements_disabled: effects.enhancements_disabled,
                sample_rate: format.sample_rate,
                channel_mask: format.mask,
                channel_layout: format.layout(),
            });
        }
        enumerated.sort_by(|a, b| {
            b.apo_installed
                .cmp(&a.apo_installed)
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });
        devices[0].apo_installed = enumerated.iter().any(|device| device.apo_installed);
        devices[0].apo_pre_mix = enumerated.iter().any(|device| device.apo_pre_mix);
        devices[0].apo_post_mix = enumerated.iter().any(|device| device.apo_post_mix);
        devices.extend(enumerated);
    }

    devices
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extensible_format_keeps_apo_slot_order_and_uses_numbers_for_other_positions() {
        let mut bytes = vec![0u8; 48];
        bytes[8..10].copy_from_slice(&0xfffeu16.to_le_bytes());
        bytes[10..12].copy_from_slice(&6u16.to_le_bytes());
        bytes[12..16].copy_from_slice(&44_100u32.to_le_bytes());
        bytes[28..32].copy_from_slice(&0x14fu32.to_le_bytes());
        let format = wave_format(&bytes, Some(0x33));
        assert_eq!(format.sample_rate, Some(44_100));
        assert_eq!(format.mask, Some(0x14f));
        assert_eq!(format.layout().unwrap(), ["L", "R", "C", "LFE", "5", "RC"]);
    }
}
