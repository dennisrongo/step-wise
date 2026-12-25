//! "What's new" for a version, from `releases/<version>.md`. The running
//! version's notes are compiled in; an update brings its own in the manifest.
//! Those come from the internet, so they become plain text here, never markup.
use serde::Serialize;

/// Missing notes stop the build: people read them before they update.
const CURRENT: &str = include_str!(concat!("../../releases/", env!("CARGO_PKG_VERSION"), ".md"));

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Notes {
    pub summary: String,
    pub sections: Vec<Section>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Section {
    pub name: String,
    pub items: Vec<Item>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Item {
    pub title: String,
    pub text: String,
}

pub fn current() -> Notes {
    parse(CURRENT)
}

/// A `# title`, a sentence, then `## sections` of `- **Title** — text`. Anything
/// else is kept as text where it stands, so no line of the notes gets lost.
pub fn parse(markdown: &str) -> Notes {
    let mut notes = Notes::default();
    for line in markdown.trim_start_matches('\u{feff}').lines() {
        let text = line.trim();
        if text.is_empty() || text.starts_with("# ") {
            continue;
        }
        if let Some(name) = text.strip_prefix("## ") {
            notes.sections.push(Section {
                name: plain(name),
                items: Vec::new(),
            });
            continue;
        }
        let point = text.strip_prefix("- ").or_else(|| text.strip_prefix("* "));
        match (notes.sections.last_mut(), point) {
            (Some(section), Some(point)) => section.items.push(item(point)),
            (Some(section), None) => match section.items.last_mut() {
                // A point that goes on in the next line.
                Some(last) => append(&mut last.text, text),
                None => section.items.push(item(text)),
            },
            (None, _) => append(&mut notes.summary, point.unwrap_or(text)),
        }
    }
    notes
}

fn item(point: &str) -> Item {
    if let Some((title, text)) = point.strip_prefix("**").and_then(|p| p.split_once("**")) {
        let text = text.trim_start_matches(|c: char| c.is_whitespace() || "—–:-".contains(c));
        return Item {
            title: plain(title),
            text: plain(text),
        };
    }
    Item {
        title: String::new(),
        text: plain(point),
    }
}

fn append(to: &mut String, text: &str) {
    if !to.is_empty() {
        to.push(' ');
    }
    to.push_str(&plain(text));
}

/// Without bold and code marks, and with links reduced to their words.
fn plain(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(start) = rest.find('[') {
        let link = rest[start..].find("](").and_then(|middle| {
            let end = rest[start + middle..].find(')')?;
            Some((&rest[start + 1..start + middle], start + middle + end + 1))
        });
        let Some((words, end)) = link else { break };
        out.push_str(&rest[..start]);
        out.push_str(words);
        rest = &rest[end..];
    }
    out.push_str(rest);
    out.replace("**", "").replace('`', "").trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_format_of_the_releases_folder() {
        let notes = parse(
            "# Stepwise 1.0.0\n\nA sentence\nover two lines.\n\n## New\n- **Goals** — set `yours`,\n  see [the guide](https://example.com/a).\n- No title here\n\n## Fixed\n* **Sync**: works offline.\n",
        );
        assert_eq!(notes.summary, "A sentence over two lines.");
        let names: Vec<_> = notes.sections.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names, ["New", "Fixed"]);
        assert_eq!(notes.sections[0].items[0].title, "Goals");
        assert_eq!(notes.sections[0].items[0].text, "set yours, see the guide.");
        assert_eq!(notes.sections[0].items[1].title, "");
        assert_eq!(notes.sections[0].items[1].text, "No title here");
        assert_eq!(notes.sections[1].items[0].text, "works offline.");
    }

    #[test]
    fn keeps_what_does_not_fit_the_format() {
        // What versions up to 0.2.0 put into the manifest.
        assert_eq!(parse("Stepwise 0.2.0").summary, "Stepwise 0.2.0");
        assert_eq!(parse("").summary, "");
        assert_eq!(parse("## New\nloose").sections[0].items[0].text, "loose");
        assert_eq!(parse("a [b] c [d](e").summary, "a [b] c [d](e");
    }

    /// The gate for a release: this runs on the notes of the version being built.
    #[test]
    fn this_version_has_complete_notes() {
        let notes = current();
        assert!(!notes.summary.is_empty(), "no sentence under the title");
        assert!(!notes.sections.is_empty(), "no section like \"## New\"");
        for section in &notes.sections {
            assert!(!section.items.is_empty(), "{} is empty", section.name);
            for item in &section.items {
                assert!(!item.title.is_empty() && !item.text.is_empty(), "{item:?}");
            }
        }
    }
}
