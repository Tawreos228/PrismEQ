use super::{command, file_key, include_path, read_config, Managed, ManagedPaths, Scope};
use crate::apo::peace_parser::decode_bytes;
use crate::apo::types::ApoRouting;
use std::collections::{BTreeMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};

const MAX_DEPTH: usize = 64;
const MAX_INCLUDES: usize = 512;

#[derive(Default)]
pub(super) struct Route {
    pub references: usize,
    pub reachable: usize,
    pub indirect: bool,
    pub restricted: bool,
}

impl Route {
    pub(super) fn status(&self) -> ApoRouting {
        if self.references == 0 {
            ApoRouting::None
        } else if self.references != 1 || self.reachable != 1 || self.restricted {
            ApoRouting::Ambiguous
        } else if self.indirect {
            ApoRouting::Indirect
        } else {
            ApoRouting::Direct
        }
    }

    fn observe(&mut self, depth: usize, restricted: bool) {
        self.references += 1;
        self.indirect |= depth != 0;
        self.restricted |= restricted;
    }
}

#[derive(Default)]
pub(super) struct Graph {
    pub prism: Route,
    pub peace: Route,
    pub other_includes: Vec<String>,
    pub has_other_processing: bool,
    pub problems: Vec<String>,
    missing: Vec<String>,
    snapshots: BTreeMap<String, (PathBuf, Option<Vec<u8>>)>,
}

impl Graph {
    fn route(&mut self, target: Managed) -> &mut Route {
        match target {
            Managed::Prism => &mut self.prism,
            Managed::Peace => &mut self.peace,
        }
    }

    pub(super) fn warnings(&self) -> Vec<String> {
        let mut warnings = self.problems.clone();
        warnings.extend(self.missing.iter().cloned());
        for (target, route) in [(Managed::Prism, &self.prism), (Managed::Peace, &self.peace)] {
            match route.status() {
                ApoRouting::Indirect => warnings.push(format!(
                    "{} is reached through another Include.",
                    target.filename()
                )),
                ApoRouting::Ambiguous => warnings.push(format!(
                    "Routing for {} is duplicated, scoped, or unavailable.",
                    target.filename()
                )),
                ApoRouting::None | ApoRouting::Direct => {}
            }
        }
        if self.prism.reachable > 0 && self.peace.reachable > 0 {
            warnings.push("The APO configuration routes to both PrismEQ and Peace.".to_string());
        }
        warnings
    }

    pub(super) fn ensure_inspected(&self) -> Result<(), String> {
        self.problems.first().cloned().map_or(Ok(()), Err)
    }

    pub(super) fn verify_unchanged(&self, replace: Option<&Path>) -> io::Result<()> {
        let exclude = replace.map(file_key);
        for (key, (path, expected)) in &self.snapshots {
            if exclude.as_ref() == Some(key) {
                continue;
            }
            if &file_key(path) != key || &read_config(path)? != expected {
                return Err(io::Error::other(format!(
                    "Equalizer APO file {} changed during the operation. Try again.",
                    path.display()
                )));
            }
        }
        Ok(())
    }
}

struct Walker<'a> {
    paths: &'a ManagedPaths,
    prism_override: Option<&'a str>,
    graph: Graph,
    stack: HashSet<String>,
    remaining: usize,
    remaining_bytes: usize,
}

