use crate::apo::types::{EqPreset, FilterBand, FilterType};
use std::collections::{BTreeMap, HashMap};
use uuid::Uuid;

/// Decodes raw bytes supporting UTF-8 BOM, UTF-16LE BOM, UTF-16BE BOM, valid UTF-8,
/// and Windows-1251 fallback (commonly used by Russian Peace EQ files).
pub fn decode_bytes(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(&bytes[3..]).into_owned();
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let (cow, _, _) = encoding_rs::UTF_16LE.decode(&bytes[2..]);
        return cow.into_owned();
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let (cow, _, _) = encoding_rs::UTF_16BE.decode(&bytes[2..]);
        return cow.into_owned();
    }
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return utf8.to_string();
    }
    let (cow, _, _) = encoding_rs::WINDOWS_1251.decode(bytes);
    cow.into_owned()
}

type IniSections = HashMap<String, HashMap<String, String>>;

fn parse_f64_flexible(s: &str) -> Option<f64> {
    let value = s.trim().replace(',', ".").parse::<f64>().ok()?;
    value.is_finite().then_some(value)
}

fn number(value: &str, description: &str) -> Result<f64, String> {
    parse_f64_flexible(value).ok_or_else(|| format!("Invalid {description}: {value}"))
}

fn positive(value: f64, description: &str) -> Result<f64, String> {
    if value.is_finite() && value > 0.0 {
        Ok(value)
    } else {
        Err(format!("{description} must be finite and positive"))
    }
}

fn shelf_q(gain: f64, slope: f64) -> Result<f64, String> {
    // Match Equalizer APO's RBJ shelf alpha, where slope (S) is dB/oct divided by 12.
    let a = 10_f64.powf(gain / 40.0);
    positive(
        ((a + 1.0 / a) * (1.0 / slope - 1.0) + 2.0).sqrt().recip(),
        "shelf Q",
    )
}

fn corner_shelf_to_center(
    filter_type: FilterType,
    freq: f64,
    gain: f64,
    q: f64,
) -> Result<(FilterType, f64), String> {
    let a = 10_f64.powf(gain / 40.0);
    let inverse_s = 1.0 + (q.recip().powi(2) - 2.0) / (a + a.recip());
    let exponent = gain.abs() * inverse_s / 80.0;
    let (kind, exponent) = match filter_type {
        FilterType::LS => (FilterType::LSC, exponent),
        FilterType::HS => (FilterType::HSC, -exponent),
        _ => return Ok((filter_type, freq)),
    };
    Ok((
        kind,
        positive(freq * 10_f64.powf(exponent), "shelf center frequency")?,
    ))
}

