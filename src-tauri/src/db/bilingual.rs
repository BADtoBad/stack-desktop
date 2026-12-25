// Expand complete terms in both directions. Keep phrase syntax in fts_match,
// and keep each concept in its own AND group to avoid a cartesian expansion.
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::LazyLock,
};
type Map = BTreeMap<String, BTreeSet<String>>;
fn normalized(t: &str) -> String {
    t.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|t| !t.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}
static TERMS: LazyLock<Map> = LazyLock::new(|| {
    let dict: BTreeMap<String, Vec<String>> =
        serde_json::from_str(include_str!("../../../src/studio/bilingual.json"))
            .expect("invalid bilingual dictionary");
    let mut m = Map::new();
    for (cn, en) in dict {
        let names: BTreeSet<_> = std::iter::once(cn)
            .chain(en)
            .map(|s| normalized(&s))
            .filter(|s| !s.is_empty())
            .collect();
        for key in &names {
            m.entry(key.clone()).or_default().extend(
                names
                    .iter()
                    .filter(|n| n.as_str() == key || n.chars().count() > 1)
                    .cloned(),
            );
        }
    }
    m
});
pub fn expand(phrases: &[String], bare: &str, plain: Option<String>) -> Option<String> {
    let norm = normalized(bare);
    let words: Vec<_> = norm.split_whitespace().collect();
    if words.is_empty() || words.len() > 40 {
        return plain;
    }
    let mut groups: Vec<_> = phrases.iter().map(|p| format!("\"{p}\"")).collect();
    let mut i = 0;
    let mut found = false;
    while i < words.len() {
        let mut match_term = None;
        for n in (1..=4.min(words.len() - i)).rev() {
            if let Some(set) = TERMS.get(&words[i..i + n].join(" ")) {
                match_term = Some((n, set));
                break;
            }
        }
        if let Some((n, set)) = match_term {
            let alternatives = set
                .iter()
                .map(|s| format!("\"{s}\"*"))
                .collect::<Vec<_>>()
                .join(" OR ");
            groups.push(format!("({alternatives})"));
            i += n;
            found = true;
        } else {
            groups.push(format!("\"{}\"*", words[i]));
            i += 1;
        }
    }
    if !found {
        return plain;
    }
    let expanded = groups.join(" AND ");
    Some(match plain {
        Some(p) => format!("({p}) OR ({expanded})"),
        None => expanded,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn both_languages_and_multiple_terms() {
        let db = rusqlite::Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE VIRTUAL TABLE ft USING fts5(tags);
      INSERT INTO ft VALUES('森林 雨声'),('forest rain'),('森林'),('科幻 转场'),('whoosh'),('雨后 森林');").unwrap();
        for (q, n) in [
            ("forest rain", 2),
            ("森林 雨声", 2),
            ("sci-fi transition", 1),
            ("woosh", 1),
            ("after rain", 1),
        ] {
            let expr = expand(&[], q, None).unwrap();
            let count: i32 = db
                .query_row("SELECT COUNT(*) FROM ft WHERE ft MATCH ?", [expr], |r| {
                    r.get(0)
                })
                .unwrap();
            assert_eq!(count, n, "{q}");
        }
    }
}