impl Walker<'_> {
    fn visit(
        &mut self,
        path: &Path,
        content: &str,
        depth: usize,
        inherited_restriction: bool,
        owner: Option<Managed>,
    ) {
        if depth > MAX_DEPTH || self.remaining == 0 {
            self.graph
                .problems
                .push("The APO Include graph exceeds the inspection limit.".into());
            return;
        }
        let Some(parent) = path.parent() else { return };
        let mut scope = Scope::default();
        for line in content.lines() {
            let Some((name, value)) = command(line) else {
                continue;
            };
            if name != "Include" {
                if owner.is_none()
                    && !matches!(
                        name,
                        "Device" | "Channel" | "Stage" | "If" | "ElseIf" | "Else" | "EndIf"
                    )
                {
                    self.graph.has_other_processing = true;
                }
                if let Err(error) = scope.observe(line) {
                    self.graph
                        .problems
                        .push(format!("{}: {error}", path.display()));
                    return;
                }
                continue;
            }
            if self.remaining == 0 {
                self.graph
                    .problems
                    .push("The APO Include graph exceeds the inspection limit.".into());
                return;
            }
            self.remaining -= 1;
            if value.is_empty() || value.contains('`') {
                self.graph.problems.push(format!(
                    "Cannot inspect an empty or dynamic Include in {}.",
                    path.display()
                ));
                continue;
            }
            let include = include_path(parent, value);
            let key = file_key(&include);
            let target = self.paths.matches_key(&key);
            let restricted = inherited_restriction || scope.restricted();
            if let Some(target) = target {
                self.graph.route(target).observe(depth, restricted);
            } else if owner.is_none() {
                self.graph.has_other_processing = true;
                if depth == 0 {
                    self.graph.other_includes.push(value.to_string());
                }
            }
            if !self.stack.insert(key.clone()) {
                self.graph
                    .problems
                    .push(format!("Circular APO Include at {}.", include.display()));
                continue;
            }

            let override_text = (target == Some(Managed::Prism))
                .then_some(self.prism_override)
                .flatten();
            let decoded = if let Some(text) = override_text {
                Some(text.to_owned())
            } else {
                self.read_include(&include, key.clone())
            };
            if let Some(decoded) = decoded {
                if let Some(target) = target {
                    self.graph.route(target).reachable += 1;
                }
                self.visit(&include, &decoded, depth + 1, restricted, target.or(owner));
            }
            self.stack.remove(&key);
        }
        if scope.conditional_depth != 0 {
            self.graph
                .problems
                .push(format!("{} has an unclosed APO If.", path.display()));
        }
    }

    fn read_include(&mut self, path: &Path, key: String) -> Option<String> {
        if let Some((_, bytes)) = self.graph.snapshots.get(&key) {
            return bytes.as_deref().map(decode_bytes);
        }
        let bytes = match read_config(path) {
            Ok(bytes) => bytes,
            Err(error) => {
                self.graph.problems.push(format!(
                    "Could not inspect APO Include {}: {error}",
                    path.display()
                ));
                return None;
            }
        };
        let size = bytes.as_ref().map_or(0, Vec::len);
        if size > self.remaining_bytes {
            self.graph
                .problems
                .push("APO Include files exceed the 16 MiB inspection limit.".into());
            return None;
        }
        self.remaining_bytes -= size;
        let decoded = bytes.as_deref().map(decode_bytes);
        if decoded.is_none() {
            self.graph
                .missing
                .push(format!("APO Include {} is missing.", path.display()));
        }
        self.graph.snapshots.insert(key, (path.to_owned(), bytes));
        decoded
    }
}

pub(super) fn inspect(
    master_path: &Path,
    content: &str,
    master_bytes: Option<Vec<u8>>,
    paths: &ManagedPaths,
    prism_override: Option<&str>,
) -> Graph {
    let root = file_key(master_path);
    let mut walker = Walker {
        paths,
        prism_override,
        graph: Graph::default(),
        stack: HashSet::from([root.clone()]),
        remaining: MAX_INCLUDES,
        remaining_bytes: 16 * 1024 * 1024,
    };
    walker
        .graph
        .snapshots
        .insert(root, (master_path.to_owned(), master_bytes));
    if paths.prism == paths.peace {
        walker
            .graph
            .problems
            .push("PrismEQ and Peace resolve to the same APO file.".to_string());
    }
    walker.visit(master_path, content, 0, false, None);
    walker.graph
}