pub(crate) fn normalize_channel(value: &str) -> String {
    value
        .split_whitespace()
        .map(|name| match name.to_ascii_uppercase().as_str() {
            "ALL" => "all".to_string(),
            "SUB" => "LFE".to_string(),
            upper => upper.to_string(),
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn parse_ini_sections(content: &str) -> IniSections {
    let mut sections: IniSections = HashMap::new();
    let mut current_section = String::new();

    for raw_line in content.lines() {
        let line = raw_line.trim().trim_start_matches('\u{feff}');
        if line.is_empty() || line.starts_with(';') || line.starts_with('#') {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') && line.len() > 2 {
            current_section = line[1..line.len() - 1].trim().to_ascii_lowercase();
            sections.entry(current_section.clone()).or_default();
        } else if let Some((key, value)) = line.split_once('=') {
            sections
                .entry(current_section.clone())
                .or_default()
                .insert(key.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }

    sections
}

fn indexed_values<'a>(
    sections: &'a IniSections,
    section: &str,
    key_prefix: &str,
) -> BTreeMap<usize, &'a str> {
    sections
        .get(section)
        .into_iter()
        .flatten()
        .filter_map(|(key, value)| {
            let index = key.strip_prefix(key_prefix)?.parse().ok()?;
            Some((index, value.as_str()))
        })
        .collect()
}

fn peace_channel(sections: &IniSections, group: usize) -> Result<String, String> {
    let ids = indexed_values(sections, "speakers", "speakerid");
    let targets = indexed_values(sections, "speakers", "speakertargets");
    let target_index = if ids.is_empty() {
        group
    } else {
        ids.iter()
            .find_map(|(&index, value)| {
                (value.parse::<usize>().ok() == Some(group)).then_some(index)
            })
            .ok_or_else(|| format!("Missing Peace speaker group {group}"))?
    };
    if let Some(target) = targets.get(&target_index) {
        let channel = normalize_channel(target);
        if !channel.is_empty() {
            return Ok(channel);
        }
    }
    // Old files without [Speakers] use Peace's standard speaker order.
    if sections.contains_key("speakers") {
        return Err(format!(
            "Missing channel targets for Peace speaker group {group}"
        ));
    }
    ["all", "L", "R", "C", "LFE", "RL", "RR", "SL", "SR"]
        .get(group)
        .map(|channel| channel.to_string())
        .ok_or_else(|| format!("Unknown Peace speaker group {group}"))
}

fn crossover_qs(code: u8, order: Option<f64>) -> Result<Vec<f64>, String> {
    let order = order
        .filter(|order| (2.0..=100.0).contains(order) && order % 2.0 == 0.0)
        .ok_or_else(|| format!("Peace filter ID {code} needs an even order from 2 to 100"))?
        as usize;

    let pair_qs = |order: usize| {
        (0..order / 2).map(move |pair| {
            let angle =
                (2 * pair + 1 + order % 2) as f64 * std::f64::consts::PI / (2 * order) as f64;
            0.5 / angle.cos()
        })
    };

    if code <= 11 {
        return Ok(pair_qs(order).collect());
    }

    // Linkwitz–Riley is two Butterworth filters at half the specified order.
    // If each has a first-order stage, the two stages combine to one biquad with Q = 0.5.
    let half = order / 2;
    let first_order_pair = (half % 2 == 1).then_some(0.5);
    Ok(first_order_pair
        .into_iter()
        .chain(pair_qs(half))
        .chain(pair_qs(half))
        .collect())
}

fn extract_peace_bands(
    sections: &IniSections,
    suffix: &str,
    channel: &str,
) -> Result<Vec<FilterBand>, String> {
    let frequencies = indexed_values(sections, &format!("frequencies{suffix}"), "frequency");
    let gains = indexed_values(sections, &format!("gains{suffix}"), "gain");
    let qualities = indexed_values(sections, &format!("qualities{suffix}"), "quality");
    let filters = indexed_values(sections, &format!("filters{suffix}"), "filter");
    let disabled = indexed_values(sections, &format!("disabled{suffix}"), "disabled");

    for index in filters.keys().chain(gains.keys()) {
        if !frequencies.contains_key(index) {
            return Err(format!("Peace {} band {index} has no frequency", channel));
        }
    }

    let mut bands = Vec::new();
    for (index, frequency) in frequencies {
        let context = format!("Peace {channel} band {index}");
        let freq = positive(number(frequency, "frequency")?, "frequency")
            .map_err(|error| format!("{context}: {error}"))?;
        let gain = gains
            .get(&index)
            .map(|value| number(value, "gain"))
            .transpose()?
            .unwrap_or(0.0);
        let code = filters
            .get(&index)
            .map(|value| value.parse::<u8>())
            .transpose()
            .map_err(|_| format!("{context}: invalid filter ID"))?
            .unwrap_or(0);
        let filter_type = match code {
            0 => FilterType::PK,
            1 => FilterType::LPQ,
            2 => FilterType::HPQ,
            3 => FilterType::BP,
            4 | 16 => FilterType::LS,
            5 | 17 => FilterType::HS,
            6 => FilterType::NO,
            7 => FilterType::AP,
            8 | 14 => FilterType::LSC,
            9 | 15 => FilterType::HSC,
            10 | 12 => FilterType::LPQ,
            11 | 13 => FilterType::HPQ,
            _ => return Err(format!("{context}: unsupported Peace filter ID {code}")),
        };
        let quality = qualities
            .get(&index)
            .map(|value| positive(number(value, "quality")?, "quality"))
            .transpose()?;
        let enabled = match disabled.get(&index).copied() {
            None | Some("0") => true,
            Some("1") => false,
            Some(value) => return Err(format!("{context}: invalid disabled flag {value}")),
        };

        if (10..=13).contains(&code) {
            for q in crossover_qs(code, quality).map_err(|error| format!("{context}: {error}"))? {
                bands.push(FilterBand {
                    id: Uuid::new_v4().to_string(),
                    enabled,
                    filter_type,
                    freq,
                    gain: 0.0,
                    q,
                    bandwidth_oct: None,
                    channel: channel.to_string(),
                });
            }
            continue;
        }

        let q = if matches!(code, 8 | 9) {
            let slope_db = quality.ok_or_else(|| format!("{context}: missing shelf slope"))?;
            shelf_q(gain, slope_db / 12.0)?
        } else {
            quality.unwrap_or(1.41)
        };
        let (filter_type, freq) = if matches!(code, 16 | 17) {
            corner_shelf_to_center(filter_type, freq, gain, q)?
        } else {
            (filter_type, freq)
        };
        // Peace includes flat PK sliders in inactive speaker groups. Other zero-gain
        // filters, such as a crossover or notch, must still be represented.
        if suffix.is_empty() || code != 0 || gain != 0.0 {
            bands.push(FilterBand {
                id: Uuid::new_v4().to_string(),
                enabled,
                filter_type,
                freq,
                gain,
                q,
                bandwidth_oct: None,
                channel: channel.to_string(),
            });
        }
    }
    Ok(bands)
}

fn peace_group(section: &str, prefix: &str) -> Option<usize> {
    match section.strip_prefix(prefix)? {
        "" => Some(0),
        suffix => suffix.parse().ok(),
    }
}

/// Imports the editable Peace audio settings and rejects processing outside this model.
pub fn parse_peace_ini(
    content: &str,
    name: &str,
    source_path: Option<String>,
) -> Result<EqPreset, String> {
    let sections = parse_ini_sections(content);
    let general = sections.get("general");
    let get_general = |key: &str| general.and_then(|section| section.get(key));

    if get_general("graphiceq").is_some_and(|value| value != "0")
        || get_general("routing").is_some_and(|value| !value.is_empty())
    {
        return Err(
            "Peace GraphicEQ and routing configurations are not editable as parametric presets"
                .into(),
        );
    }
    for (section, values) in &sections {
        if !values.is_empty() && matches!(section.as_str(), "commands" | "effects" | "surround") {
            return Err(format!("Unsupported Peace processing section [{section}]"));
        }
    }

    let raw_device = get_general("device")
        .or_else(|| {
            sections
                .get("configuration")
                .and_then(|section| section.get("device"))
        })
        .map(String::as_str)
        .unwrap_or("all");
    let device = if raw_device.trim().is_empty() || raw_device.eq_ignore_ascii_case("all") {
        "all".to_string()
    } else {
        raw_device.trim().to_string()
    };
    let mut groups = std::collections::BTreeSet::new();
    for section in sections.keys() {
        for prefix in ["frequencies", "gains", "qualities", "filters", "disabled"] {
            if let Some(group) = peace_group(section, prefix) {
                groups.insert(group);
            }
        }
    }
    if let Some(general) = general {
        for key in general.keys() {
            if let Some(group) = peace_group(key, "preamp") {
                groups.insert(group);
            }
        }
    }
    if groups.is_empty() {
        return Err("No Peace equalizer settings found".into());
    }

    let mut channel = "all".to_string();
    let mut preamp = 0.0;
    let mut bands = Vec::new();
    for group in groups {
        let suffix = if group == 0 {
            String::new()
        } else {
            group.to_string()
        };
        let group_channel = peace_channel(&sections, group)?;
        let group_preamp = get_general(&format!("preamp{suffix}"))
            .map(|value| number(value, "Peace preamp"))
            .transpose()?
            .unwrap_or(0.0);
        if group_preamp != 0.0 {
            if preamp != 0.0 && channel != group_channel {
                return Err(
                    "This Peace preset uses multiple independent preamp channel scopes".into(),
                );
            }
            preamp += group_preamp;
            channel = group_channel.clone();
        }
        bands.extend(extract_peace_bands(&sections, &suffix, &group_channel)?);
    }

    Ok(EqPreset {
        id: Uuid::new_v4().to_string(),
        name: name.to_string(),
        description: get_general("description").cloned().unwrap_or_default(),
        device,
        channel,
        preamp,
        enabled: true,
        bands,
        extra_commands_before: Vec::new(),
        extra_commands_after: Vec::new(),
        source_format: "peace".to_string(),
        source_path,
    })
}

fn parse_filter_type_token(token: &str) -> Option<FilterType> {
    match token.to_ascii_uppercase().as_str() {
        "PK" | "PEQ" | "MODAL" => Some(FilterType::PK),
        "LSC" => Some(FilterType::LSC),
        "HSC" => Some(FilterType::HSC),
        "LS" => Some(FilterType::LS),
        "HS" => Some(FilterType::HS),
        "LPQ" => Some(FilterType::LPQ),
        "HPQ" => Some(FilterType::HPQ),
        "LP" => Some(FilterType::LP),
        "HP" => Some(FilterType::HP),
        "BP" => Some(FilterType::BP),
        "NO" => Some(FilterType::NO),
        "AP" => Some(FilterType::AP),
        _ => None,
    }
}

fn apo_frequency(value: &str) -> Result<f64, String> {
    let compact = value.replace(['\u{a0}', '\u{202f}'], "");
    let freq = number(&compact, "Fc")?;
    // APO recognizes exactly three trailing decimal digits in REW's frequency
    // field as a thousands separator, except in scientific notation.
    let is_rew_thousands = compact.len() >= 5
        && !compact.contains(['e', 'E'])
        && compact
            .as_bytes()
            .iter()
            .rev()
            .nth(3)
            .is_some_and(|byte| matches!(byte, b'.' | b','));
    positive(
        if is_rew_thousands {
            freq * 1000.0
        } else {
            freq
        },
        "Fc",
    )
}

fn consume_value<'a>(
    tokens: &mut std::iter::Peekable<impl Iterator<Item = &'a str>>,
    attached: &'a str,
    unit: &str,
    field: &str,
) -> Result<&'a str, String> {
    let value = if attached.is_empty() {
        tokens
            .next()
            .ok_or_else(|| format!("Missing {field} value"))?
    } else {
        attached
    };
    if unit.is_empty() {
        return Ok(value);
    }
    if let Some(prefix) = value
        .get(..value.len().saturating_sub(unit.len()))
        .filter(|prefix| value[prefix.len()..].eq_ignore_ascii_case(unit))
    {
        return Ok(prefix);
    }
    if tokens
        .peek()
        .is_some_and(|token| token.eq_ignore_ascii_case(unit))
    {
        tokens.next();
    }
    Ok(value)
}

fn split_field(token: &str) -> (&str, &str) {
    token
        .find(|character: char| {
            character.is_ascii_digit() || matches!(character, '+' | '-' | '.' | ',')
        })
        .map_or((token, ""), |index| token.split_at(index))
}

fn set_once(target: &mut Option<f64>, value: f64, field: &str) -> Result<(), String> {
    if target.replace(value).is_some() {
        Err(format!("Duplicate {field} value"))
    } else {
        Ok(())
    }
}

fn parse_apo_filter_line(rest: &str, channel: &str) -> Result<Option<FilterBand>, String> {
    // Use ASCII whitespace splitting so REW's non-breaking thousands separator stays inside Fc.
    let mut tokens = rest.split_ascii_whitespace().peekable();
    let enabled = match tokens.next().map(str::to_ascii_uppercase).as_deref() {
        Some("ON") => true,
        Some("OFF") => false,
        _ => return Err("Expected ON or OFF".into()),
    };
    let Some(type_token) = tokens.next() else {
        return if enabled {
            Err("Missing filter type".into())
        } else {
            Ok(None)
        };
    };
    if type_token.eq_ignore_ascii_case("None") && tokens.peek().is_none() {
        return Ok(None);
    }
    let (kind, attached_slope) = split_field(type_token);
    let mut filter_type = parse_filter_type_token(kind)
        .ok_or_else(|| format!("Unsupported APO filter type {kind}"))?;
    let shelf = matches!(
        filter_type,
        FilterType::LS | FilterType::HS | FilterType::LSC | FilterType::HSC
    );
    let has_gain = shelf || filter_type == FilterType::PK;
    let mut freq = None;
    let mut gain = None;
    let mut q = None;
    let mut bandwidth_oct = None;
    let slope_value = if !attached_slope.is_empty() {
        Some(attached_slope)
    } else if tokens
        .peek()
        .is_some_and(|token| split_field(token).0.is_empty())
    {
        tokens.next()
    } else {
        None
    };
    let slope = slope_value
        .map(|value| {
            if !shelf {
                return Err("dB/oct slope is only supported for shelf filters".into());
            }
            positive(
                number(consume_value(&mut tokens, value, "dB", "slope")?, "slope")?,
                "slope",
            )
        })
        .transpose()?;

    while let Some(token) = tokens.next() {
        let (key, attached) = split_field(token);
        match key.to_ascii_uppercase().as_str() {
            "FC" => set_once(
                &mut freq,
                apo_frequency(consume_value(&mut tokens, attached, "Hz", "Fc")?)?,
                "Fc",
            )?,
            "GAIN" => set_once(
                &mut gain,
                number(consume_value(&mut tokens, attached, "dB", "gain")?, "gain")?,
                "gain",
            )?,
            "Q" => set_once(
                &mut q,
                positive(
                    number(consume_value(&mut tokens, attached, "", "Q")?, "Q")?,
                    "Q",
                )?,
                "Q",
            )?,
            "BW" if attached.is_empty() => {
                let (oct, value) = split_field(tokens.next().unwrap_or_default());
                if !oct.eq_ignore_ascii_case("Oct") {
                    return Err("Expected BW Oct followed by bandwidth".into());
                }
                let bw = number(
                    consume_value(&mut tokens, value, "", "bandwidth")?,
                    "bandwidth",
                )?;
                set_once(&mut bandwidth_oct, positive(bw, "bandwidth")?, "bandwidth")?;
            }
            // REW exports the target decay time as annotation for its Modal (PK) filter.
            "T" if kind.eq_ignore_ascii_case("Modal")
                && attached == "60"
                && tokens
                    .next()
                    .is_some_and(|token| token.eq_ignore_ascii_case("target")) =>
            {
                number(consume_value(&mut tokens, "", "ms", "T60")?, "T60")?;
            }
            _ => return Err(format!("Unsupported APO filter parameter {token}")),
        }
    }

    let mut freq = freq.ok_or("Missing Fc")?;
    if has_gain && gain.is_none() {
        return Err("Missing gain".into());
    }
    let gain = if has_gain {
        gain.unwrap_or_default()
    } else {
        0.0
    };
    if [q.is_some(), bandwidth_oct.is_some(), slope.is_some()]
        .into_iter()
        .filter(|present| *present)
        .count()
        > 1
    {
        return Err("Use only one of Q, BW Oct or shelf slope".into());
    }
    if shelf && bandwidth_oct.is_some() {
        return Err("BW Oct is not supported on APO shelves".into());
    }
    if matches!(filter_type, FilterType::PK | FilterType::AP)
        && q.is_none()
        && bandwidth_oct.is_none()
    {
        return Err("Missing Q or BW Oct".into());
    }

    let has_explicit_shape = q.is_some() || slope.is_some() || bandwidth_oct.is_some();
    let q = if let Some(slope_db) = slope {
        shelf_q(gain, slope_db / 12.0)?
    } else if let Some(q) = q {
        q
    } else {
        match filter_type {
            FilterType::LSC | FilterType::HSC => shelf_q(gain, 0.9)?,
            FilterType::NO => 30.0,
            _ => std::f64::consts::FRAC_1_SQRT_2,
        }
    };
    if has_explicit_shape {
        (filter_type, freq) = corner_shelf_to_center(filter_type, freq, gain, q)?;
        filter_type = match filter_type {
            FilterType::LP => FilterType::LPQ,
            FilterType::HP => FilterType::HPQ,
            other => other,
        };
    }

    Ok(Some(FilterBand {
        id: Uuid::new_v4().to_string(),
        enabled,
        filter_type,
        freq,
        gain,
        q,
        bandwidth_oct,
        channel: channel.to_string(),
    }))
}

fn parse_preamp(text: &str) -> Result<f64, String> {
    let mut components = text.split_whitespace().peekable();
    let value = consume_value(&mut components, "", "dB", "preamp")?;
    if components.next().is_some() {
        return Err("Unexpected parameters after preamp".into());
    }
    number(value, "preamp")
}

fn push_scoped_command(
    extra: &mut Vec<String>,
    last_scoped_channel: &mut Option<String>,
    channel: &str,
    line: &str,
) {
    if last_scoped_channel.as_deref() != Some(channel) {
        extra.push(format!("Channel: {channel}"));
        *last_scoped_channel = Some(channel.to_string());
    }
    extra.push(line.to_string());
}

/// Imports a filter chain that can be represented without reordering processing or changing scope.
pub fn parse_apo_txt(
    content: &str,
    name: &str,
    source_path: Option<String>,
) -> Result<EqPreset, String> {
    let mut device = None::<String>;
    let mut preamp_channel = None::<String>;
    let mut preamp = 0.0;
    let mut channel = "all".to_string();
    let mut bands: Vec<FilterBand> = Vec::new();
    let mut before = Vec::new();
    let mut after = Vec::new();
    let mut before_channel = None;
    let mut after_channel = None;
    let mut saw_channel = false;
    let mut bypassed = false;

    for (line_index, raw_line) in content.lines().enumerate() {
        let line = raw_line.trim().trim_start_matches('\u{feff}');
        if line.starts_with('#') {
            bypassed |= line.eq_ignore_ascii_case("# PrismEQ Bypassed");
            continue;
        }
        let Some((command, parameters)) = line.split_once(':') else {
            // APO ignores these, including REW's title lines.
            continue;
        };
        let command = command.trim().to_ascii_lowercase();
        let parameters = parameters.trim();
        let failure = |reason: &str| format!("APO line {}: {reason}", line_index + 1);
        let processing_started = preamp_channel.is_some() || !bands.is_empty();
        match command.as_str() {
            "device" => {
                if device.is_some() || processing_started || !before.is_empty() {
                    return Err(failure(
                        "Multiple or late Device scopes cannot be represented in one preset",
                    ));
                }
                if parameters.is_empty() {
                    return Err(failure("Empty Device pattern"));
                }
                device = Some(parameters.to_string());
            }
            "channel" => {
                channel = normalize_channel(parameters);
                saw_channel = true;
                if channel.is_empty() {
                    return Err(failure("Empty Channel scope"));
                }
            }
            "preamp" => {
                let value = parse_preamp(parameters).map_err(|error| failure(&error))?;
                if !bands.is_empty() || !after.is_empty() {
                    return Err(failure("Preamp follows EQ or another processing command"));
                }
                if preamp_channel
                    .as_ref()
                    .is_some_and(|previous| previous != &channel)
                {
                    return Err(failure(
                        "Multiple preamp channel scopes cannot be represented in one preset",
                    ));
                }
                preamp_channel = Some(channel.clone());
                preamp += value;
                if !preamp.is_finite() {
                    return Err(failure("Total preamp is not finite"));
                }
            }
            "stage" => {
                if saw_channel || processing_started || !before.is_empty() {
                    return Err(failure(
                        "A Stage change inside the chain cannot be represented",
                    ));
                }
                let stages = parameters.to_ascii_lowercase();
                if stages.is_empty()
                    || stages
                        .split_whitespace()
                        .any(|stage| !matches!(stage, "pre-mix" | "post-mix" | "capture"))
                {
                    return Err(failure("Unknown APO stage"));
                }
                before.push(format!("Stage: {stages}"));
            }
            "copy" | "delay" | "graphiceq" => {
                let canonical = match command.as_str() {
                    "copy" => "Copy",
                    "delay" => "Delay",
                    _ => "GraphicEQ",
                };
                let command_line = format!("{canonical}: {parameters}");
                if processing_started {
                    push_scoped_command(&mut after, &mut after_channel, &channel, &command_line);
                } else {
                    push_scoped_command(&mut before, &mut before_channel, &channel, &command_line);
                }
            }
            "notes" | "dated" | "equaliser" | "equalizer" | "filters" => {}
            _ if command == "filter" || command.split_whitespace().next() == Some("filter") => {
                let band =
                    parse_apo_filter_line(parameters, &channel).map_err(|error| failure(&error))?;
                if let Some(band) = band {
                    if !after.is_empty() {
                        return Err(failure(
                            "An interleaved processing command cannot be moved across filters",
                        ));
                    }
                    bands.push(band);
                }
            }
            _ => return Err(failure(&format!("Unsupported APO command {command}"))),
        }
    }

    let has_processing =
        !bands.is_empty() || preamp_channel.is_some() || !before.is_empty() || !after.is_empty();
    if !has_processing && !bypassed {
        return Err("No Equalizer APO settings found".into());
    }

    Ok(EqPreset {
        id: Uuid::new_v4().to_string(),
        name: name.to_string(),
        description: String::new(),
        device: device.unwrap_or_else(|| "all".into()),
        channel: preamp_channel.unwrap_or_else(|| "all".into()),
        preamp,
        enabled: has_processing,
        bands,
        extra_commands_before: before,
        extra_commands_after: after,
        source_format: "apo_txt".to_string(),
        source_path,
    })
}

/// Auto-detects whether the text contains Peace INI sections or an APO command file.
pub fn parse_auto_detect(
    content: &str,
    name: &str,
    source_path: Option<String>,
) -> Result<EqPreset, String> {
    let is_peace = content.lines().any(|line| {
        let line = line
            .trim()
            .trim_start_matches('\u{feff}')
            .to_ascii_lowercase();
        line.strip_prefix('[')
            .and_then(|section| section.strip_suffix(']'))
            .is_some_and(|section| {
                matches!(section, "general" | "speakers")
                    || peace_group(section, "frequencies").is_some()
            })
    });
    if is_peace {
        parse_peace_ini(content, name, source_path)
    } else {
        parse_apo_txt(content, name, source_path)
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_peace_ini_with_filter_14_15_and_cyrillic() {
        let peace_text = "\
[General]
PreAmp=-4.2
Description=Наушники студийные

[Configuration]
Device=All

[Frequencies]
Frequency1=80
Frequency2=1000
Frequency3=10000

[Gains]
Gain1=3.5
Gain2=-2.0
Gain3=1.5

[Qualities]
Quality1=0.71
Quality2=2.0
Quality3=0.707

[Filters]
Filter1=14
Filter2=0
Filter3=15

[Frequencies1]
Frequency1=250

[Gains1]
Gain1=1.2

[Qualities1]
Quality1=1.5

[Filters1]
Filter1=0
";

        // Encode as Windows-1251 to test Russian Peace file decoding
        let (encoded, _, _) = encoding_rs::WINDOWS_1251.encode(peace_text);
        let decoded = decode_bytes(&encoded);
        assert!(decoded.contains("Наушники студийные"));

        let preset = parse_peace_ini(&decoded, "Studio", None).unwrap();
        assert_eq!(preset.source_format, "peace");
        assert_eq!(preset.description, "Наушники студийные");
        assert!((preset.preamp - (-4.2)).abs() < 1e-6);
        assert_eq!(preset.device, "all");
        assert_eq!(preset.bands.len(), 4);

        assert_eq!(preset.bands[0].filter_type, FilterType::LSC);
        assert_eq!(preset.bands[0].freq, 80.0);
        assert_eq!(preset.bands[0].gain, 3.5);
        assert_eq!(preset.bands[0].channel, "all");

        assert_eq!(preset.bands[1].filter_type, FilterType::PK);
        assert_eq!(preset.bands[1].freq, 1000.0);

        assert_eq!(preset.bands[2].filter_type, FilterType::HSC);
        assert_eq!(preset.bands[2].freq, 10000.0);

        // Per-speaker section 1 -> channel "L"
        assert_eq!(preset.bands[3].channel, "L");
        assert_eq!(preset.bands[3].freq, 250.0);
        assert_eq!(preset.bands[3].gain, 1.2);
    }

    #[test]
    fn test_parse_autoeq_apo_txt_and_bw_oct() {
        let txt = "\
# AutoEQ Parametric EQ
Device: Headphones
Preamp: -6.2 dB
Channel: all
Filter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.70
Filter 2: ON PK Fc 250 Gain -2.1 Q 1.41
Filter 3: OFF PK Fc 4000 Hz Gain 3.0 dB BW Oct 1.0
Filter 4: ON HP Fc 20 Hz
Copy: L=L R=R
Delay: 5 ms
";
        let preset = parse_apo_txt(txt, "AutoEQ", None).unwrap();
        assert_eq!(preset.device, "Headphones");
        assert!((preset.preamp - (-6.2)).abs() < 1e-6);
        assert_eq!(preset.bands.len(), 4);

        assert_eq!(preset.bands[0].filter_type, FilterType::LSC);
        assert_eq!(preset.bands[0].freq, 105.0);
        assert_eq!(preset.bands[0].gain, 5.5);
        assert_eq!(preset.bands[0].q, 0.7);

        assert_eq!(preset.bands[1].filter_type, FilterType::PK);
        assert_eq!(preset.bands[1].freq, 250.0);
        assert_eq!(preset.bands[1].gain, -2.1);

        assert!(!preset.bands[2].enabled);
        assert_eq!(preset.bands[2].bandwidth_oct, Some(1.0));

        assert_eq!(preset.bands[3].filter_type, FilterType::HP);
        assert_eq!(preset.bands[3].freq, 20.0);

        assert_eq!(
            preset.extra_commands_after,
            ["Channel: all", "Copy: L=L R=R", "Delay: 5 ms"]
        );
    }

    #[test]
    fn peace_respects_speaker_targets_and_zero_gain_non_peaking_filters() {
        let txt = "\
[Speakers]
SpeakerId0=0
SpeakerTargets0=L R
SpeakerId1=4
SpeakerTargets1=SUB
[General]
PreAmp4=-4,25
[Frequencies]
Frequency1=1000
[Frequencies4]
Frequency1=120
Frequency2=100
Frequency3=80
[Gains4]
Gain2=-6
Gain3=4
[Qualities4]
Quality1=0,85
Quality2=6
Quality3=0,6
[Filters4]
Filter1=1
Filter2=8
Filter3=16
[Disabled4]
Disabled2=1
";
        let preset = parse_peace_ini(txt, "Speakers", None).unwrap();
        assert_eq!(preset.channel, "LFE");
        assert_eq!(preset.preamp, -4.25);
        assert_eq!(preset.bands[0].channel, "L R");
        assert_eq!(preset.bands[1].channel, "LFE");
        assert_eq!(preset.bands[1].filter_type, FilterType::LPQ);
        assert_eq!(preset.bands[1].q, 0.85);
        assert!(!preset.bands[2].enabled);
        assert_eq!(preset.bands[2].filter_type, FilterType::LSC);
        assert!((preset.bands[2].q - 0.49263574367414176).abs() < 1e-12);
        assert_eq!(preset.bands[3].filter_type, FilterType::LSC);
        assert!(preset.bands[3].freq > 80.0);
    }

    #[test]
    fn peace_expands_crossovers_using_the_order_as_cascaded_biquads() {
        let txt = "\
[Frequencies]
Frequency1=1000
Frequency2=1000
Frequency3=1000
[Qualities]
Quality1=4
Quality2=6
Quality3=2
[Filters]
Filter1=10
Filter2=13
Filter3=12
[Disabled]
Disabled3=1";
        let preset = parse_peace_ini(txt, "Crossovers", None).unwrap();
        assert_eq!(preset.bands.len(), 6);
        for (stage, expected) in preset
            .bands
            .iter()
            .zip([0.5411961, 1.306563, 0.5, 1.0, 1.0, 0.5])
        {
            assert!((stage.q - expected).abs() < 1e-6);
            assert_eq!(stage.freq, 1000.0);
        }
        assert_eq!(preset.bands[0].filter_type, FilterType::LPQ);
        assert_eq!(preset.bands[2].filter_type, FilterType::HPQ);
        assert!(!preset.bands[5].enabled);
    }

    #[test]
    fn peace_refuses_unknown_filter_ids_and_invalid_crossover_orders() {
        for id in ["10", "13", "99"] {
            let txt = format!(
                "[Frequencies]\nFrequency1=40\n[Qualities]\nQuality1=3\n[Filters]\nFilter1={id}"
            );
            assert!(parse_peace_ini(&txt, "Unsupported", None)
                .unwrap_err()
                .contains(&format!("filter ID {id}")));
        }
    }

    #[test]
    fn apo_parses_numeric_forms_and_filter_defaults() {
        let txt = "\
Preamp: -1,5dB
Preamp: -0.5 dB
Filter 1: ON Modal Fc 1.250 Hz Gain -2,5dB Q2 T60 target 100 ms
Filter 2: ON LP Fc1 000.5Hz Q 0,85
Filter 3: ON NO Fc 60 Hz
Filter 4: ON LS 6dB Fc 100 Hz Gain 5 dB
Filter 5: OFF None
";
        let preset = parse_apo_txt(txt, "REW", None).unwrap();
        assert_eq!(preset.preamp, -2.0);
        assert_eq!(preset.bands.len(), 4);
        assert_eq!(preset.bands[0].freq, 1250.0);
        assert_eq!(preset.bands[0].gain, -2.5);
        assert_eq!(preset.bands[1].filter_type, FilterType::LPQ);
        assert_eq!(preset.bands[1].freq, 1000.5);
        assert_eq!(preset.bands[1].q, 0.85);
        assert_eq!(preset.bands[2].q, 30.0);
        assert_eq!(preset.bands[3].filter_type, FilterType::LSC);
        assert!((preset.bands[3].freq - 133.3521432163324).abs() < 1e-9);
    }

    #[test]
    fn apo_refuses_malformed_filters_and_unrepresentable_scope() {
        for txt in [
            "Filter: ON PK Fc 1e999 Hz Gain 3 dB Q 1",
            "Filter: ON PK Fc 100 Hz Gain 3 dB Q -1",
            "Filter: ON PK Fc 100 Hz Gain 3 dB Q 1 BW Oct 1",
            "Filter: ON PK Fc 100 Hz Gain 3 dB",
            "Filter: ON IIR Order 2 Coefficients 1 0 0 1 0 0",
            "Preamp: -2 dB\nChannel: L\nPreamp: -3 dB",
            "Preamp: -2 dB\nDevice: Speakers",
            "Filter: ON HP Fc 20 Hz\nDelay: 5 ms\nFilter: ON LP Fc 200 Hz",
            "Include: relative-file.txt\nFilter: ON LP Fc 200 Hz",
        ] {
            assert!(parse_apo_txt(txt, "Invalid", None).is_err(), "{txt}");
        }
    }

    #[test]
    fn apo_retains_preamp_and_outer_command_channels() {
        let txt = "\
Device: Headphones
Channel: C
Delay: 1 ms
Channel: L
Preamp: -4 dB
Channel: R
Filter: ON NO Fc 60 Hz
Channel: LFE
Delay: 5 ms
";
        let preset = parse_apo_txt(txt, "Scoped", None).unwrap();
        assert_eq!(preset.channel, "L");
        assert_eq!(preset.bands[0].channel, "R");
        assert_eq!(preset.extra_commands_before, ["Channel: C", "Delay: 1 ms"]);
        assert_eq!(preset.extra_commands_after, ["Channel: LFE", "Delay: 5 ms"]);
        let serialized = super::super::serializer::serialize_preset_to_apo(&preset);
        assert!(
            serialized.contains("Channel: C\nDelay: 1 ms\nChannel: L\nPreamp: -4 dB\nChannel: R")
        );
        assert!(serialized.ends_with("Channel: LFE\nDelay: 5 ms\n"));
    }

    #[test]
    fn test_decode_utf16le_bom() {
        let mut bytes = vec![0xFF, 0xFE];
        for unit in "Привет".encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        assert_eq!(decode_bytes(&bytes), "Привет");
    }
}
